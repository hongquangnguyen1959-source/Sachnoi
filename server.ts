import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

type VoiceGender = "female" | "male";
type ReadingStyle = "natural" | "warm" | "calm";

// Microsoft Edge Neural Vietnamese voices (free, zero API key, studio-grade natural audiobook voices)
const NEURAL_VOICES: Record<VoiceGender, string> = {
  male: "vi-VN-NamMinhNeural",
  female: "vi-VN-HoaiMyNeural",
};

// Optional Gemini TTS client (preserved for /api/tts if needed)
const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Bounded in-memory LRU cache for fast replays
const MAX_CACHE_ENTRIES = 120;
const audioCache = new Map<string, { buffer: Buffer; mimeType: string }>();

function getCacheKey(provider: string, voice: VoiceGender, text: string): string {
  return crypto
    .createHash("sha256")
    .update(`${provider}|${voice}|${text}`)
    .digest("hex");
}

function getFromCache(key: string) {
  const hit = audioCache.get(key);
  if (!hit) return undefined;
  audioCache.delete(key);
  audioCache.set(key, hit);
  return hit;
}

function setInCache(key: string, buffer: Buffer, mimeType: string): void {
  if (audioCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = audioCache.keys().next().value;
    if (oldestKey) audioCache.delete(oldestKey);
  }
  audioCache.set(key, { buffer, mimeType });
}

