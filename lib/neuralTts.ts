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

const MAX_CACHE_ENTRIES = 200;
const audioCache = new Map<string, { buffer: Buffer; mimeType: string }>();

// Per-run LRU cache so recurring English names (e.g. "Dale Carnegie", "First News") are instant 0ms hits
const MAX_RUN_CACHE_ENTRIES = 360;
const runAudioCache = new Map<string, Buffer>();

function getCacheKey(
  voice: VoiceGender,
  style: NeuralReadingStyle,
  isHeading: boolean,
  normalizedText: string,
): string {
  return crypto
    .createHash("sha256")
    .update(`neural-v5|${voice}|${style}|${isHeading ? "H" : "P"}|${normalizedText}`)
    .digest("hex");
}

function getRunCacheKey(run: ExpressiveNeuralRun, voice: VoiceGender, cleanText: string): string {
  return crypto
    .createHash("sha256")
    .update(
      `run-v5|${run.lang}|${voice}|${run.rate}|${run.pitch}|${run.volume}|${cleanText}`,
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
  const framesToTrim = keepBreathPause ? 3 : 10;
  return buffer.subarray(0, buffer.length - FRAME_SIZE_96K * framesToTrim);
}

// Bounded 6-slot concurrency semaphore so multi-run bilingual paragraphs synthesize in a single
// fast parallel wave (~1-2s) while still bounding peak sockets per server instance
const MAX_CONCURRENT_SOCKETS = 6;
let activeSockets = 0;
const socketWaiters: Array<() => void> = [];

async function withSocketSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeSockets >= MAX_CONCURRENT_SOCKETS) {
    await new Promise<void>((resolve) => socketWaiters.push(resolve));
  }
  activeSockets++;
  try {
    return await task();
  } finally {
    activeSockets--;
    const next = socketWaiters.shift();
    if (next) next();
  }
}

const inFlightServerSynth = new Map<string, Promise<Buffer>>();
const inFlightRunSynth = new Map<string, Promise<Buffer>>();

async function synthesizeSingleRun(
  run: ExpressiveNeuralRun,
  voice: VoiceGender,
): Promise<Buffer> {
  const cleanText = cleanRunTextForVoice(run.text);
  const runKey = getRunCacheKey(run, voice, cleanText);

  const cachedRun = getRunFromCache(runKey);
  if (cachedRun) return cachedRun;

  // Deduplicate identical runs appearing multiple times in the same paragraph (e.g. "Dale Carnegie")
  const existingRunPromise = inFlightRunSynth.get(runKey);
  if (existingRunPromise) return existingRunPromise;

  const runPromise = withSocketSlot(async () => {
    const cachedAgain = getRunFromCache(runKey);
    if (cachedAgain) return cachedAgain;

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

    let lastError: unknown;

    for (let attempt = 0; attempt < formats.length; attempt++) {
      const client = new MsEdgeTTS({
        connectionTimeoutMs: 3500,
        synthesisTimeoutMs: 6500,
      });
      try {
        await client.setMetadata(voiceName, formats[attempt], {
          voiceLocale: locale,
        });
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
            setTimeout(resolve, 140 + attempt * 140),
          );
        }
      }
    }

    throw lastError;
  });

  inFlightRunSynth.set(runKey, runPromise);
  try {
    return await runPromise;
  } finally {
    inFlightRunSynth.delete(runKey);
  }
}

export interface NeuralTtsResult {
  buffer: Buffer;
  mimeType: string;
  normalizedText: string;
  cached: boolean;
}

/**
 * Normalizes text, shapes human audiobook phrasing & breathing pauses, applies per-sentence
 * emotional prosody, routes embedded English phrases to native English Neural voices,
 * synthesizes runs concurrently (2-socket pool with run dedupe), and stitches clean MP3 audio.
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

  const runs = buildExpressiveNeuralRuns(rawText, voice, style, isHeading).filter(
    (r) => r.text.trim().length > 0,
  );
  if (runs.length === 0) {
    throw new Error("EMPTY_TEXT");
  }

  const promise = (async () => {
    // Launch all runs through the bounded 2-socket semaphore + per-run deduplication,
    // preserving exact original playback order when concatenating.
    const rawBuffers = await Promise.all(
      runs.map((run) => synthesizeSingleRun(run, voice)),
    );

    const audioBuffers = rawBuffers.map((buf, idx) => {
      const isLast = idx === rawBuffers.length - 1;
      return isLast
        ? buf
        : trimTrailingMp3SilenceForJoin(buf, runs[idx].endsSentence);
    });

    const combined = Buffer.concat(audioBuffers);
    if (combined.length === 0) {
      throw new Error("EMPTY_NEURAL_AUDIO");
    }
    setInCache(cacheKey, combined, "audio/mpeg");
    return combined;
  })();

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
