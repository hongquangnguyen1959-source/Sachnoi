import crypto from "crypto";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import {
  detectSentenceEmotion,
  normalizeTextForSpeech,
  shapeTextForExpressiveNarration,
  type ExpressiveStyle,
} from "../src/utils/speechText.ts";

export type VoiceGender = "female" | "male";
export type NeuralReadingStyle = ExpressiveStyle;

// Single consistent narrator voice for each gender — speaks Vietnamese and embedded English names
// continuously in one unbroken voice without jarring mid-sentence voice switching or gaps.
const VOICE_MAP: Record<VoiceGender, { voiceName: string; locale: string }> = {
  male: { voiceName: "vi-VN-NamMinhNeural", locale: "vi-VN" },
  female: { voiceName: "vi-VN-HoaiMyNeural", locale: "vi-VN" },
};

const MAX_CACHE_ENTRIES = 260;
const audioCache = new Map<string, { buffer: Buffer; mimeType: string }>();

function getCacheKey(
  voice: VoiceGender,
  style: NeuralReadingStyle,
  isHeading: boolean,
  normalizedText: string,
): string {
  return crypto
    .createHash("sha256")
    .update(`neural-v6|${voice}|${style}|${isHeading ? "H" : "P"}|${normalizedText}`)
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

function clampInt(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function formatSignedPercent(n: number): string {
  const v = clampInt(n, -22, 22);
  return `${v >= 0 ? "+" : ""}${v}%`;
}

function formatSignedHz(n: number): string {
  const v = clampInt(n, -10, 10);
  return `${v >= 0 ? "+" : ""}${v}Hz`;
}

/**
 * Computes consistent expressive prosody for a paragraph so the narrator reads smoothly
 * in one natural voice with appropriate emotional tone.
 */
function buildParagraphProsody(
  shapedText: string,
  voice: VoiceGender,
  style: NeuralReadingStyle,
  isHeading: boolean,
): { rate: string; pitch: string; volume: string } {
  let baseRate = -5;
  let basePitch = voice === "male" ? -3 : -2;
  let baseVolume = 2;

  if (style === "natural") {
    baseRate = -2;
    basePitch = voice === "male" ? -2 : -1;
    baseVolume = 0;
  } else if (style === "calm") {
    baseRate = -11;
    basePitch = voice === "male" ? -5 : -4;
    baseVolume = -3;
  }

  const emotion = detectSentenceEmotion(shapedText, isHeading);
  let rateDelta = 0;
  let pitchDelta = 0;
  let volDelta = 0;

  switch (emotion) {
    case "heading":
      rateDelta = -6;
      pitchDelta = -2;
      volDelta = 3;
      break;
    case "question":
      rateDelta = -2;
      pitchDelta = 2;
      volDelta = 1;
      break;
    case "exclamation":
      rateDelta = 1;
      pitchDelta = 2;
      volDelta = 4;
      break;
    case "quote":
      rateDelta = -3;
      pitchDelta = voice === "male" ? -1 : 1;
      volDelta = 1;
      break;
    case "reflective":
      rateDelta = -4;
      pitchDelta = -2;
      volDelta = -1;
      break;
    case "neutral":
      break;
  }

  return {
    rate: formatSignedPercent(baseRate + rateDelta),
    pitch: formatSignedHz(basePitch + pitchDelta),
    volume: formatSignedPercent(baseVolume + volDelta),
  };
}

interface TextChunk {
  text: string;
  endsSentence: boolean;
}

/**
 * Splits long paragraphs (> 165 chars) into balanced ~110-155 char natural sentence/clause chunks
 * (NEVER splitting inside an English name or phrase!). All chunks use the EXACT same voice & prosody
 * and synthesize in parallel, preventing slow 15-25s Bing stalls on long paragraphs while keeping
 * speech 100% continuous and unbroken.
 */
function splitIntoFastSameVoiceChunks(shapedText: string): TextChunk[] {
  const trimmed = shapedText.trim();
  if (!trimmed) return [];
  if (trimmed.length <= 165) {
    return [{ text: trimmed, endsSentence: /[.!?…]["”'’)]*$/.test(trimmed) }];
  }

  const rawSentences =
    trimmed.match(/[^.!?…]+[.!?…]+["”'’)]*(?:\s+|$)|[^.!?…]+$/g) || [trimmed];

  const pieces: TextChunk[] = [];
  for (const raw of rawSentences) {
    const s = raw.trim();
    if (!s) continue;
    if (s.length <= 165) {
      pieces.push({ text: s, endsSentence: true });
      continue;
    }

    // Break an extra-long sentence cleanly at natural commas / colons / semicolons
    const clauses = s.split(/(?<=[,;:])\s+/);
    let buf = "";
    for (let i = 0; i < clauses.length; i++) {
      const clause = clauses[i];
      if (!buf) {
        buf = clause;
      } else if (buf.length + clause.length + 1 <= 155) {
        buf = `${buf} ${clause}`;
      } else {
        pieces.push({ text: buf, endsSentence: false });
        buf = clause;
      }
    }
    if (buf) {
      pieces.push({ text: buf, endsSentence: true });
    }
  }

  // Merge tiny consecutive pieces so we never create unnecessary extra connections
  const merged: TextChunk[] = [];
  for (const piece of pieces) {
    const prev = merged[merged.length - 1];
    if (prev && prev.text.length + piece.text.length + 1 <= 155) {
      prev.text = `${prev.text} ${piece.text}`;
      prev.endsSentence = piece.endsSentence;
    } else {
      merged.push({ ...piece });
    }
  }

  return merged.length > 0 ? merged : [{ text: trimmed, endsSentence: true }];
}

/**
 * Conservatively trims excess trailing silence padding from 24kHz 96kbps MP3 frames (288B/24ms)
 * between consecutive same-voice chunks so sentence & comma flow sounds completely natural.
 */
function trimTrailingMp3SilenceForJoin(buffer: Buffer, endsSentence: boolean): Buffer {
  const FRAME_SIZE_96K = 288;
  if (
    buffer.length < FRAME_SIZE_96K * 24 ||
    buffer[0] !== 0xff ||
    buffer[1] !== 0xf3 ||
    (buffer[2] & 0xf0) !== 0xa0
  ) {
    return buffer;
  }
  const framesToTrim = endsSentence ? 3 : 8;
  return buffer.subarray(0, buffer.length - FRAME_SIZE_96K * framesToTrim);
}

const inFlightServerSynth = new Map<string, Promise<Buffer>>();

interface PreparedPayload {
  cacheKey: string;
  normalizedText: string;
  chunks: TextChunk[];
  voiceName: string;
  locale: string;
  prosody: { rate: string; pitch: string; volume: string };
}

function preparePayload(
  rawText: string,
  voice: VoiceGender,
  style: NeuralReadingStyle,
  isHeading: boolean,
): PreparedPayload {
  const normalizedText = normalizeTextForSpeech(rawText);
  if (!normalizedText) {
    throw new Error("EMPTY_TEXT");
  }
  if (normalizedText.length > 2600) {
    throw new Error("TEXT_TOO_LONG");
  }

  const shapedText = shapeTextForExpressiveNarration(normalizedText);
  const chunks = splitIntoFastSameVoiceChunks(shapedText);
  const { voiceName, locale } = VOICE_MAP[voice];
  const prosody = buildParagraphProsody(shapedText, voice, style, isHeading);
  const cacheKey = getCacheKey(voice, style, isHeading, normalizedText);

  return {
    cacheKey,
    normalizedText,
    chunks,
    voiceName,
    locale,
    prosody,
  };
}

/**
 * Synthesizes a single <= 165-char chunk with full retry resilience and generous 14s timeout
 * so audio is never truncated mid-sentence.
 */
async function synthesizeChunkWithRetry(
  text: string,
  voiceName: string,
  locale: string,
  prosody: { rate: string; pitch: string; volume: string },
  streamCallbacks?: {
    onFirstChunk: (firstChunk: Buffer) => void;
    onChunk: (chunk: Buffer) => void;
  },
): Promise<Buffer> {
  const escapedText = escapeXmlForSsml(text);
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
      connectionTimeoutMs: 4500,
      synthesisTimeoutMs: 14000,
    });
    let emittedAny = false;
    try {
      await client.setMetadata(voiceName, formats[attempt], {
        voiceLocale: locale,
      });
      const { audioStream } =
        attempt < 4
          ? client.toStream(escapedText, prosody)
          : client.toStream(escapedText);

      const parts: Buffer[] = [];
      for await (const rawChunk of audioStream) {
        const buf = Buffer.from(rawChunk);
        if (buf.length > 0) {
          parts.push(buf);
          if (streamCallbacks) {
            if (!emittedAny) {
              emittedAny = true;
              streamCallbacks.onFirstChunk(buf);
            } else {
              streamCallbacks.onChunk(buf);
            }
          }
        }
      }

      client.close();
      const combined = Buffer.concat(parts);
      if (combined.length > 0) {
        return combined;
      }
      throw new Error("EMPTY_NEURAL_AUDIO");
    } catch (err) {
      lastError = err;
      try {
        client.close();
      } catch {
        // Ignore close error
      }
      // Once bytes have been streamed to the caller, don't write a duplicate stream
      if (emittedAny) {
        throw err;
      }
      if (attempt < formats.length - 1) {
        await new Promise((r) => setTimeout(r, 180 + attempt * 160));
      }
    }
  }

  throw lastError;
}

export interface NeuralTtsResult {
  buffer: Buffer;
  mimeType: string;
  normalizedText: string;
  cached: boolean;
}

/**
 * Buffered synthesis for POST prefetch/caching endpoints.
 * Speaks the entire paragraph in ONE consistent voice across parallel short chunks.
 */
export async function synthesizeNeuralSpeech(
  rawText: string,
  voice: VoiceGender,
  style: NeuralReadingStyle = "warm",
  isHeading = false,
): Promise<NeuralTtsResult> {
  const payload = preparePayload(rawText, voice, style, isHeading);

  const cached = getFromCache(payload.cacheKey);
  if (cached) {
    return {
      buffer: cached.buffer,
      mimeType: cached.mimeType,
      normalizedText: payload.normalizedText,
      cached: true,
    };
  }

  const existing = inFlightServerSynth.get(payload.cacheKey);
  if (existing) {
    const buffer = await existing;
    return {
      buffer,
      mimeType: "audio/mpeg",
      normalizedText: payload.normalizedText,
      cached: false,
    };
  }

  const promise = (async () => {
    const rawBuffers = await Promise.all(
      payload.chunks.map((chunk) =>
        synthesizeChunkWithRetry(
          chunk.text,
          payload.voiceName,
          payload.locale,
          payload.prosody,
        ),
      ),
    );

    const stitched = rawBuffers.map((buf, idx) => {
      const isLast = idx === rawBuffers.length - 1;
      return isLast
        ? buf
        : trimTrailingMp3SilenceForJoin(buf, payload.chunks[idx].endsSentence);
    });

    const combined = Buffer.concat(stitched);
    if (combined.length === 0) {
      throw new Error("EMPTY_NEURAL_AUDIO");
    }
    setInCache(payload.cacheKey, combined, "audio/mpeg");
    return combined;
  })();

  inFlightServerSynth.set(payload.cacheKey, promise);
  try {
    const buffer = await promise;
    return {
      buffer,
      mimeType: "audio/mpeg",
      normalizedText: payload.normalizedText,
      cached: false,
    };
  } finally {
    inFlightServerSynth.delete(payload.cacheKey);
  }
}

/**
 * Progressive streaming synthesis for GET /api/tts-neural:
 * - Streams Chunk 0 live to <audio> as soon as the first audio packet arrives!
 * - Simultaneously synthesizes Chunks 1..N in parallel in the same voice and appends them seamlessly!
 * - Caches the full concatenated MP3 in RAM for instant 0ms replay & voice-switch hits.
 */
export async function streamNeuralSpeech(
  rawText: string,
  voice: VoiceGender,
  style: NeuralReadingStyle,
  isHeading: boolean,
  callbacks: {
    onHeadersReady: () => void;
    onChunk: (chunk: Buffer) => void;
  },
): Promise<{ startedStreaming: boolean }> {
  const payload = preparePayload(rawText, voice, style, isHeading);

  const cached = getFromCache(payload.cacheKey);
  if (cached) {
    callbacks.onHeadersReady();
    callbacks.onChunk(cached.buffer);
    return { startedStreaming: true };
  }

  const existing = inFlightServerSynth.get(payload.cacheKey);
  if (existing) {
    const buffer = await existing;
    callbacks.onHeadersReady();
    callbacks.onChunk(buffer);
    return { startedStreaming: true };
  }

  let startedStreaming = false;
  const remainingPromises = payload.chunks.slice(1).map((chunk) =>
    synthesizeChunkWithRetry(
      chunk.text,
      payload.voiceName,
      payload.locale,
      payload.prosody,
    ),
  );

  try {
    const firstBuf = await synthesizeChunkWithRetry(
      payload.chunks[0].text,
      payload.voiceName,
      payload.locale,
      payload.prosody,
      {
        onFirstChunk: (firstPacket) => {
          startedStreaming = true;
          callbacks.onHeadersReady();
          callbacks.onChunk(firstPacket);
        },
        onChunk: (packet) => {
          callbacks.onChunk(packet);
        },
      },
    );

    const allBuffers: Buffer[] = [firstBuf];
    for (let i = 0; i < remainingPromises.length; i++) {
      const nextBuf = await remainingPromises[i];
      const isLast = i === remainingPromises.length - 1;
      const chunkMeta = payload.chunks[i + 1];
      const readyBuf = isLast
        ? nextBuf
        : trimTrailingMp3SilenceForJoin(nextBuf, chunkMeta.endsSentence);
      callbacks.onChunk(readyBuf);
      allBuffers.push(readyBuf);
    }

    const combined = Buffer.concat(allBuffers);
    if (combined.length > 0) {
      setInCache(payload.cacheKey, combined, "audio/mpeg");
    }
    return { startedStreaming: true };
  } catch (err) {
    // Prevent unhandled rejections on remaining background chunk promises
    for (const p of remainingPromises) {
      p.catch(() => {});
    }
    if (startedStreaming) {
      return { startedStreaming: true };
    }
    throw err;
  }
}