function escapeXmlForSsml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function cleanTextForNeuralTts(raw: string): string {
  return raw
    .replace(/[•▪◦●■□]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Serialized synthesis queue + in-flight deduplication so Bing never sees concurrent sockets from this IP
let synthQueueTail: Promise<unknown> = Promise.resolve();
let lastSynthFinishedAt = 0;
const inFlightServerSynth = new Map<string, Promise<Buffer>>();

function enqueueSynthesis<T>(task: () => Promise<T>): Promise<T> {
  const run = synthQueueTail.then(task, task);
  synthQueueTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function synthesizeNeuralEdge(
  text: string,
  voice: VoiceGender,
  cacheKey: string,
): Promise<Buffer> {
  const existing = inFlightServerSynth.get(cacheKey);
  if (existing) return existing;

  const voiceName = NEURAL_VOICES[voice];
  const escapedText = escapeXmlForSsml(text);
  const formats = [
    OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
  ];

  const promise = enqueueSynthesis(async () => {
    const cachedNow = getFromCache(cacheKey);
    if (cachedNow) return cachedNow.buffer;

    // Polite 180ms spacing between consecutive Bing connections avoids transient socket resets
    const sinceLast = Date.now() - lastSynthFinishedAt;
    if (sinceLast < 180) {
      await new Promise((r) => setTimeout(r, 180 - sinceLast));
    }

    let lastError: unknown;

    for (let attempt = 0; attempt < formats.length; attempt++) {
      const client = new MsEdgeTTS({
        connectionTimeoutMs: 10000,
        synthesisTimeoutMs: 22000,
      });
      try {
        await client.setMetadata(voiceName, formats[attempt], {
          voiceLocale: "vi-VN",
        });
        const { audioStream } = client.toStream(escapedText);
        const chunks: Buffer[] = [];
        for await (const chunk of audioStream) {
          chunks.push(Buffer.from(chunk));
        }
        const buffer = Buffer.concat(chunks);
        client.close();
        if (buffer.length > 0) {
          lastSynthFinishedAt = Date.now();
          return buffer;
        }
        throw new Error("EMPTY_NEURAL_AUDIO");
      } catch (err) {
        lastError = err;
        try {
          client.close();
        } catch {
          // Ignore close error
        }
        if (attempt < formats.length - 1) {
          await new Promise((resolve) =>
            setTimeout(resolve, 350 + attempt * 250),
          );
        }
      }
    }

    lastSynthFinishedAt = Date.now();
    throw lastError;
  });

  inFlightServerSynth.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    inFlightServerSynth.delete(cacheKey);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Primary free, unlimited Neural TTS endpoint (vi-VN-NamMinhNeural & vi-VN-HoaiMyNeural)
  app.post("/api/tts-neural", async (req: Request, res: Response) => {
    try {
      const rawText = typeof req.body?.text === "string" ? req.body.text : "";
      const text = cleanTextForNeuralTts(rawText);
      if (!text) {
        res.status(400).json({
          code: "EMPTY_TEXT",
          error: "Nội dung văn bản cần đọc đang trống.",
        });
        return;
      }
      if (text.length > 2600) {
        res.status(400).json({
          code: "TEXT_TOO_LONG",
          error: "Đoạn văn quá dài cho một lượt tổng hợp âm thanh.",
        });
        return;
      }

      const voice: VoiceGender = req.body?.voice === "female" ? "female" : "male";
      const cacheKey = getCacheKey("neural", voice, text);
      const cached = getFromCache(cacheKey);
      if (cached) {
        res.setHeader("Content-Type", cached.mimeType);
        res.setHeader("Cache-Control", "private, max-age=86400");
        res.send(cached.buffer);
        return;
      }

      const mp3Buffer = await synthesizeNeuralEdge(text, voice, cacheKey);
      setInCache(cacheKey, mp3Buffer, "audio/mpeg");

      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Cache-Control", "private, max-age=86400");
      res.send(mp3Buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn("[Neural TTS Error]", message.slice(0, 220));
      res.status(502).json({
        code: "NEURAL_TTS_ERROR",
        error:
          "Kết nối máy chủ giọng đọc tạm gián đoạn. Vui lòng bấm Thử lại hoặc chuyển sang Giọng thiết bị (ngoại tuyến).",
      });
    }
  });

  // Legacy/optional Gemini TTS route kept cleanly available
  app.post("/api/tts", async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          code: "AUTH_ERROR",
          error:
            "Chưa cấu hình API key. Vui lòng kiểm tra Settings > Secrets hoặc dùng Giọng Neural miễn phí.",
        });
        return;
      }

      const rawText = typeof req.body?.text === "string" ? req.body.text : "";
      const text = rawText.replace(/\s+/g, " ").trim();
      if (!text || text.length > 2200) {
        res.status(400).json({ error: "Nội dung không hợp lệ." });
        return;
      }

      const voice: VoiceGender = req.body?.voice === "male" ? "male" : "female";
      const rawStyle = req.body?.style;
      const style: ReadingStyle =
        rawStyle === "warm" || rawStyle === "calm" ? rawStyle : "natural";

      const cacheKey = getCacheKey(`gemini:${style}`, voice, text);
      const cached = getFromCache(cacheKey);
      if (cached) {
        res.setHeader("Content-Type", cached.mimeType);
        res.send(cached.buffer);
        return;
      }

      const response = await ttsAi.models.generateContent({
        model: "gemini-3.8-flash-lite-tts",
        contents: [
          {
            role: "user",
            parts: [
              {
                text,
                speechMetadata: {
                  style:
                    voice === "male"
                      ? "Deep, warm, resonant baritone Vietnamese male audiobook narrator, clear articulation"
                      : "Warm, expressive, natural Vietnamese female audiobook narrator, clear articulation",
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: voice === "male" ? "Fenrir" : "Kore",
              },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        throw new Error("EMPTY_AUDIO_RESPONSE");
      }

      const wavBuffer = Buffer.from(base64Audio, "base64");
      setInCache(cacheKey, wavBuffer, "audio/wav");

      res.setHeader("Content-Type", "audio/wav");
      res.send(wavBuffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("RESOURCE_EXHAUSTED") || message.includes("429")) {
        res.status(429).json({
          code: "QUOTA_EXCEEDED",
          error:
            "Đã hết hạn mức miễn phí Gemini TTS. Hãy dùng Giọng Neural (Nam Minh / Hoài My) không giới hạn.",
        });
        return;
      }
      res.status(502).json({
        code: "TTS_ERROR",
        error: "Không thể tạo giọng đọc cho đoạn này.",
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Văn Thanh server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
