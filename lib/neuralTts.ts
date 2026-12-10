import crypto from "crypto";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import {
  normalizeTextForSpeech,
  splitParagraphBySentenceLanguage,
  type BilingualRun,
} from "../src/utils/speechText.ts";

export type VoiceGender = "female" | "male";

const VOICE_MAP: Record<
  "vi" | "en",
  Record<VoiceGender, { voiceName: string; locale: string }>
> = {
  vi: {
    male: { voiceName: "vi-VN-NamMinhNeural", locale: "vi-VN" },
    female: { voiceName: "vi-VN-HoaiMyNeural", locale: "vi-VN" },
  },
  en: {
    male: { voiceName: "en-US-AndrewMultilingualNeural", locale: "en-US" },
    female: { voiceName: "en-US-AvaMultilingualNeural", locale: "en-US" },
  },
};

const MAX_CACHE_ENTRIES = 120;
const audioCache = new Map<string, { buffer: Buffer; mimeType: string }>();

function getCacheKey(voice: VoiceGender, normalizedText: string): string {
  return crypto
    .createHash("sha256")
    .update(`neural-v2|${voice}|${normalizedText}`)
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

// Serialized synthesis queue + in-flight deduplication to avoid concurrent Bing WebSocket drops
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

async function synthesizeSingleRun(
  text: string,
  lang: "vi" | "en",
  voice: VoiceGender,
): Promise<Buffer> {
  const { voiceName, locale } = VOICE_MAP[lang][voice];
  const escapedText = escapeXmlForSsml(text);
  const formats = [
    OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
  ];

  // Polite pacing between consecutive Bing connections avoids transient socket resets
  const sinceLast = Date.now() - lastSynthFinishedAt;
  if (sinceLast < 180) {
    await new Promise((r) => setTimeout(r, 180 - sinceLast));
  }

  let lastError: unknown;

  for (let attempt = 0; attempt < formats.length; attempt++) {
    const client = new MsEdgeTTS({
      connectionTimeoutMs: 9000,
      synthesisTimeoutMs: 20000,
    });
    try {
      await client.setMetadata(voiceName, formats[attempt], {
        voiceLocale: locale,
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
          setTimeout(resolve, 260 + attempt * 220),
        );
      }
    }
  }

  lastSynthFinishedAt = Date.now();
  throw lastError;
}

export interface NeuralTtsResult {
  buffer: Buffer;
  mimeType: string;
  normalizedText: string;
  cached: boolean;
}

/**
 * Normalizes text (reconstructing spaced PDF titles, cleaning URLs/symbols, fixing ALL-CAPS),
 * detects Vietnamese vs English sentences, and synthesizes natural MP3 narration.
 */
export async function synthesizeNeuralSpeech(
  rawText: string,
  voice: VoiceGender,
): Promise<NeuralTtsResult> {
  const normalizedText = normalizeTextForSpeech(rawText);
  if (!normalizedText) {
    throw new Error("EMPTY_TEXT");
  }
  if (normalizedText.length > 2600) {
    throw new Error("TEXT_TOO_LONG");
  }

  const cacheKey = getCacheKey(voice, normalizedText);
  const cached = getFromCache(cacheKey);
  if (cached) {
    return {
      buffer: cached.buffer,
      mimeType: cached.mimeType,
      normalizedText,
      cached: true,
    };
  }

  const existing = inFlightServerSynth.get(cacheKey);
  if (existing) {
    const buffer = await existing;
    return {
      buffer,
      mimeType: "audio/mpeg",
      normalizedText,
      cached: false,
    };
  }

  let runs: BilingualRun[] = splitParagraphBySentenceLanguage(normalizedText);
  // Keep latency snappy by avoiding excessive fragmentation
  if (runs.length > 4) {
    const enChars = runs
      .filter((r) => r.lang === "en")
      .reduce((sum, r) => sum + r.text.length, 0);
    const dominantLang: "vi" | "en" =
      enChars > normalizedText.length * 0.6 ? "en" : "vi";
    runs = [{ text: normalizedText, lang: dominantLang }];
  }

  const promise = enqueueSynthesis(async () => {
    const cachedNow = getFromCache(cacheKey);
    if (cachedNow) return cachedNow.buffer;

    const audioBuffers: Buffer[] = [];
    for (const run of runs) {
      if (!run.text.trim()) continue;
      const buf = await synthesizeSingleRun(run.text, run.lang, voice);
      audioBuffers.push(buf);
    }

    const combined = Buffer.concat(audioBuffers);
    if (combined.length === 0) {
      throw new Error("EMPTY_NEURAL_AUDIO");
    }
    setInCache(cacheKey, combined, "audio/mpeg");
    return combined;
  });

  inFlightServerSynth.set(cacheKey, promise);
  try {
    const buffer = await promise;
    return {
      buffer,
      mimeType: "audio/mpeg",
      normalizedText,
      cached: false,
    };
  } finally {
    inFlightServerSynth.delete(cacheKey);
  }
}
