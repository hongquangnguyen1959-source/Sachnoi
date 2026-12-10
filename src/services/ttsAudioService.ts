import type { VoiceGender } from "../types";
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

const MAX_CLIENT_CACHE = 100;
const audioUrlCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string>>();

function makeKey(text: string, voice: VoiceGender): string {
  return `neural-v2::${voice}::${text.trim()}`;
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

export async function fetchNarrationAudioUrl(
  text: string,
  voice: VoiceGender,
  signal?: AbortSignal,
): Promise<string> {
  const key = makeKey(text, voice);

  // 1. Fast in-memory URL hit
  const cachedUrl = audioUrlCache.get(key);
  if (cachedUrl) {
    audioUrlCache.delete(key);
    audioUrlCache.set(key, cachedUrl);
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
      body: JSON.stringify({ text, voice }),
      signal,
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

export function prefetchNarrationAudio(text: string, voice: VoiceGender): void {
  const key = makeKey(text, voice);
  if (audioUrlCache.has(key) || inFlightRequests.has(key)) return;
  fetchNarrationAudioUrl(text, voice).catch(() => {
    // Silent prefetch failure; will retry cleanly on demand
  });
}

export async function downloadSegmentAudio(
  text: string,
  voice: VoiceGender,
  fileName: string,
): Promise<void> {
  const url = await fetchNarrationAudioUrl(text, voice);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileName}.mp3`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
