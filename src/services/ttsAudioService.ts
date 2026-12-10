import type { ReadingStyle, VoiceGender } from "../types";
import {
  loadCachedAudioBlob,
  saveCachedAudioBlob,
} from "./storageService";

export class TtsApiError extends Error {
  code: string;

  constructor(message: string, code = "NEURAL_TTS_ERROR") {
    super(message);
    this.name = "TtsApiError";
    this.code = code;
  }
}

const MAX_CLIENT_CACHE = 220;
const audioUrlCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string>>();

function makeKey(
  text: string,
  voice: VoiceGender,
  style: ReadingStyle,
  isHeading = false,
): string {
  return `neural-v6::${voice}::${style}::${isHeading ? "H" : "P"}::${text.trim()}`;
}

/**
 * Builds a same-origin GET progressive MP3 streaming URL so <audio> can start playing
 * as soon as the very first audio chunk arrives (~0.4-0.8s) on uncached clicks or voice switches.
 * Returns null if the URL would exceed safe browser/proxy length limits (falling back to POST).
 */
export function buildStreamingNarrationUrl(
  text: string,
  voice: VoiceGender,
  style: ReadingStyle,
  isHeading = false,
): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const params = new URLSearchParams({
    v: "6",
    voice,
    style,
    isHeading: isHeading ? "1" : "0",
    text: trimmed,
  });
  const url = `/api/tts-neural?${params.toString()}`;
  return url.length <= 3600 ? url : null;
}

function storeCachedUrl(key: string, objectUrl: string): void {
  if (audioUrlCache.size >= MAX_CLIENT_CACHE) {
    const oldestKey = audioUrlCache.keys().next().value;
    if (oldestKey) {
      const oldUrl = audioUrlCache.get(oldestKey);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      audioUrlCache.delete(oldestKey);
    }
  }
  audioUrlCache.set(key, objectUrl);
}

/**
 * Synchronous in-memory cache lookup so preloaded paragraphs play with 0ms delay
 * and never flash a loading spinner.
 */
export function getCachedNarrationUrlSync(
  text: string,
  voice: VoiceGender,
  style: ReadingStyle,
  isHeading = false,
): string | null {
  const key = makeKey(text, voice, style, isHeading);
  const hit = audioUrlCache.get(key);
  if (!hit) return null;
  audioUrlCache.delete(key);
  audioUrlCache.set(key, hit);
  return hit;
}

/**
 * Checks RAM cache then IndexedDB (~2-5ms) without touching the network.
 */
export async function getLocalCachedNarrationUrl(
  text: string,
  voice: VoiceGender,
  style: ReadingStyle,
  isHeading = false,
): Promise<string | null> {
  const syncHit = getCachedNarrationUrlSync(text, voice, style, isHeading);
  if (syncHit) return syncHit;

  const key = makeKey(text, voice, style, isHeading);
  const storedBlob = await loadCachedAudioBlob(key);
  if (!storedBlob) return null;

  const objectUrl = URL.createObjectURL(storedBlob);
  storeCachedUrl(key, objectUrl);
  return objectUrl;
}

async function fetchAudioBlobWithRetry(
  text: string,
  voice: VoiceGender,
  style: ReadingStyle,
  isHeading: boolean,
): Promise<Blob> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch("/api/tts-neural", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, voice, style, isHeading }),
      });

      if (!res.ok) {
        let message = "Không thể tạo âm thanh cho đoạn văn này.";
        let code = "NEURAL_TTS_ERROR";
        try {
          const errJson = (await res.json()) as { error?: string; code?: string };
          if (errJson?.error) message = errJson.error;
          if (errJson?.code) code = errJson.code;
        } catch {
          // Fallback message
        }
        // Only retry transient server/network failures (5xx)
        if (res.status >= 500 && attempt === 0) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        throw new TtsApiError(message, code);
      }

      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("audio/")) {
        throw new TtsApiError(
          "Máy chủ giọng đọc chưa phản hồi đúng định dạng âm thanh. Vui lòng thử lại.",
          "NEURAL_TTS_ERROR",
        );
      }

      const blob = await res.blob();
      if (blob.size < 100) {
        throw new TtsApiError(
          "Dữ liệu âm thanh trả về bị trống. Vui lòng thử lại.",
          "NEURAL_TTS_ERROR",
        );
      }
      return blob;
    } catch (err) {
      lastError = err;
      if (err instanceof TtsApiError && err.code !== "NEURAL_TTS_ERROR") {
        throw err;
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  }
  throw lastError;
}

