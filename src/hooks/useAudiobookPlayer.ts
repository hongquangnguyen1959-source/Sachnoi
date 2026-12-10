import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BookItem,
  ReadingStyle,
  VoiceEngine,
  VoiceGender,
} from "../types";
import {
  fetchNarrationAudioUrl,
  prefetchNarrationAudio,
  TtsApiError,
} from "../services/ttsAudioService";
import { DeviceSpeechSession } from "../services/browserSpeechService";

interface UseAudiobookPlayerOptions {
  book: BookItem | null;
  engine: VoiceEngine;
  voice: VoiceGender;
  style: ReadingStyle;
  playbackRate: number;
  volume: number;
  deviceFemaleVoiceURI?: string;
  deviceMaleVoiceURI?: string;
  onSegmentProgress?: (bookId: string, segmentIndex: number) => void;
}

export interface AudiobookPlayerState {
  currentSegmentIndex: number;
  isPlaying: boolean;
  isLoadingAudio: boolean;
  currentTime: number;
  duration: number;
  error: string | null;
  errorCode: string | null;
  sleepRemainingSec: number | null;
  auditioningVoice: VoiceGender | null;
  playSegment: (index: number) => void;
  togglePlayPause: () => void;
  pause: () => void;
  nextSegment: () => void;
  prevSegment: () => void;
  seekBy: (deltaSeconds: number) => void;
  seekTo: (seconds: number) => void;
  setSleepMinutes: (minutes: number | null) => void;
  clearError: () => void;
  auditionVoice: (
    targetVoice: VoiceGender,
    targetStyle: ReadingStyle,
    sampleText: string,
  ) => Promise<void>;
  stopAudition: () => void;
}

