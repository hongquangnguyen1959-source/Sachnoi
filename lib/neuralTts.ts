import crypto from "crypto";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import {
  buildExpressiveNeuralRuns,
  normalizeTextForSpeech,
  type ExpressiveNeuralRun,
  type ExpressiveStyle,
} from "../src/utils/speechText.ts";

export type VoiceGender = "female" | "male";
export type NeuralReadingStyle = ExpressiveStyle;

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

const MAX_CACHE_ENTRIES = 160;
const audioCache = new Map<string, { buffer: Buffer; mimeType: string }>();

// Per-run LRU cache so recurring English names (e.g. "Dale Carnegie", "First News") are instant 0ms hits
const MAX_RUN_CACHE_ENTRIES = 280;
const runAudioCache = new Map<string, Buffer>();

function getCacheKey(
  voice: VoiceGender,
  style: NeuralReadingStyle,
  isHeading: boolean,
  normalizedText: string,
): string {
  return crypto
    .createHash("sha256")
    .update(`neural-v4|${voice}|${style}|${isHeading ? "H" : "P"}|${normalizedText}`)
    .digest("hex");
}

function getRunCacheKey(run: ExpressiveNeuralRun, voice: VoiceGender, cleanText: string): string {
  return crypto
    .createHash("sha256")
    .update(
      `run-v4|${run.lang}|${voice}|${run.rate}|${run.pitch}|${run.volume}|${cleanText}`,
    )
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

function getRunFromCache(key: string): Buffer | undefined {
  const hit = runAudioCache.get(key);
  if (!hit) return undefined;
  runAudioCache.delete(key);
  runAudioCache.set(key, hit);
  return hit;
}

function setRunInCache(key: string, buffer: Buffer): void {
  if (runAudioCache.size >= MAX_RUN_CACHE_ENTRIES) {
    const oldestKey = runAudioCache.keys().next().value;
    if (oldestKey) runAudioCache.delete(oldestKey);
  }
  runAudioCache.set(key, buffer);
}

function escapeXmlForSsml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function cleanRunTextForVoice(text: string): string {
  return text.replace(/^["“”'‘’]+|["“”'‘’]+$/g, "").trim() || text.trim();
}

/**
 * Conservatively trims trailing silence padding frames from a 24kHz mono 96kbps MP3 clip
 * (288 bytes/frame, 24ms/frame) when stitching mid-sentence bilingual runs, while preserving
 * natural human breathing pauses at true sentence endings.
 */
function trimTrailingMp3SilenceForJoin(buffer: Buffer, keepBreathPause: boolean): Buffer {
  const FRAME_SIZE_96K = 288;
  if (
    buffer.length < FRAME_SIZE_96K * 24 ||
    buffer[0] !== 0xff ||
    buffer[1] !== 0xf3 ||
    (buffer[2] & 0xf0) !== 0xa0
  ) {
    return buffer;
  }
  // At sentence boundaries, trim only 3 excess frames (~72ms) to preserve a natural human breath;
  // mid-sentence Vietnamese<->English joins trim 10 frames (~240ms) for smooth seamless flow.
  const framesToTrim = keepBreathPause ? 3 : 10;
  return buffer.subarray(0, buffer.length - FRAME_SIZE_96K * framesToTrim);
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
  run: ExpressiveNeuralRun,
  voice: VoiceGender,
): Promise<Buffer> {
  const cleanText = cleanRunTextForVoice(run.text);
  const runKey = getRunCacheKey(run, voice, cleanText);
  const cachedRun = getRunFromCache(runKey);
  if (cachedRun) return cachedRun;

  const { voiceName, locale } = VOICE_MAP[run.lang][voice];
  const escapedText = escapeXmlForSsml(cleanText);
  const prosodyOptions = {
    rate: run.rate,
    pitch: run.pitch,
    volume: run.volume,
  };

  const formats = [
    OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
    OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
  ];

  // Brief spacing between consecutive Bing connections avoids rapid socket resets
  const sinceLast = Date.now() - lastSynthFinishedAt;
  if (sinceLast < 80) {
    await new Promise((r) => setTimeout(r, 80 - sinceLast));
  }

  let lastError: unknown;

  for (let attempt = 0; attempt < formats.length; attempt++) {
    const client = new MsEdgeTTS({
      connectionTimeoutMs: 4500,
      synthesisTimeoutMs: 8500,
    });
    try {
      await client.setMetadata(voiceName, formats[attempt], {
        voiceLocale: locale,
      });
      // Pass real prosody options on attempts 0..3; fallback to plain if last attempt
      const { audioStream } =
        attempt < 4
          ? client.toStream(escapedText, prosodyOptions)
          : client.toStream(escapedText);
      const chunks: Buffer[] = [];
      for await (const chunk of audioStream) {
        chunks.push(Buffer.from(chunk));
      }
      const buffer = Buffer.concat(chunks);
      client.close();
      if (buffer.length > 0) {
        lastSynthFinishedAt = Date.now();
        setRunInCache(runKey, buffer);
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
          setTimeout(resolve, 150 + attempt * 140),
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
 * Normalizes text, shapes human audiobook phrasing & breathing pauses, applies per-sentence
 * emotional prosody (questions, exclamations, quotes, reflective moments, headings, cadence wave),
 * routes embedded English phrases to native English Neural voices, and stitches clean MP3 audio.
 */
export async function synthesizeNeuralSpeech(
  rawText: string,
  voice: VoiceGender,
  style: NeuralReadingStyle = "warm",
  isHeading = false,
): Promise<NeuralTtsResult> {
  const normalizedText = normalizeTextForSpeech(rawText);
  if (!normalizedText) {
    throw new Error("EMPTY_TEXT");
  }
  if (normalizedText.length > 2600) {
    throw new Error("TEXT_TOO_LONG");
  }

  const cacheKey = getCacheKey(voice, style, isHeading, normalizedText);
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

  const runs = buildExpressiveNeuralRuns(rawText, voice, style, isHeading);
  if (runs.length === 0) {
    throw new Error("EMPTY_TEXT");
  }

  const promise = enqueueSynthesis(async () => {
    const cachedNow = getFromCache(cacheKey);
    if (cachedNow) return cachedNow.buffer;

    const audioBuffers: Buffer[] = [];
    for (let i = 0; i < runs.length; i++) {
      const run = runs[i];
      if (!run.text.trim()) continue;
      const buf = await synthesizeSingleRun(run, voice);
      const isLast = i === runs.length - 1;
      audioBuffers.push(
        isLast ? buf : trimTrailingMp3SilenceForJoin(buf, run.endsSentence),
      );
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