/**
 * Fetches or retrieves narration audio from RAM cache -> IndexedDB -> shared in-flight network request.
 * Notice: underlying network fetches are NOT aborted on caller cancellation so completed prefetches
 * always populate cache for instant future playback.
 */
export async function fetchNarrationAudioUrl(
  text: string,
  voice: VoiceGender,
  style: ReadingStyle = "warm",
  options?: {
    isHeading?: boolean;
    signal?: AbortSignal;
  },
): Promise<string> {
  const isHeading = options?.isHeading ?? false;
  const key = makeKey(text, voice, style, isHeading);

  // 1. Fast in-memory URL hit
  const cachedUrl = getCachedNarrationUrlSync(text, voice, style, isHeading);
  if (cachedUrl) {
    return cachedUrl;
  }

  // 2. Persistent IndexedDB hit (instant offline replay)
  const storedBlob = await loadCachedAudioBlob(key);
  if (storedBlob) {
    const objectUrl = URL.createObjectURL(storedBlob);
    storeCachedUrl(key, objectUrl);
    return objectUrl;
  }

  // 3. Deduplicate concurrent in-flight calls (never abort shared work)
  let requestPromise = inFlightRequests.get(key);
  if (!requestPromise) {
    requestPromise = (async () => {
      const blob = await fetchAudioBlobWithRetry(text, voice, style, isHeading);
      void saveCachedAudioBlob(key, blob);
      const objectUrl = URL.createObjectURL(blob);
      storeCachedUrl(key, objectUrl);
      return objectUrl;
    })();

    inFlightRequests.set(key, requestPromise);
    requestPromise.finally(() => {
      inFlightRequests.delete(key);
    });
  }

  if (!options?.signal) {
    return requestPromise;
  }

  // Race against caller abort signal without cancelling the shared background fetch
  if (options.signal.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  return new Promise<string>((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
    options.signal!.addEventListener("abort", onAbort, { once: true });
    requestPromise!.then(
      (url) => {
        options.signal!.removeEventListener("abort", onAbort);
        resolve(url);
      },
      (err) => {
        options.signal!.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

/**
 * Concurrently prefetches upcoming segments (2 workers in parallel) so Vercel serverless functions
 * synthesize N+1 and N+2 simultaneously while keeping up to 6 paragraphs pre-buffered ahead.
 */
export async function prefetchNarrationQueue(
  items: Array<{ index: number; text: string; isHeading?: boolean }>,
  voice: VoiceGender,
  style: ReadingStyle,
  options?: {
    signal?: AbortSignal;
    concurrency?: number;
    onItemReady?: (index: number, url: string) => void;
  },
): Promise<void> {
  if (items.length === 0) return;

  const concurrency = Math.max(1, Math.min(options?.concurrency ?? 2, items.length));
  let cursor = 0;

  const worker = async () => {
    while (cursor < items.length) {
      if (options?.signal?.aborted) return;
      const item = items[cursor++];
      try {
        const existing = getCachedNarrationUrlSync(
          item.text,
          voice,
          style,
          item.isHeading,
        );
        if (existing) {
          options?.onItemReady?.(item.index, existing);
          continue;
        }
        const url = await fetchNarrationAudioUrl(item.text, voice, style, {
          isHeading: item.isHeading,
        });
        if (options?.signal?.aborted) return;
        options?.onItemReady?.(item.index, url);
      } catch {
        // Silent prefetch failure; active playback retries cleanly on demand
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
}

export async function downloadSegmentAudio(
  text: string,
  voice: VoiceGender,
  style: ReadingStyle,
  fileName: string,
  isHeading = false,
): Promise<void> {
  const url = await fetchNarrationAudioUrl(text, voice, style, { isHeading });
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileName}.mp3`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
