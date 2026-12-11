import crypto from "crypto";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import {
  detectSentenceEmotion,
  normalizeTextForSpeech,
  shapeTextForExpressiveNarration,
  splitNeuralBilingualRuns,
  type ExpressiveStyle,
} from "../src/utils/speechText.ts";

export type VoiceGender = "female" | "male";
export type NeuralReadingStyle = ExpressiveStyle;
type SpeechLang = "vi" | "en";

// Authentic native Vietnamese voices paired with closely timbre-matched native US English voices.
// Both pairs support Edge TTS WordBoundary metadata so we trim Edge's ~900-1250ms padded silence
// down to ~72ms inter-word spacing for completely seamless, zero-gap bilingual transitions.
const VOICE_PAIR_MAP: Record<
  VoiceGender,
  Record<SpeechLang, { voiceName: string; locale: string }>
> = {
  male: {
    vi: { voiceName: "vi-VN-NamMinhNeural", locale: "vi-VN" },
    en: { voiceName: "en-US-AndrewNeural", locale: "en-US" },
  },
  female: {
    vi: { voiceName: "vi-VN-HoaiMyNeural", locale: "vi-VN" },
    en: { voiceName: "en-US-AvaNeural", locale: "en-US" },
  },
};

const MAX_CACHE_ENTRIES = 260;
const audioCache = new Map<string, { buffer: Buffer; mimeType: string }>();

const MAX_RUN_CACHE_ENTRIES = 420;
const runCache = new Map<string, SynthesizedChunk>();

