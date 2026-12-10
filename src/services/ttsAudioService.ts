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

const MAX_CLIENT_CACHE = 160;
const audioUrlCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string>>();

function makeKey(
  text: string,
  voice: VoiceGender,
  style: ReadingStyle,
  isHeading = false,
): string {
  return `neural-v4::${voice}::${style}::${isHeading ? "H" : "P"}::${text.trim()}`;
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

  // 3. Deduplicate concurrent in-flight calls
  const existingPromise = inFlightRequests.get(key);
  if (existingPromise) {
    return existingPromise;
  }

  const requestPromise = (async () => {
    const res = await fetch("/api/tts-neural", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice, style, isHeading }),
      signal: options?.signal,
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
      throw new TtsApiError(message, code);
    }

    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("audio/")) {
      throw new TtsApiError(
        "Máy chủ giọng đọc chưa phản hồi đúng định dạng âm thanh. Vui lòng thử lại hoặc triển khai lại bản cập nhật mới.",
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
    void saveCachedAudioBlob(key, blob);
    const objectUrl = URL.createObjectURL(blob);
    storeCachedUrl(key, objectUrl);
    return objectUrl;
  })();

  inFlightRequests.set(key, requestPromise);

  try {
    return await requestPromise;
  } finally {
    inFlightRequests.delete(key);
  }
}

/**
 * Sequentially prefetches upcoming segments one-by-one so the server queue stays healthy
 * while always keeping 3 segments pre-buffered ahead of playback.
 */
export async function prefetchNarrationQueue(
  items: Array<{ index: number; text: string; isHeading?: boolean }>,
  voice: VoiceGender,
  style: ReadingStyle,
  options?: {
    signal?: AbortSignal;
    onItemReady?: (index: number, url: string) => void;
  },
): Promise<void> {
  for (const item of items) {
    if (options?.signal?.aborted) return;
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
      // Silent prefetch failure; active playback will retry cleanly on demand
    }
  }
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