function applyPreservesPitch(audio: HTMLAudioElement) {
  const el = audio as HTMLAudioElement & {
    preservesPitch?: boolean;
    mozPreservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  el.preservesPitch = true;
  el.mozPreservesPitch = true;
  el.webkitPreservesPitch = true;
}

function effectiveNeuralRate(baseRate: number, style: ReadingStyle): number {
  const styleFactor =
    style === "calm" ? 0.94 : style === "warm" ? 0.98 : 1.0;
  return Math.max(0.55, Math.min(2.0, baseRate * styleFactor));
}

export function useAudiobookPlayer({
  book,
  engine,
  voice,
  style,
  playbackRate,
  volume,
  deviceFemaleVoiceURI,
  deviceMaleVoiceURI,
  onSegmentProgress,
}: UseAudiobookPlayerOptions): AudiobookPlayerState {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const auditionAudioRef = useRef<HTMLAudioElement | null>(null);
  const deviceSessionRef = useRef<DeviceSpeechSession | null>(null);
  const auditionDeviceRef = useRef<DeviceSpeechSession | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  const [currentSegmentIndex, setCurrentSegmentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [auditioningVoice, setAuditioningVoice] = useState<VoiceGender | null>(null);

  const bookRef = useRef(book);
  const engineRef = useRef(engine);
  const voiceRef = useRef(voice);
  const styleRef = useRef(style);
  const rateRef = useRef(playbackRate);
  const volumeRef = useRef(volume);
  const femaleUriRef = useRef(deviceFemaleVoiceURI);
  const maleUriRef = useRef(deviceMaleVoiceURI);
  const segmentIndexRef = useRef(currentSegmentIndex);
  const isPlayingRef = useRef(isPlaying);
  const pausedSentenceIdxRef = useRef(0);
  const loadedKeyRef = useRef<string | null>(null);
  const onProgressRef = useRef(onSegmentProgress);

  bookRef.current = book;
  engineRef.current = engine;
  voiceRef.current = voice;
  styleRef.current = style;
  rateRef.current = playbackRate;
  volumeRef.current = volume;
  femaleUriRef.current = deviceFemaleVoiceURI;
  maleUriRef.current = deviceMaleVoiceURI;
  segmentIndexRef.current = currentSegmentIndex;
  isPlayingRef.current = isPlaying;
  onProgressRef.current = onSegmentProgress;

  // Initialize audio & offline speech sessions once
  useEffect(() => {
    const audio = new Audio();
    audio.preload = "auto";
    applyPreservesPitch(audio);
    audioRef.current = audio;

    const deviceSession = new DeviceSpeechSession();
    const auditionDevice = new DeviceSpeechSession();
    deviceSessionRef.current = deviceSession;
    auditionDeviceRef.current = auditionDevice;

    const handleTimeUpdate = () => {
      if (engineRef.current !== "neural") return;
      setCurrentTime(audio.currentTime || 0);
      if (audio.duration && Number.isFinite(audio.duration)) {
        setDuration(audio.duration);
      }
    };

    const handleLoadedMetadata = () => {
      applyPreservesPitch(audio);
      audio.playbackRate = effectiveNeuralRate(rateRef.current, styleRef.current);
      audio.volume = volumeRef.current;
      if (audio.duration && Number.isFinite(audio.duration)) {
        setDuration(audio.duration);
      }
    };

    const handlePause = () => {
      if (engineRef.current === "neural") setIsPlaying(false);
    };

    const handlePlay = () => {
      if (engineRef.current === "neural") setIsPlaying(true);
    };

    audio.addEventListener("timeupdate", handleTimeUpdate);
    audio.addEventListener("loadedmetadata", handleLoadedMetadata);
    audio.addEventListener("pause", handlePause);
    audio.addEventListener("play", handlePlay);

    return () => {
      audio.pause();
      deviceSession.stop();
      auditionDevice.stop();
      audio.removeEventListener("timeupdate", handleTimeUpdate);
      audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
      audio.removeEventListener("pause", handlePause);
      audio.removeEventListener("play", handlePlay);
      abortRef.current?.abort();
      auditionAudioRef.current?.pause();
    };
  }, []);

  const stopAudition = useCallback(() => {
    if (auditionAudioRef.current) {
      auditionAudioRef.current.pause();
      auditionAudioRef.current.currentTime = 0;
    }
    auditionDeviceRef.current?.stop();
    setAuditioningVoice(null);
  }, []);

  const loadAndPlaySegment = useCallback(
    async (
      index: number,
      options?: {
        overrideEngine?: VoiceEngine;
        overrideVoice?: VoiceGender;
        overrideStyle?: ReadingStyle;
        startSentenceIdx?: number;
      },
    ) => {
      const activeBook = bookRef.current;
      const audio = audioRef.current;
      const deviceSession = deviceSessionRef.current;
      if (!activeBook || !audio || !deviceSession) return;
      if (index < 0 || index >= activeBook.segments.length) {
        setIsPlaying(false);
        return;
      }

      stopAudition();
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const seq = ++requestSeqRef.current;
      const chosenEngine = options?.overrideEngine ?? engineRef.current;
      const chosenVoice = options?.overrideVoice ?? voiceRef.current;
      const chosenStyle = options?.overrideStyle ?? styleRef.current;
      const startSentenceIdx = options?.startSentenceIdx ?? 0;
      const segment = activeBook.segments[index];

      setCurrentSegmentIndex(index);
      segmentIndexRef.current = index;
      pausedSentenceIdxRef.current = startSentenceIdx;
      setError(null);
      setErrorCode(null);
      setCurrentTime(0);
      setDuration(0);
      audio.pause();
      deviceSession.stop();

      onProgressRef.current?.(activeBook.id, index);

      // Offline browser speech mode
      if (chosenEngine === "device") {
        const wordsCount = segment.text.split(/\s+/).filter(Boolean).length;
        const estDuration = Math.max(2, (wordsCount / 2.6) / rateRef.current);
        setDuration(estDuration);
        setIsLoadingAudio(false);
        setIsPlaying(true);

        const preferredVoiceURI =
          chosenVoice === "female" ? femaleUriRef.current : maleUriRef.current;

        deviceSession.start({
          text: segment.text,
          gender: chosenVoice,
          style: chosenStyle,
          rate: rateRef.current,
          volume: volumeRef.current,
          startSentenceIndex: startSentenceIdx,
          preferredVoiceURI,
          onStart: () => {
            if (seq !== requestSeqRef.current) return;
            setIsPlaying(true);
          },
          onSentenceChange: (sentenceIdx) => {
            if (seq !== requestSeqRef.current) return;
            pausedSentenceIdxRef.current = sentenceIdx;
          },
          onProgress: (ratio) => {
            if (seq !== requestSeqRef.current) return;
            setCurrentTime(ratio * estDuration);
          },
          onEnd: () => {
            if (seq !== requestSeqRef.current) return;
            pausedSentenceIdxRef.current = 0;
            const currentBook = bookRef.current;
            const nextIndex = segmentIndexRef.current + 1;
            if (currentBook && nextIndex < currentBook.segments.length) {
              void loadAndPlaySegment(nextIndex, { overrideEngine: "device" });
            } else {
              setIsPlaying(false);
            }
          },
          onError: (msg) => {
            if (seq !== requestSeqRef.current) return;
            setIsPlaying(false);
            setError(msg);
            setErrorCode("DEVICE_ERROR");
          },
        });
        return;
      }

      // Free unlimited Neural TTS (vi-VN-NamMinhNeural & vi-VN-HoaiMyNeural)
      setIsLoadingAudio(true);

      try {
        const audioUrl = await fetchNarrationAudioUrl(
          segment.text,
          chosenVoice,
          controller.signal,
        );

        if (seq !== requestSeqRef.current) return;

        loadedKeyRef.current = `${activeBook.id}:${index}:${chosenVoice}`;
        audio.src = audioUrl;
        applyPreservesPitch(audio);
        audio.playbackRate = effectiveNeuralRate(rateRef.current, chosenStyle);
        audio.volume = volumeRef.current;
        await audio.play();

        if (seq === requestSeqRef.current) {
          setIsLoadingAudio(false);
          setIsPlaying(true);

          // Gently prefetch next paragraph after playback is established
          const nextSeg = activeBook.segments[index + 1];
          if (nextSeg) {
            window.setTimeout(() => {
              if (seq === requestSeqRef.current) {
                prefetchNarrationAudio(nextSeg.text, chosenVoice);
              }
            }, 900);
          }
        }
      } catch (err) {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        setIsLoadingAudio(false);
        setIsPlaying(false);
        if (err instanceof TtsApiError) {
          setError(err.message);
          setErrorCode(err.code);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : "Không thể phát đoạn đọc này. Vui lòng thử lại.",
          );
          setErrorCode("NEURAL_TTS_ERROR");
        }
      }
    },
    [stopAudition],
  );

  // Auto-advance on neural MP3 completion
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handleEnded = () => {
      if (engineRef.current !== "neural") return;
      const activeBook = bookRef.current;
      if (!activeBook) {
        setIsPlaying(false);
        return;
      }
      const nextIndex = segmentIndexRef.current + 1;
      if (nextIndex < activeBook.segments.length) {
        void loadAndPlaySegment(nextIndex, { overrideEngine: "neural" });
      } else {
        setIsPlaying(false);
      }
    };

    audio.addEventListener("ended", handleEnded);
    return () => audio.removeEventListener("ended", handleEnded);
  }, [loadAndPlaySegment]);

  // Reset cleanly when switching books
  const prevBookIdRef = useRef<string | null>(null);
  useEffect(() => {
    const newBookId = book?.id ?? null;
    if (prevBookIdRef.current !== newBookId) {
      prevBookIdRef.current = newBookId;
      abortRef.current?.abort();
      requestSeqRef.current++;
      deviceSessionRef.current?.stop();
      pausedSentenceIdxRef.current = 0;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute("src");
        audioRef.current.load();
      }
      loadedKeyRef.current = null;
      setIsPlaying(false);
      setIsLoadingAudio(false);
      setCurrentTime(0);
      setDuration(0);
      setError(null);
      setErrorCode(null);
      const startIndex = book
        ? Math.min(book.lastSegmentIndex || 0, Math.max(0, book.segments.length - 1))
        : 0;
      setCurrentSegmentIndex(startIndex);
      segmentIndexRef.current = startIndex;
    }
  }, [book]);

  // Apply playbackRate & style live
  const prevRateStyleRef = useRef(`${playbackRate}:${style}`);
  useEffect(() => {
    const effRate = effectiveNeuralRate(playbackRate, style);
    if (audioRef.current) {
      applyPreservesPitch(audioRef.current);
      audioRef.current.playbackRate = effRate;
    }
    if (auditionAudioRef.current) {
      applyPreservesPitch(auditionAudioRef.current);
      auditionAudioRef.current.playbackRate = effRate;
    }
    const combo = `${playbackRate}:${style}`;
    if (
      prevRateStyleRef.current !== combo &&
      engineRef.current === "device" &&
      isPlayingRef.current &&
      bookRef.current
    ) {
      void loadAndPlaySegment(segmentIndexRef.current, {
        overrideEngine: "device",
        startSentenceIdx: pausedSentenceIdxRef.current,
      });
    }
    prevRateStyleRef.current = combo;
  }, [playbackRate, style, loadAndPlaySegment]);

  // Apply volume live
  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
    if (auditionAudioRef.current) auditionAudioRef.current.volume = volume;
  }, [volume]);

  // Re-trigger playback smoothly if engine, voice, or device URI changes while active
  const prevConfigRef = useRef(
    `${engine}:${voice}:${deviceFemaleVoiceURI ?? ""}:${deviceMaleVoiceURI ?? ""}`,
  );
  useEffect(() => {
    const nextCombo = `${engine}:${voice}:${deviceFemaleVoiceURI ?? ""}:${deviceMaleVoiceURI ?? ""}`;
    if (prevConfigRef.current !== nextCombo) {
      const prevEngine = prevConfigRef.current.split(":")[0];
      prevConfigRef.current = nextCombo;
      loadedKeyRef.current = null;
      if (engine === "device") {
        setError(null);
        setErrorCode(null);
      }
      if (
        bookRef.current &&
        (isPlayingRef.current ||
          isLoadingAudio ||
          (prevEngine === "neural" && engine === "device" && errorCode !== null))
      ) {
        void loadAndPlaySegment(segmentIndexRef.current, {
          overrideEngine: engine,
          overrideVoice: voice,
          overrideStyle: styleRef.current,
          startSentenceIdx: engine === "device" ? pausedSentenceIdxRef.current : 0,
        });
      }
    }
  }, [
    engine,
    voice,
    deviceFemaleVoiceURI,
    deviceMaleVoiceURI,
    isLoadingAudio,
    errorCode,
    loadAndPlaySegment,
  ]);

  // Sleep timer countdown
  useEffect(() => {
    if (sleepRemainingSec === null) return;
    if (sleepRemainingSec <= 0) {
      audioRef.current?.pause();
      deviceSessionRef.current?.stop();
      setIsPlaying(false);
      setSleepRemainingSec(null);
      return;
    }
    const timer = window.setInterval(() => {
      setSleepRemainingSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          audioRef.current?.pause();
          deviceSessionRef.current?.stop();
          setIsPlaying(false);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sleepRemainingSec !== null]);

  const pause = useCallback(() => {
    abortRef.current?.abort();
    requestSeqRef.current++;
    setIsLoadingAudio(false);
    audioRef.current?.pause();
    if (engineRef.current === "device" && deviceSessionRef.current) {
      pausedSentenceIdxRef.current = deviceSessionRef.current.getCurrentSentenceIndex();
      deviceSessionRef.current.stop();
    } else {
      deviceSessionRef.current?.stop();
    }
    setIsPlaying(false);
  }, []);

  const togglePlayPause = useCallback(() => {
    const activeBook = bookRef.current;
    const audio = audioRef.current;
    if (!activeBook || !audio) return;

    if (isLoadingAudio) {
      pause();
      return;
    }

    if (isPlaying) {
      pause();
      return;
    }

    if (engineRef.current === "device") {
      void loadAndPlaySegment(segmentIndexRef.current, {
        overrideEngine: "device",
        startSentenceIdx: pausedSentenceIdxRef.current,
      });
      return;
    }

    const expectedKey = `${activeBook.id}:${segmentIndexRef.current}:${voiceRef.current}`;
    if (loadedKeyRef.current === expectedKey && audio.src && audio.readyState >= 2) {
      stopAudition();
      applyPreservesPitch(audio);
      audio.playbackRate = effectiveNeuralRate(rateRef.current, styleRef.current);
      audio.volume = volumeRef.current;
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {
          void loadAndPlaySegment(segmentIndexRef.current, { overrideEngine: "neural" });
        });
    } else {
      void loadAndPlaySegment(segmentIndexRef.current, { overrideEngine: "neural" });
    }
  }, [isLoadingAudio, isPlaying, pause, stopAudition, loadAndPlaySegment]);

  const playSegment = useCallback(
    (index: number) => {
      void loadAndPlaySegment(index, { startSentenceIdx: 0 });
    },
    [loadAndPlaySegment],
  );

  const nextSegment = useCallback(() => {
    const activeBook = bookRef.current;
    if (!activeBook) return;
    const next = Math.min(segmentIndexRef.current + 1, activeBook.segments.length - 1);
    if (next !== segmentIndexRef.current || !isPlayingRef.current) {
      void loadAndPlaySegment(next, { startSentenceIdx: 0 });
    }
  }, [loadAndPlaySegment]);

  const prevSegment = useCallback(() => {
    const prev = Math.max(segmentIndexRef.current - 1, 0);
    void loadAndPlaySegment(prev, { startSentenceIdx: 0 });
  }, [loadAndPlaySegment]);

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      if (engineRef.current === "device") {
        const session = deviceSessionRef.current;
        const total = session?.getTotalSentences() ?? 1;
        const cur = pausedSentenceIdxRef.current;
        const step = deltaSeconds < 0 ? -1 : 1;
        const targetSentence = cur + step;

        if (targetSentence < 0) {
          const prev = Math.max(0, segmentIndexRef.current - 1);
          void loadAndPlaySegment(prev, { overrideEngine: "device", startSentenceIdx: 0 });
        } else if (targetSentence >= total) {
          const activeBook = bookRef.current;
          if (activeBook && segmentIndexRef.current + 1 < activeBook.segments.length) {
            void loadAndPlaySegment(segmentIndexRef.current + 1, {
              overrideEngine: "device",
              startSentenceIdx: 0,
            });
          }
        } else {
          void loadAndPlaySegment(segmentIndexRef.current, {
            overrideEngine: "device",
            startSentenceIdx: targetSentence,
          });
        }
        return;
      }

      const audio = audioRef.current;
      if (!audio || !Number.isFinite(audio.duration)) return;
      const target = Math.max(0, Math.min(audio.duration, audio.currentTime + deltaSeconds));
      audio.currentTime = target;
      setCurrentTime(target);
    },
    [loadAndPlaySegment],
  );

  const seekTo = useCallback((seconds: number) => {
    if (engineRef.current !== "neural") return;
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration)) return;
    const target = Math.max(0, Math.min(audio.duration, seconds));
    audio.currentTime = target;
    setCurrentTime(target);
  }, []);

  const setSleepMinutes = useCallback((minutes: number | null) => {
    setSleepRemainingSec(minutes ? minutes * 60 : null);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    setErrorCode(null);
  }, []);

  const auditionVoice = useCallback(
    async (
      targetVoice: VoiceGender,
      targetStyle: ReadingStyle,
      sampleText: string,
    ) => {
      if (isPlayingRef.current) {
        audioRef.current?.pause();
        deviceSessionRef.current?.stop();
        setIsPlaying(false);
      }

      if (auditionAudioRef.current) {
        auditionAudioRef.current.pause();
      }
      auditionDeviceRef.current?.stop();

      setError(null);
      setErrorCode(null);
      setAuditioningVoice(targetVoice);

      if (engineRef.current === "device") {
        const preferredVoiceURI =
          targetVoice === "female" ? femaleUriRef.current : maleUriRef.current;
        auditionDeviceRef.current?.start({
          text: sampleText,
          gender: targetVoice,
          style: targetStyle,
          rate: rateRef.current,
          volume: volumeRef.current,
          preferredVoiceURI,
          onEnd: () => setAuditioningVoice(null),
          onError: (msg) => {
            setAuditioningVoice(null);
            setError(msg);
            setErrorCode("DEVICE_ERROR");
          },
        });
        return;
      }

      try {
        const url = await fetchNarrationAudioUrl(sampleText, targetVoice);
        const previewAudio = new Audio(url);
        applyPreservesPitch(previewAudio);
        previewAudio.playbackRate = effectiveNeuralRate(rateRef.current, targetStyle);
        previewAudio.volume = volumeRef.current;
        auditionAudioRef.current = previewAudio;

        previewAudio.onended = () => setAuditioningVoice(null);
        previewAudio.onerror = () => setAuditioningVoice(null);

        await previewAudio.play();
      } catch (err) {
        setAuditioningVoice(null);
        if (err instanceof TtsApiError) {
          setError(err.message);
          setErrorCode(err.code);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : "Không thể phát giọng mẫu. Vui lòng thử lại.",
          );
          setErrorCode("NEURAL_TTS_ERROR");
        }
      }
    },
    [],
  );

  return {
    currentSegmentIndex,
    isPlaying,
    isLoadingAudio,
    currentTime,
    duration,
    error,
    errorCode,
    sleepRemainingSec,
    auditioningVoice,
    playSegment,
    togglePlayPause,
    pause,
    nextSegment,
    prevSegment,
    seekBy,
    seekTo,
    setSleepMinutes,
    clearError,
    auditionVoice,
    stopAudition,
  };
}