function getCacheKey(
  voice: VoiceGender,
  style: NeuralReadingStyle,
  isHeading: boolean,
  normalizedText: string,
): string {
  return crypto
    .createHash("sha256")
    .update(`neural-v7|${voice}|${style}|${isHeading ? "H" : "P"}|${normalizedText}`)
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

function getRunFromCache(key: string): SynthesizedChunk | undefined {
  const hit = runCache.get(key);
  if (!hit) return undefined;
  runCache.delete(key);
  runCache.set(key, hit);
  return hit;
}

function setRunInCache(key: string, chunk: SynthesizedChunk): void {
  if (runCache.size >= MAX_RUN_CACHE_ENTRIES) {
    const oldestKey = runCache.keys().next().value;
    if (oldestKey) runCache.delete(oldestKey);
  }
  runCache.set(key, chunk);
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

interface ProsodyConfig {
  rate: string;
  pitch: string;
  volume: string;
}

/**
 * Computes consistent expressive prosody for a paragraph and matching timbre prosody
 * for embedded English words/names so bilingual transitions feel smooth and cohesive.
 */
function buildParagraphProsody(
  rawText: string,
  voice: VoiceGender,
  style: NeuralReadingStyle,
  isHeading: boolean,
): { vi: ProsodyConfig; en: ProsodyConfig } {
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

  const emotion = detectSentenceEmotion(rawText, isHeading);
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
    vi: {
      rate: formatSignedPercent(baseRate + rateDelta),
      pitch: formatSignedHz(basePitch + pitchDelta),
      volume: formatSignedPercent(baseVolume + volDelta),
    },
    // Slightly crisper tempo & subtle pitch alignment for embedded English names/phrases
    en: {
      rate: formatSignedPercent(baseRate + 2),
      pitch: formatSignedHz(voice === "male" ? -2 : -1),
      volume: formatSignedPercent(baseVolume),
    },
  };
}

interface TextChunk {
  text: string;
  lang: SpeechLang;
  endsSentence: boolean;
}

function splitLongSingleLangRun(text: string, lang: SpeechLang): TextChunk[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= 165) {
    return [{ text: trimmed, lang, endsSentence: /[.!?…]["”'’)]*$/.test(trimmed) }];
  }

  const rawSentences =
    trimmed.match(/[^.!?…]+[.!?…]+["”'’)]*(?:\s+|$)|[^.!?…]+$/g) || [trimmed];

  const pieces: TextChunk[] = [];
  for (const raw of rawSentences) {
    const s = raw.trim();
    if (!s) continue;
    if (s.length <= 165) {
      pieces.push({
        text: s,
        lang,
        endsSentence: /[.!?…]["”'’)]*$/.test(s),
      });
      continue;
    }

    const clauses = s.split(/(?<=[,;:])\s+/);
    let buf = "";
    for (let i = 0; i < clauses.length; i++) {
      const clause = clauses[i];
      if (!buf) {
        buf = clause;
      } else if (buf.length + clause.length + 1 <= 155) {
        buf = `${buf} ${clause}`;
      } else {
        pieces.push({ text: buf, lang, endsSentence: false });
        buf = clause;
      }
    }
    if (buf) {
      pieces.push({
        text: buf,
        lang,
        endsSentence: /[.!?…]["”'’)]*$/.test(buf),
      });
    }
  }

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

  return merged.length > 0
    ? merged
    : [{ text: trimmed, lang, endsSentence: /[.!?…]["”'’)]*$/.test(trimmed) }];
}

/**
 * Splits shaped text into bilingual Vietnamese / native English runs, then subdivides
 * any long single-language run (> 165 chars) for fast parallel synthesis.
 */
function buildBilingualChunks(shapedText: string): TextChunk[] {
  const bilingualRuns = splitNeuralBilingualRuns(shapedText);
  if (bilingualRuns.length === 0) return [];

  const chunks: TextChunk[] = [];
  for (const run of bilingualRuns) {
    const subChunks = splitLongSingleLangRun(run.text, run.lang);
    chunks.push(...subChunks);
  }
  return chunks;
}

// MPEG-2 Layer III bitrate lookup table (kbps) for 24kHz Edge TTS streams
const MPEG2_L3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const MPEG2_SAMPLE_RATES = [22050, 24000, 16000, 0];

interface Mp3FrameInfo {
  offset: number;
  length: number;
  startMs: number;
  durationMs: number;
}

/**
 * Parses MPEG-2/2.5 Layer III frame boundaries so silence trimming always slices cleanly
 * on exact frame edges without audio clicks or corrupt frames.
 */
function parseMp3Frames(buf: Buffer): Mp3FrameInfo[] {
  const frames: Mp3FrameInfo[] = [];
  let offset = 0;
  let elapsedMs = 0;

  while (offset + 4 <= buf.length) {
    const b0 = buf[offset];
    const b1 = buf[offset + 1];
    const b2 = buf[offset + 2];

    // Check 11-bit MP3 frame sync (0xFF, top 3 bits of b1 === 111)
    if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) {
      offset++;
      continue;
    }

    const versionBits = (b1 >> 3) & 0x03; // 2 = MPEG-2, 3 = MPEG-1, 0 = MPEG-2.5
    const layerBits = (b1 >> 1) & 0x03; // 1 = Layer III
    const bitrateIdx = (b2 >> 4) & 0x0f;
    const sampleRateIdx = (b2 >> 2) & 0x03;
    const padding = (b2 >> 1) & 0x01;

    if (layerBits !== 1 || bitrateIdx === 0 || bitrateIdx === 15 || sampleRateIdx === 3) {
      offset++;
      continue;
    }

    let frameLen = 0;
    let durationMs = 24;

    if (versionBits === 2) {
      // MPEG-2 Layer III (24kHz -> 576 samples/frame = 24ms)
      const bitrate = MPEG2_L3_BITRATES[bitrateIdx] * 1000;
      const sampleRate = MPEG2_SAMPLE_RATES[sampleRateIdx];
      if (!bitrate || !sampleRate) {
        offset++;
        continue;
      }
      frameLen = Math.floor((72 * bitrate) / sampleRate) + padding;
      durationMs = (576 / sampleRate) * 1000;
    } else if (versionBits === 3) {
      // MPEG-1 Layer III fallback
      const mpeg1Bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
      const mpeg1Rates = [44100, 48000, 32000, 0];
      const bitrate = mpeg1Bitrates[bitrateIdx] * 1000;
      const sampleRate = mpeg1Rates[sampleRateIdx];
      if (!bitrate || !sampleRate) {
        offset++;
        continue;
      }
      frameLen = Math.floor((144 * bitrate) / sampleRate) + padding;
      durationMs = (1152 / sampleRate) * 1000;
    } else {
      offset++;
      continue;
    }

    if (frameLen < 24 || offset + frameLen > buf.length) {
      break;
    }

    frames.push({
      offset,
      length: frameLen,
      startMs: elapsedMs,
      durationMs,
    });
    offset += frameLen;
    elapsedMs += durationMs;
  }

  return frames;
}

interface SynthesizedChunk {
  buffer: Buffer;
  firstStartMs: number | null;
  lastEndMs: number | null;
}

/**
 * Trims Edge TTS's bloated leading (~100ms) and trailing (~900-1250ms) silence padding
 * using exact WordBoundary millisecond timestamps so Vietnamese <-> English transitions
 * flow seamlessly with natural inter-word spacing (~72ms) and zero awkward pause.
 */
function trimChunkMp3ForJoin(
  synth: SynthesizedChunk,
  options: {
    trimLead: boolean;
    trimTrail: boolean;
    endsSentence: boolean;
    isMidSentenceLangSwitch: boolean;
    isFinalChunk: boolean;
  },
): Buffer {
  const { buffer, firstStartMs, lastEndMs } = synth;
  if (buffer.length < 1024) return buffer;

  const frames = parseMp3Frames(buffer);
  if (frames.length < 6) return buffer;

  let startIdx = 0;
  let endIdx = frames.length;

  if (options.trimLead && firstStartMs !== null && firstStartMs > 30) {
    const leadKeepMs = options.isMidSentenceLangSwitch ? 24 : 36;
    const targetStartMs = Math.max(0, firstStartMs - leadKeepMs);
    while (startIdx < frames.length - 4 && frames[startIdx].startMs + frames[startIdx].durationMs <= targetStartMs) {
      startIdx++;
    }
  }

  if (options.trimTrail && lastEndMs !== null && lastEndMs > 0) {
    const trailKeepMs = options.isFinalChunk
      ? 240
      : options.endsSentence
        ? 210
        : options.isMidSentenceLangSwitch
          ? 48
          : 72;
    const targetEndMs = lastEndMs + trailKeepMs;
    while (endIdx > startIdx + 4 && frames[endIdx - 1].startMs >= targetEndMs) {
      endIdx--;
    }
  }

  if (startIdx === 0 && endIdx === frames.length) {
    return buffer;
  }

  const sliceStart = frames[startIdx].offset;
  const lastFrame = frames[endIdx - 1];
  const sliceEnd = lastFrame.offset + lastFrame.length;
  return buffer.subarray(sliceStart, sliceEnd);
}

const inFlightServerSynth = new Map<string, Promise<Buffer>>();

interface PreparedPayload {
  cacheKey: string;
  normalizedText: string;
  chunks: TextChunk[];
  voice: VoiceGender;
  prosody: { vi: ProsodyConfig; en: ProsodyConfig };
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
  const chunks = buildBilingualChunks(shapedText);
  // Detect emotional tone from rawText (so quoted speech still gets subtle warm inflection even after quotes are stripped)
  const prosody = buildParagraphProsody(rawText, voice, style, isHeading);
  const cacheKey = getCacheKey(voice, style, isHeading, normalizedText);

  return {
    cacheKey,
    normalizedText,
    chunks,
    voice,
    prosody,
  };
}

/**
 * Synthesizes a single chunk with WordBoundary metadata enabled (for frame-exact silence trimming)
 * and full retry resilience. Caches short English phrases (e.g. "Freud", "Dale Carnegie") in RAM
 * for instant 0ms reuse across the book.
 */
async function synthesizeChunkWithRetry(
  text: string,
  voiceName: string,
  locale: string,
  prosody: ProsodyConfig,
  streamCallbacks?: {
    onFirstChunk: (firstChunk: Buffer) => void;
    onChunk: (chunk: Buffer) => void;
  },
): Promise<SynthesizedChunk> {
  const runKey = !streamCallbacks && text.length <= 90
    ? `${voiceName}|${prosody.rate}|${prosody.pitch}|${prosody.volume}|${text}`
    : "";

  if (runKey) {
    const cachedRun = getRunFromCache(runKey);
    if (cachedRun) return cachedRun;
  }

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
      const enableWordBoundary = attempt < 4;
      await client.setMetadata(voiceName, formats[attempt], {
        voiceLocale: locale,
        wordBoundaryEnabled: enableWordBoundary,
      });
      const { audioStream, metadataStream } =
        attempt < 4
          ? client.toStream(escapedText, prosody)
          : client.toStream(escapedText);

      let firstStartMs: number | null = null;
      let lastEndMs: number | null = null;

      if (metadataStream) {
        metadataStream.on("data", (rawMeta: Buffer | string) => {
          try {
            const parsed = JSON.parse(rawMeta.toString("utf8")) as {
              Metadata?: Array<{
                Type?: string;
                Data?: { Offset?: number; Duration?: number };
              }>;
            };
            for (const item of parsed.Metadata || []) {
              if (
                item.Type === "WordBoundary" &&
                typeof item.Data?.Offset === "number" &&
                typeof item.Data?.Duration === "number"
              ) {
                const startMs = item.Data.Offset / 10000;
                const endMs = (item.Data.Offset + item.Data.Duration) / 10000;
                if (firstStartMs === null || startMs < firstStartMs) {
                  firstStartMs = startMs;
                }
                if (lastEndMs === null || endMs > lastEndMs) {
                  lastEndMs = endMs;
                }
              }
            }
          } catch {
            // Ignore malformed metadata packets
          }
        });
      }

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
        const result: SynthesizedChunk = {
          buffer: combined,
          firstStartMs,
          lastEndMs,
        };
        if (runKey) {
          setRunInCache(runKey, result);
        }
        return result;
      }
      throw new Error("EMPTY_NEURAL_AUDIO");
    } catch (err) {
      lastError = err;
      try {
        client.close();
      } catch {
        // Ignore close error
      }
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

function stitchSynthesizedChunks(
  chunks: TextChunk[],
  synthesized: SynthesizedChunk[],
): Buffer[] {
  return synthesized.map((synth, idx) => {
    const cur = chunks[idx];
    const prev = idx > 0 ? chunks[idx - 1] : null;
    const next = idx < chunks.length - 1 ? chunks[idx + 1] : null;
    const isFinalChunk = idx === chunks.length - 1;
    const prevLangSwitch = prev !== null && prev.lang !== cur.lang;
    const nextLangSwitch = next !== null && next.lang !== cur.lang;

    return trimChunkMp3ForJoin(synth, {
      trimLead: idx > 0,
      trimTrail: true,
      endsSentence: cur.endsSentence,
      isMidSentenceLangSwitch: prevLangSwitch || nextLangSwitch,
      isFinalChunk,
    });
  });
}

export interface NeuralTtsResult {
  buffer: Buffer;
  mimeType: string;
  normalizedText: string;
  cached: boolean;
}

/**
 * Buffered synthesis for POST prefetch/caching endpoints.
 * Speaks Vietnamese in Nam Minh / Hoài My and embedded English in native US English
 * (Andrew / Ava) with frame-exact WordBoundary silence trimming for zero-gap flow.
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
    const synthesized = await Promise.all(
      payload.chunks.map((chunk) => {
        const target = VOICE_PAIR_MAP[payload.voice][chunk.lang];
        const prosody = payload.prosody[chunk.lang];
        return synthesizeChunkWithRetry(
          chunk.text,
          target.voiceName,
          target.locale,
          prosody,
        );
      }),
    );

    const stitched = stitchSynthesizedChunks(payload.chunks, synthesized);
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
 * - For single-chunk paragraphs: streams live packet-by-packet for instant start (~0.4s).
 * - For multi-chunk / bilingual paragraphs: starts ALL chunks in parallel at t=0, trims
 *   Chunk 0's bloated ~900ms trailing silence down to ~48ms using exact WordBoundary frames
 *   as soon as Chunk 0 finishes (~0.4-0.6s), then streams each subsequent trimmed chunk
 *   seamlessly so VI <-> EN transitions have ZERO awkward pauses!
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

  // Single-chunk fast path: live packet streaming with zero buffering delay
  if (payload.chunks.length === 1) {
    let startedStreaming = false;
    const only = payload.chunks[0];
    const target = VOICE_PAIR_MAP[payload.voice][only.lang];
    const prosody = payload.prosody[only.lang];
    const synth = await synthesizeChunkWithRetry(
      only.text,
      target.voiceName,
      target.locale,
      prosody,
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
    const trimmedForCache = trimChunkMp3ForJoin(synth, {
      trimLead: false,
      trimTrail: true,
      endsSentence: only.endsSentence,
      isMidSentenceLangSwitch: false,
      isFinalChunk: true,
    });
    if (trimmedForCache.length > 0) {
      setInCache(payload.cacheKey, trimmedForCache, "audio/mpeg");
    }
    return { startedStreaming };
  }

  // Multi-chunk / bilingual path: synthesize ALL chunks concurrently, trim exact silence
  // on every chunk boundary (including Chunk 0's ~900ms tail), and emit progressively!
  let startedStreaming = false;
  const chunkPromises = payload.chunks.map((chunk) => {
    const target = VOICE_PAIR_MAP[payload.voice][chunk.lang];
    const prosody = payload.prosody[chunk.lang];
    return synthesizeChunkWithRetry(
      chunk.text,
      target.voiceName,
      target.locale,
      prosody,
    );
  });

  try {
    const allBuffers: Buffer[] = [];
    for (let i = 0; i < chunkPromises.length; i++) {
      const synth = await chunkPromises[i];
      const cur = payload.chunks[i];
      const prev = i > 0 ? payload.chunks[i - 1] : null;
      const next = i < payload.chunks.length - 1 ? payload.chunks[i + 1] : null;
      const isFinalChunk = i === payload.chunks.length - 1;
      const prevLangSwitch = prev !== null && prev.lang !== cur.lang;
      const nextLangSwitch = next !== null && next.lang !== cur.lang;

      const trimmed = trimChunkMp3ForJoin(synth, {
        trimLead: i > 0,
        trimTrail: true,
        endsSentence: cur.endsSentence,
        isMidSentenceLangSwitch: prevLangSwitch || nextLangSwitch,
        isFinalChunk,
      });

      if (!startedStreaming) {
        startedStreaming = true;
        callbacks.onHeadersReady();
      }
      callbacks.onChunk(trimmed);
      allBuffers.push(trimmed);
    }

    const combined = Buffer.concat(allBuffers);
    if (combined.length > 0) {
      setInCache(payload.cacheKey, combined, "audio/mpeg");
    }
    return { startedStreaming: true };
  } catch (err) {
    for (const p of chunkPromises) {
      p.catch(() => {});
    }
    if (startedStreaming) {
      return { startedStreaming: true };
    }
    throw err;
  }
}
