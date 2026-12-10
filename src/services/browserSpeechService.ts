import type { ReadingStyle, VoiceGender } from "../types";
import {
  detectSentenceEmotion,
  normalizeTextForSpeech,
  shapeTextForExpressiveNarration,
  splitSentenceIntoBilingualRuns,
  type BilingualRun,
} from "../utils/speechText";

export interface DeviceVoiceOption {
  voiceURI: string;
  name: string;
  displayName: string;
  lang: string;
  localService: boolean;
  detectedGender: "male" | "female" | "neutral";
}

export interface SentenceSpeechOptions {
  text: string;
  gender: VoiceGender;
  style: ReadingStyle;
  rate: number;
  volume: number;
  startSentenceIndex?: number;
  preferredVoiceURI?: string;
  onStart?: () => void;
  onSentenceChange?: (sentenceIdx: number, totalSentences: number) => void;
  onProgress?: (ratio: number) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

// Strict word-boundary & ID patterns so words like "Vietnamese" never falsely match "nam"
const EXPLICIT_MALE_PATTERNS: RegExp[] = [
  /\bnam\s*minh\b/i,
  /namminh/i,
  /vi[-_]vn[-_]x[-_](vid|vif)\b/i,
  /(?:standard|wavenet|neural2)[-_ ]?[bd]\b/i,
  /\b(male|man|giọng nam|nam giới|quang|hùng|tùng|hoàng)\b/i,
];

const EXPLICIT_FEMALE_PATTERNS: RegExp[] = [
  /\bhoai\s*my\b/i,
  /\bhoài\s*my\b/i,
  /hoaimy/i,
  /vi[-_]vn[-_]x[-_](gft|vic|vie)\b/i,
  /(?:standard|wavenet|neural2)[-_ ]?[ac]\b/i,
  /\b(female|woman|giọng nữ|linh|chi|mai|lan|hương|ngọc)\b/i,
];

function detectVoiceGender(voice: SpeechSynthesisVoice): "male" | "female" | "neutral" {
  const combined = `${voice.name} ${voice.voiceURI}`;
  if (EXPLICIT_MALE_PATTERNS.some((re) => re.test(combined))) return "male";
  if (EXPLICIT_FEMALE_PATTERNS.some((re) => re.test(combined))) return "female";
  return "neutral";
}

function formatFriendlyVoiceName(voice: SpeechSynthesisVoice): string {
  const id = `${voice.name} ${voice.voiceURI}`.toLowerCase();
  const isNetwork = id.includes("network") || id.includes("online") || id.includes("neural") || id.includes("natural");
  const qualitySuffix = isNetwork ? " · Chất lượng cao" : "";

  if (/vi[-_]vn[-_]x[-_]vid\b/i.test(id)) return `Giọng Nam Trầm Ấm (Google B)${qualitySuffix}`;
  if (/vi[-_]vn[-_]x[-_]vif\b/i.test(id)) return `Giọng Nam Rõ Chữ (Google D)${qualitySuffix}`;
  if (/vi[-_]vn[-_]x[-_]gft\b/i.test(id)) return `Giọng Nữ Tự Nhiên (Google A)${qualitySuffix}`;
  if (/vi[-_]vn[-_]x[-_]vic\b/i.test(id)) return `Giọng Nữ Nhẹ Nhàng (Google C)${qualitySuffix}`;
  if (/vi[-_]vn[-_]x[-_]vie\b/i.test(id)) return `Giọng Nữ Truyền Cảm (Google E)${qualitySuffix}`;
  if (/nam\s*minh|namminh/i.test(id)) return `Nam Minh (Giọng Nam)${qualitySuffix}`;
  if (/hoai\s*my|hoài\s*my|hoaimy/i.test(id)) return `Hoài My (Giọng Nữ)${qualitySuffix}`;

  const gender = detectVoiceGender(voice);
  const tag = gender === "male" ? " (Nam)" : gender === "female" ? " (Nữ)" : "";
  return `${voice.name}${tag}`;
}

export function isBrowserSpeechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function voiceQualityScore(v: SpeechSynthesisVoice): number {
  const combined = `${v.name} ${v.voiceURI}`.toLowerCase();
  let score = 0;
  if (v.lang.toLowerCase().startsWith("vi")) score += 200;
  if (combined.includes("natural") || combined.includes("neural") || combined.includes("online")) {
    score += 55;
  }
  if (combined.includes("network") || combined.includes("enhanced") || combined.includes("premium")) {
    score += 40;
  }
  if (combined.includes("microsoft") || combined.includes("google") || combined.includes("apple")) {
    score += 15;
  }
  return score;
}

export function getVietnameseDeviceVoices(): DeviceVoiceOption[] {
  if (!isBrowserSpeechSupported()) return [];
  const all = window.speechSynthesis.getVoices();
  const vi = all
    .filter((v) => v.lang.toLowerCase().startsWith("vi"))
    .sort((a, b) => voiceQualityScore(b) - voiceQualityScore(a));

  return vi.map((v) => ({
    voiceURI: v.voiceURI,
    name: v.name,
    displayName: formatFriendlyVoiceName(v),
    lang: v.lang,
    localService: v.localService,
    detectedGender: detectVoiceGender(v),
  }));
}

export function subscribeDeviceVoices(
  onVoicesReady: (voices: DeviceVoiceOption[]) => void,
): () => void {
  if (!isBrowserSpeechSupported()) return () => {};
  const emit = () => onVoicesReady(getVietnameseDeviceVoices());
  emit();
  window.speechSynthesis.addEventListener("voiceschanged", emit);
  const timer = window.setTimeout(emit, 450);
  return () => {
    window.speechSynthesis.removeEventListener("voiceschanged", emit);
    window.clearTimeout(timer);
  };
}

function scoreGenderMatch(v: SpeechSynthesisVoice, gender: VoiceGender): number {
  let score = voiceQualityScore(v);
  const detected = detectVoiceGender(v);

  if (detected === gender) {
    score += 140;
  } else if (detected !== "neutral") {
    score -= 120;
  }

  // Prefer warm baritone Google vid / Microsoft NamMinh for male clarity
  const combined = `${v.name} ${v.voiceURI}`.toLowerCase();
  if (gender === "male" && (/nam\s*minh|namminh/.test(combined) || /vi[-_]vn[-_]x[-_]vid\b/.test(combined))) {
    score += 35;
  }
  if (gender === "female" && (/hoai\s*my|hoaimy/.test(combined) || /vi[-_]vn[-_]x[-_]gft\b/.test(combined))) {
    score += 35;
  }

  return score;
}

function resolveBestVoice(
  gender: VoiceGender,
  preferredVoiceURI?: string,
): { voice: SpeechSynthesisVoice | null; isNativeGenderMatch: boolean } {
  if (!isBrowserSpeechSupported()) {
    return { voice: null, isNativeGenderMatch: false };
  }

  const all = window.speechSynthesis.getVoices();
  if (!all.length) return { voice: null, isNativeGenderMatch: false };

  if (preferredVoiceURI) {
    const manual = all.find((v) => v.voiceURI === preferredVoiceURI);
    if (manual) {
      return {
        voice: manual,
        isNativeGenderMatch: detectVoiceGender(manual) === gender,
      };
    }
  }

  const viVoices = all.filter((v) => v.lang.toLowerCase().startsWith("vi"));
  const pool = viVoices.length > 0 ? viVoices : all;

  const ranked = [...pool].sort(
    (a, b) => scoreGenderMatch(b, gender) - scoreGenderMatch(a, gender),
  );
  const chosen = ranked[0] ?? null;

  if (!chosen) return { voice: null, isNativeGenderMatch: false };

  const detected = detectVoiceGender(chosen);
  return {
    voice: chosen,
    isNativeGenderMatch: detected === gender,
  };
}

const EN_MALE_PATTERNS: RegExp[] = [
  /\b(andrew|brian|guy|christopher|eric|roger|steffan|davis|tony|jason|daniel|alex|aaron|arthur|david|mark|george|ryan|male|man)\b/i,
  /en[-_]us[-_]x[-_](iom|iob|tpd|sfg|iol)\b/i,
];

const EN_FEMALE_PATTERNS: RegExp[] = [
  /\b(ava|emma|jenny|aria|michelle|ana|samantha|victoria|karen|moira|tessa|zira|hazel|susan|female|woman)\b/i,
  /en[-_]us[-_]x[-_](tpc|tpf|iog)\b/i,
];

function resolveBestEnglishVoice(gender: VoiceGender): {
  voice: SpeechSynthesisVoice | null;
  isNativeGenderMatch: boolean;
} {
  if (!isBrowserSpeechSupported()) {
    return { voice: null, isNativeGenderMatch: false };
  }
  const all = window.speechSynthesis.getVoices();
  const enVoices = all.filter((v) => v.lang.toLowerCase().startsWith("en"));
  if (enVoices.length === 0) {
    return { voice: null, isNativeGenderMatch: false };
  }

  const scoreEn = (v: SpeechSynthesisVoice): number => {
    const id = `${v.name} ${v.voiceURI}`.toLowerCase();
    let score = 0;
    if (v.lang.toLowerCase().startsWith("en-us")) score += 60;
    if (id.includes("natural") || id.includes("neural") || id.includes("online")) score += 50;
    if (id.includes("network") || id.includes("enhanced") || id.includes("premium")) score += 35;
    const isMale = EN_MALE_PATTERNS.some((re) => re.test(id));
    const isFemale = EN_FEMALE_PATTERNS.some((re) => re.test(id));
    if (gender === "male") {
      if (isMale) score += 120;
      else if (isFemale) score -= 100;
    } else {
      if (isFemale) score += 120;
      else if (isMale) score -= 100;
    }
    return score;
  };

  const ranked = [...enVoices].sort((a, b) => scoreEn(b) - scoreEn(a));
  const chosen = ranked[0] ?? null;
  if (!chosen) return { voice: null, isNativeGenderMatch: false };

  const id = `${chosen.name} ${chosen.voiceURI}`;
  const isNativeGenderMatch =
    gender === "male"
      ? EN_MALE_PATTERNS.some((re) => re.test(id))
      : EN_FEMALE_PATTERNS.some((re) => re.test(id));

  return { voice: chosen, isNativeGenderMatch };
}

/**
 * Cleans stray PDF punctuation, URLs, spaced headings, and ALL-CAPS words
 * so speech synthesis pronounces every Vietnamese & English word cleanly.
 */
function normalizeTextForClearSpeech(text: string): string {
  return shapeTextForExpressiveNarration(normalizeTextForSpeech(text))
    .replace(/([a-zA-ZÀ-ỹ])\s*:\s*/g, "$1, ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Splits text into short natural sentences (<= 165 chars) so Desktop Chrome
 * never hits its 15-second cutoff and articulation stays clear and unhurried.
 */
export function splitIntoNaturalSentences(text: string): string[] {
  const cleaned = normalizeTextForClearSpeech(text);
  if (!cleaned) return [];

  const rawSentences =
    cleaned.match(/[^.!?…;\n]+[.!?…;]*(?:\s+|$)/g) || [cleaned];

  const result: string[] = [];
  for (const raw of rawSentences) {
    const s = raw.trim();
    if (!s) continue;
    if (s.length <= 165) {
      result.push(s);
    } else {
      const parts = s.split(/(?<=,)\s+/);
      let buf = "";
      for (const part of parts) {
        if (buf.length + part.length + 1 <= 160) {
          buf = buf ? `${buf} ${part}` : part;
        } else {
          if (buf) result.push(buf);
          buf = part;
        }
      }
      if (buf) result.push(buf);
    }
  }
  return result.length > 0 ? result : [cleaned];
}

function pauseDurationForStyle(style: ReadingStyle, gender: VoiceGender): number {
  const maleBonus = gender === "male" ? 50 : 0;
  if (style === "calm") return 340 + maleBonus;
  if (style === "warm") return 240 + maleBonus;
  return 160 + maleBonus;
}

export class DeviceSpeechSession {
  private sentences: string[] = [];
  private currentIdx = 0;
  private active = false;
  private pauseTimer: number | null = null;
  private runId = 0;

  start(options: SentenceSpeechOptions): void {
    this.stop();
    if (!isBrowserSpeechSupported()) {
      options.onError?.("Trình duyệt hiện tại không hỗ trợ đọc giọng thiết bị.");
      return;
    }

    const sentences = splitIntoNaturalSentences(options.text);
    if (sentences.length === 0) {
      options.onEnd?.();
      return;
    }

    this.sentences = sentences;
    this.currentIdx = Math.max(
      0,
      Math.min(options.startSentenceIndex ?? 0, sentences.length - 1),
    );
    this.active = true;
    const myRunId = ++this.runId;

    const speakNext = (idx: number) => {
      if (!this.active || myRunId !== this.runId) return;
      if (idx >= this.sentences.length) {
        this.active = false;
        options.onProgress?.(1);
        options.onEnd?.();
        return;
      }

      this.currentIdx = idx;
      options.onSentenceChange?.(idx, this.sentences.length);

      const sentence = this.sentences[idx];
      const runs: BilingualRun[] = splitSentenceIntoBilingualRuns(sentence);
      if (runs.length === 0) {
        speakNext(idx + 1);
        return;
      }

      const sentenceBaseRatio = idx / this.sentences.length;
      const sentenceWeight = 1 / this.sentences.length;

      const speakRun = (runIdx: number) => {
        if (!this.active || myRunId !== this.runId) return;
        if (runIdx >= runs.length) {
          options.onProgress?.(sentenceBaseRatio + sentenceWeight);
          const gapMs = pauseDurationForStyle(options.style, options.gender);
          this.pauseTimer = window.setTimeout(() => {
            speakNext(idx + 1);
          }, gapMs);
          return;
        }

        const run = runs[runIdx];
        const utterance = new SpeechSynthesisUtterance(run.text);
        const isEnglishRun = run.lang === "en";
        utterance.lang = isEnglishRun ? "en-US" : "vi-VN";

        const { voice, isNativeGenderMatch } = isEnglishRun
          ? resolveBestEnglishVoice(options.gender)
          : resolveBestVoice(options.gender, options.preferredVoiceURI);

        if (voice) {
          utterance.voice = voice;
        }

        // Per-sentence expressive storytelling cadence & emotional pitch inflection
        const emotion = detectSentenceEmotion(sentence);
        const emotionRateFactor =
          emotion === "heading"
            ? 0.90
            : emotion === "reflective" || emotion === "quote"
              ? 0.94
              : emotion === "exclamation"
                ? 1.03
                : 1.0;
        const emotionPitchDelta =
          emotion === "question"
            ? 0.06
            : emotion === "exclamation"
              ? 0.05
              : emotion === "reflective" || emotion === "heading"
                ? -0.04
                : emotion === "quote"
                  ? options.gender === "male"
                    ? -0.02
                    : 0.04
                  : idx % 3 === 1
                    ? 0.02
                    : idx === this.sentences.length - 1 && this.sentences.length > 1
                      ? -0.03
                      : 0;

        // Slightly steadier cadence for male narration so every tone & consonant is crisp
        const styleRateFactor =
          options.style === "calm" ? 0.91 : options.style === "warm" ? 0.96 : 1.0;
        const genderClarityFactor = options.gender === "male" ? 0.94 : 1.0;

        utterance.rate = Math.max(
          0.55,
          Math.min(
            2.0,
            options.rate * styleRateFactor * genderClarityFactor * emotionRateFactor,
          ),
        );
        utterance.volume = Math.max(0, Math.min(1, options.volume));

        let basePitch: number;
        if (options.gender === "male") {
          if (isNativeGenderMatch) {
            basePitch = options.style === "calm" ? 0.88 : options.style === "warm" ? 0.91 : 0.93;
          } else {
            basePitch = options.style === "calm" ? 0.65 : 0.69;
          }
        } else {
          if (isNativeGenderMatch) {
            basePitch = options.style === "calm" ? 0.96 : options.style === "warm" ? 1.01 : 1.0;
          } else {
            basePitch = options.style === "warm" ? 1.06 : 1.04;
          }
        }
        utterance.pitch = Math.max(0.5, Math.min(1.4, basePitch + emotionPitchDelta));

        const runBaseRatio = sentenceBaseRatio + (runIdx / runs.length) * sentenceWeight;
        const runWeight = sentenceWeight / runs.length;
        const runLen = Math.max(1, run.text.length);

        utterance.onstart = () => {
          if (!this.active || myRunId !== this.runId) return;
          if (idx === (options.startSentenceIndex ?? 0) && runIdx === 0) {
            options.onStart?.();
          }
          options.onProgress?.(runBaseRatio);
        };

        utterance.onboundary = (event) => {
          if (!this.active || myRunId !== this.runId) return;
          if (typeof event.charIndex === "number") {
            const inner = Math.min(1, event.charIndex / runLen);
            options.onProgress?.(runBaseRatio + inner * runWeight);
          }
        };

        utterance.onend = () => {
          if (!this.active || myRunId !== this.runId) return;
          if (runIdx + 1 < runs.length) {
            this.pauseTimer = window.setTimeout(() => {
              speakRun(runIdx + 1);
            }, 25);
          } else {
            speakRun(runIdx + 1);
          }
        };

        utterance.onerror = (event) => {
          if (!this.active || myRunId !== this.runId) return;
          if (event.error === "canceled" || event.error === "interrupted") {
            return;
          }
          this.active = false;
          options.onError?.(
            "Không thể phát giọng đọc trên thiết bị này. Vui lòng kiểm tra cài đặt âm thanh hoặc giọng nói tiếng Việt trên máy.",
          );
        };

        window.speechSynthesis.speak(utterance);
      };

      speakRun(0);
    };

    window.speechSynthesis.cancel();
    this.pauseTimer = window.setTimeout(() => {
      speakNext(this.currentIdx);
    }, 45);
  }

  getCurrentSentenceIndex(): number {
    return this.currentIdx;
  }

  getTotalSentences(): number {
    return this.sentences.length;
  }

  stop(): void {
    this.active = false;
    this.runId++;
    if (this.pauseTimer !== null) {
      window.clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
    if (isBrowserSpeechSupported()) {
      window.speechSynthesis.cancel();
    }
  }
}
