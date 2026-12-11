import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import crypto from "crypto";
import http from "http";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";
import {
  streamNeuralSpeech,
  synthesizeNeuralSpeech,
  type VoiceGender,
} from "./lib/neuralTts.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

type ReadingStyle = "natural" | "warm" | "calm";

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

// Bounded in-memory LRU cache for legacy Gemini /api/tts route
const MAX_CACHE_ENTRIES = 60;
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Progressive streaming GET route for instant playback start (~0.4-0.8s first audio byte)
  app.get("/api/tts-neural", async (req: Request, res: Response) => {
    try {
      const rawText = typeof req.query?.text === "string" ? req.query.text : "";
      if (!rawText.trim()) {
        res.status(400).json({
          code: "EMPTY_TEXT",
          error: "Nội dung văn bản cần đọc đang trống.",
        });
        return;
      }
      if (rawText.length > 3000) {
        res.status(400).json({
          code: "TEXT_TOO_LONG",
          error: "Đoạn văn quá dài cho một lượt tổng hợp âm thanh.",
        });
        return;
      }

      const voice: VoiceGender = req.query?.voice === "female" ? "female" : "male";
      const rawStyle = req.query?.style;
      const style: ReadingStyle =
        rawStyle === "natural" || rawStyle === "calm" ? rawStyle : "warm";
      const isHeading = req.query?.isHeading === "1";

      await streamNeuralSpeech(rawText, voice, style, isHeading, {
        onHeadersReady: () => {
          res.status(200);
          res.setHeader("Content-Type", "audio/mpeg");
          res.setHeader("Cache-Control", "public, max-age=86400");
        },
        onChunk: (chunk) => {
          if (!res.writableEnded) {
            res.write(chunk);
          }
        },
      });

      if (!res.writableEnded) {
        res.end();
      }
    } catch (err) {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      console.warn("[Neural TTS Stream Error]", message.slice(0, 220));
      res.status(502).json({
        code: "NEURAL_TTS_ERROR",
        error:
          "Kết nối máy chủ giọng đọc tạm gián đoạn. Vui lòng thử lại hoặc chuyển sang Giọng thiết bị.",
      });
    }
  });

  // Primary free, unlimited Neural TTS endpoint (single continuous voice, buffered for prefetch/cache)
  app.post("/api/tts-neural", async (req: Request, res: Response) => {
    try {
      const rawText = typeof req.body?.text === "string" ? req.body.text : "";
      if (!rawText.trim()) {
        res.status(400).json({
          code: "EMPTY_TEXT",
          error: "Nội dung văn bản cần đọc đang trống.",
        });
        return;
      }
      if (rawText.length > 3000) {
        res.status(400).json({
          code: "TEXT_TOO_LONG",
          error: "Đoạn văn quá dài cho một lượt tổng hợp âm thanh.",
        });
        return;
      }

      const voice: VoiceGender = req.body?.voice === "female" ? "female" : "male";
      const rawStyle = req.body?.style;
      const style: ReadingStyle =
        rawStyle === "natural" || rawStyle === "calm" ? rawStyle : "warm";
      const isHeading = req.body?.isHeading === true;
      const result = await synthesizeNeuralSpeech(rawText, voice, style, isHeading);

      res.setHeader("Content-Type", result.mimeType);
      res.setHeader("Cache-Control", "private, max-age=86400");
      res.send(result.buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message === "EMPTY_TEXT") {
        res.status(400).json({
          code: "EMPTY_TEXT",
          error: "Nội dung văn bản cần đọc đang trống.",
        });
        return;
      }
      if (message === "TEXT_TOO_LONG") {
        res.status(400).json({
          code: "TEXT_TOO_LONG",
          error: "Đoạn văn quá dài cho một lượt tổng hợp âm thanh.",
        });
        return;
      }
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

  const httpServer = http.createServer(app);

  if (!isProduction) {
    const disableHmr = process.env.DISABLE_HMR === "true";
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
      },
      plugins: disableHmr
        ? [
            {
              name: "disable-vite-client-ws-when-hmr-off",
              transform(code, id) {
                if (id.includes("vite/dist/client/client.mjs")) {
                  return code.replace(
                    /const transport = normalizeModuleRunnerTransport\([\s\S]*?\}\)\(\)\);/,
                    "const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });",
                  );
                }
              },
            },
          ]
        : [],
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

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Sách Nói Free For Everyone server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
