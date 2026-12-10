import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BookItem,
  ReadingStyle,
  VoiceEngine,
  VoiceGender,
} from "../types";
import {
  fetchNarrationAudioUrl,
  getCachedNarrationUrlSync,
  prefetchNarrationQueue,
  TtsApiError,
} from "../services/ttsAudioService";
import { DeviceSpeechSession } from "../services/browserSpeechService";
import { StudioAudioChain } from "../services/studioAudioChain";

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

const PREFETCH_LOOKAHEAD = 3;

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

function clampRate(baseRate: number): number {
  return Math.max(0.55, Math.min(2.0, baseRate));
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
  // Dual-deck HTMLAudioElements for instant gapless paragraph transitions
  const decksRef = useRef<[HTMLAudioElement, HTMLAudioElement] | null>(null);
  const studioChainRef = useRef<StudioAudioChain | null>(null);
  const activeDeckIdxRef = useRef<0 | 1>(0);
  const loadedKeyRef = useRef<string | null>(null);
  const standbyKeyRef = useRef<string | null>(null);

  const auditionAudioRef = useRef<HTMLAudioElement | null>(null);
  const deviceSessionRef = useRef<DeviceSpeechSession | null>(null);
  const auditionDeviceRef = useRef<DeviceSpeechSession | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const prefetchAbortRef = useRef<AbortController | null>(null);
  const loadingDelayTimerRef = useRef<number | null>(null);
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

  const getActiveAudio = useCallback((): HTMLAudioElement | null => {
    const decks = decksRef.current;
    return decks ? decks[activeDeckIdxRef.current] : null;
  }, []);

  const getStandbyAudio = useCallback((): HTMLAudioElement | null => {
    const decks = decksRef.current;
    return decks ? decks[activeDeckIdxRef.current === 0 ? 1 : 0] : null;
  }, []);

  const clearLoadingTimer = useCallback(() => {
    if (loadingDelayTimerRef.current !== null) {
      window.clearTimeout(loadingDelayTimerRef.current);
      loadingDelayTimerRef.current = null;
    }
  }, []);

  const primeStandbyDeck = useCallback(
    (
      targetBookId: string,
      nextIndex: number,
      targetVoice: VoiceGender,
      targetStyle: ReadingStyle,
      url: string,
    ) => {
      const standby = getStandbyAudio();
      if (!standby) return;
      const expectedKey = `${targetBookId}:${nextIndex}:${targetVoice}:${targetStyle}`;
      if (standbyKeyRef.current === expectedKey && standby.src === url) return;
      standby.pause();
      standby.src = url;
      applyPreservesPitch(standby);
      standby.playbackRate = clampRate(rateRef.current);
      standby.volume = volumeRef.current;
      standby.load();
      standbyKeyRef.current = expectedKey;
    },
    [getStandbyAudio],
  );

  const scheduleRollingPrefetch = useCallback(
    (
      activeBook: BookItem,
      currentIndex: number,
      chosenVoice: VoiceGender,
      chosenStyle: ReadingStyle,
    ) => {
      prefetchAbortRef.current?.abort();
      const controller = new AbortController();
      prefetchAbortRef.current = controller;

      const upcoming: Array<{ index: number; text: string; isHeading?: boolean }> = [];
      for (let offset = 1; offset <= PREFETCH_LOOKAHEAD; offset++) {
        const idx = currentIndex + offset;
        const seg = activeBook.segments[idx];
        if (seg) {
          upcoming.push({ index: idx, text: seg.text, isHeading: seg.isHeading });
        }
      }
      if (upcoming.length === 0) return;

      void prefetchNarrationQueue(upcoming, chosenVoice, chosenStyle, {
        signal: controller.signal,
        onItemReady: (readyIndex, readyUrl) => {
          if (controller.signal.aborted) return;
          if (
            readyIndex === segmentIndexRef.current + 1 &&
            bookRef.current?.id === activeBook.id &&
            voiceRef.current === chosenVoice &&
            styleRef.current === chosenStyle
          ) {
            primeStandbyDeck(
              activeBook.id,
              readyIndex,
              chosenVoice,
              chosenStyle,
              readyUrl,
            );
          }
        },
      });
    },
    [primeStandbyDeck],
  );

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
      const audio = getActiveAudio();
      const standby = getStandbyAudio();
      const deviceSession = deviceSessionRef.current;
      if (!activeBook || !audio || !deviceSession) return;
      if (index < 0 || index >= activeBook.segments.length) {
        setIsPlaying(false);
        return;
      }

      stopAudition();
      clearLoadingTimer();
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
      standby?.pause();
      standbyKeyRef.current = null;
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

      // Attach warm studio EQ chain on user gesture & resume context
      const chain = studioChainRef.current;
      if (chain && decksRef.current) {
        chain.attachAudioElement(decksRef.current[0]);
        chain.attachAudioElement(decksRef.current[1]);
        chain.setVoiceProfile(chosenVoice);
        chain.resumeIfSuspended();
      }

      // Free unlimited expressive Neural TTS
      const instantUrl = getCachedNarrationUrlSync(
        segment.text,
        chosenVoice,
        chosenStyle,
        segment.isHeading,
      );
      if (!instantUrl) {
        loadingDelayTimerRef.current = window.setTimeout(() => {
          if (seq === requestSeqRef.current) {
            setIsLoadingAudio(true);
          }
        }, 140);
      } else {
        setIsLoadingAudio(false);
      }

      try {
        const audioUrl =
          instantUrl ??
          (await fetchNarrationAudioUrl(segment.text, chosenVoice, chosenStyle, {
            isHeading: segment.isHeading,
            signal: controller.signal,
          }));

        if (seq !== requestSeqRef.current) return;
        clearLoadingTimer();

        loadedKeyRef.current = `${activeBook.id}:${index}:${chosenVoice}:${chosenStyle}`;
        audio.src = audioUrl;
        audio.currentTime = 0;
        applyPreservesPitch(audio);
        audio.playbackRate = clampRate(rateRef.current);
        audio.volume = volumeRef.current;
        chain?.resumeIfSuspended();
        await audio.play();

        if (seq === requestSeqRef.current) {
          setIsLoadingAudio(false);
          setIsPlaying(true);
          scheduleRollingPrefetch(activeBook, index, chosenVoice, chosenStyle);
        }
      } catch (err) {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        clearLoadingTimer();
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
    [
      clearLoadingTimer,
      getActiveAudio,
      getStandbyAudio,
      scheduleRollingPrefetch,
      stopAudition,
    ],
  );

  // Initialize dual audio decks, studio EQ chain, & offline speech sessions once
  useEffect(() => {
    const deckA = new Audio();
    const deckB = new Audio();
    deckA.preload = "auto";
    deckB.preload = "auto";
    applyPreservesPitch(deckA);
    applyPreservesPitch(deckB);
    decksRef.current = [deckA, deckB];
    activeDeckIdxRef.current = 0;

    const studioChain = new StudioAudioChain();
    studioChainRef.current = studioChain;

    const deviceSession = new DeviceSpeechSession();
    const auditionDevice = new DeviceSpeechSession();
    deviceSessionRef.current = deviceSession;
    auditionDeviceRef.current = auditionDevice;

    const bindDeckListeners = (deckIdx: 0 | 1, deck: HTMLAudioElement) => {
      const isCurrentActive = () =>
        engineRef.current === "neural" && activeDeckIdxRef.current === deckIdx;

      const handleTimeUpdate = () => {
        if (!isCurrentActive()) return;
        setCurrentTime(deck.currentTime || 0);
        if (deck.duration && Number.isFinite(deck.duration)) {
          setDuration(deck.duration);
        }
      };

      const handleLoadedMetadata = () => {
        applyPreservesPitch(deck);
        deck.playbackRate = clampRate(rateRef.current);
        deck.volume = volumeRef.current;
        if (isCurrentActive() && deck.duration && Number.isFinite(deck.duration)) {
          setDuration(deck.duration);
        }
      };

      const handlePause = () => {
        if (isCurrentActive()) setIsPlaying(false);
      };

      const handlePlay = () => {
        if (isCurrentActive()) setIsPlaying(true);
      };

      const handleEnded = () => {
        if (!isCurrentActive()) return;
        const activeBook = bookRef.current;
        if (!activeBook) {
          setIsPlaying(false);
          return;
        }

        const nextIndex = segmentIndexRef.current + 1;
        if (nextIndex >= activeBook.segments.length) {
          setIsPlaying(false);
          return;
        }

        const chosenVoice = voiceRef.current;
        const chosenStyle = styleRef.current;
        const nextDeckIdx: 0 | 1 = deckIdx === 0 ? 1 : 0;
        const standby = decksRef.current?.[nextDeckIdx];
        const expectedStandbyKey = `${activeBook.id}:${nextIndex}:${chosenVoice}:${chosenStyle}`;

        // GAPLESS FAST PATH: swap immediately to pre-warmed standby deck with 0ms gap
        if (
          standby &&
          standbyKeyRef.current === expectedStandbyKey &&
          standby.src
        ) {
          activeDeckIdxRef.current = nextDeckIdx;
          loadedKeyRef.current = expectedStandbyKey;
          standbyKeyRef.current = null;

          applyPreservesPitch(standby);
          standby.playbackRate = clampRate(rateRef.current);
          standby.volume = volumeRef.current;
          standby.currentTime = 0;

          setCurrentSegmentIndex(nextIndex);
          segmentIndexRef.current = nextIndex;
          setCurrentTime(0);
          setDuration(Number.isFinite(standby.duration) ? standby.duration : 0);
          setIsLoadingAudio(false);
          setIsPlaying(true);
          onProgressRef.current?.(activeBook.id, nextIndex);

          studioChainRef.current?.resumeIfSuspended();
          const playPromise = standby.play();
          if (playPromise) {
            playPromise
              .then(() => {
                scheduleRollingPrefetch(activeBook, nextIndex, chosenVoice, chosenStyle);
              })
              .catch(() => {
                void loadAndPlaySegment(nextIndex, { overrideEngine: "neural" });
              });
          } else {
            scheduleRollingPrefetch(activeBook, nextIndex, chosenVoice, chosenStyle);
          }
          return;
        }

        void loadAndPlaySegment(nextIndex, { overrideEngine: "neural" });
      };

      deck.addEventListener("timeupdate", handleTimeUpdate);
      deck.addEventListener("loadedmetadata", handleLoadedMetadata);
      deck.addEventListener("pause", handlePause);
      deck.addEventListener("play", handlePlay);
      deck.addEventListener("ended", handleEnded);

      return () => {
        deck.removeEventListener("timeupdate", handleTimeUpdate);
        deck.removeEventListener("loadedmetadata", handleLoadedMetadata);
        deck.removeEventListener("pause", handlePause);
        deck.removeEventListener("play", handlePlay);
        deck.removeEventListener("ended", handleEnded);
      };
    };

    const cleanupA = bindDeckListeners(0, deckA);
    const cleanupB = bindDeckListeners(1, deckB);

    return () => {
      clearLoadingTimer();
      deckA.pause();
      deckB.pause();
      cleanupA();
      cleanupB();
      studioChain.dispose();
      deviceSession.stop();
      auditionDevice.stop();
      abortRef.current?.abort();
      prefetchAbortRef.current?.abort();
      auditionAudioRef.current?.pause();
    };
  }, [clearLoadingTimer, loadAndPlaySegment, scheduleRollingPrefetch]);

  // Reset cleanly when switching books and silently pre-warm initial paragraphs
  const prevBookIdRef = useRef<string | null>(null);
  useEffect(() => {
    const newBookId = book?.id ?? null;
    if (prevBookIdRef.current !== newBookId) {
      prevBookIdRef.current = newBookId;
      clearLoadingTimer();
      abortRef.current?.abort();
      prefetchAbortRef.current?.abort();
      requestSeqRef.current++;
      deviceSessionRef.current?.stop();
      pausedSentenceIdxRef.current = 0;
      if (decksRef.current) {
        for (const d of decksRef.current) {
          d.pause();
          d.removeAttribute("src");
          d.load();
        }
      }
      loadedKeyRef.current = null;
      standbyKeyRef.current = null;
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

      if (book && engineRef.current === "neural") {
        const controller = new AbortController();
        prefetchAbortRef.current = controller;
        const warmItems: Array<{ index: number; text: string; isHeading?: boolean }> = [];
        for (let offset = 0; offset < 2; offset++) {
          const seg = book.segments[startIndex + offset];
          if (seg) {
            warmItems.push({
              index: startIndex + offset,
              text: seg.text,
              isHeading: seg.isHeading,
            });
          }
        }
        void prefetchNarrationQueue(warmItems, voiceRef.current, styleRef.current, {
          signal: controller.signal,
        });
      }
    }
  }, [book, clearLoadingTimer]);

  // Apply playbackRate live to both audio decks (style is synthesized natively in Neural prosody)
  const prevRateRef = useRef(playbackRate);
  useEffect(() => {
    const effRate = clampRate(playbackRate);
    if (decksRef.current) {
      for (const d of decksRef.current) {
        applyPreservesPitch(d);
        d.playbackRate = effRate;
      }
    }
    if (auditionAudioRef.current) {
      applyPreservesPitch(auditionAudioRef.current);
      auditionAudioRef.current.playbackRate = effRate;
    }
    if (
      prevRateRef.current !== playbackRate &&
      engineRef.current === "device" &&
      isPlayingRef.current &&
      bookRef.current
    ) {
      void loadAndPlaySegment(segmentIndexRef.current, {
        overrideEngine: "device",
        startSentenceIdx: pausedSentenceIdxRef.current,
      });
    }
    prevRateRef.current = playbackRate;
  }, [playbackRate, loadAndPlaySegment]);

  // Apply volume live to both audio decks
  useEffect(() => {
    if (decksRef.current) {
      for (const d of decksRef.current) {
        d.volume = volume;
      }
    }
    if (auditionAudioRef.current) auditionAudioRef.current.volume = volume;
  }, [volume]);

  // Re-trigger playback smoothly if engine, voice, style, or device URI changes while active
  const prevConfigRef = useRef(
    `${engine}:${voice}:${style}:${deviceFemaleVoiceURI ?? ""}:${deviceMaleVoiceURI ?? ""}`,
  );
  useEffect(() => {
    studioChainRef.current?.setVoiceProfile(voice);
    const nextCombo = `${engine}:${voice}:${style}:${deviceFemaleVoiceURI ?? ""}:${deviceMaleVoiceURI ?? ""}`;
    if (prevConfigRef.current !== nextCombo) {
      const prevEngine = prevConfigRef.current.split(":")[0];
      prevConfigRef.current = nextCombo;
      loadedKeyRef.current = null;
      standbyKeyRef.current = null;
      prefetchAbortRef.current?.abort();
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
          overrideStyle: style,
          startSentenceIdx: engine === "device" ? pausedSentenceIdxRef.current : 0,
        });
      }
    }
  }, [
    engine,
    voice,
    style,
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
      getActiveAudio()?.pause();
      deviceSessionRef.current?.stop();
      setIsPlaying(false);
      setSleepRemainingSec(null);
      return;
    }
    const timer = window.setInterval(() => {
      setSleepRemainingSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          getActiveAudio()?.pause();
          deviceSessionRef.current?.stop();
          setIsPlaying(false);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sleepRemainingSec !== null, getActiveAudio]);

  const pause = useCallback(() => {
    clearLoadingTimer();
    abortRef.current?.abort();
    requestSeqRef.current++;
    setIsLoadingAudio(false);
    getActiveAudio()?.pause();
    if (engineRef.current === "device" && deviceSessionRef.current) {
      pausedSentenceIdxRef.current = deviceSessionRef.current.getCurrentSentenceIndex();
      deviceSessionRef.current.stop();
    } else {
      deviceSessionRef.current?.stop();
    }
    setIsPlaying(false);
  }, [clearLoadingTimer, getActiveAudio]);

  const togglePlayPause = useCallback(() => {
    const activeBook = bookRef.current;
    const audio = getActiveAudio();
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

    const expectedKey = `${activeBook.id}:${segmentIndexRef.current}:${voiceRef.current}:${styleRef.current}`;
    if (loadedKeyRef.current === expectedKey && audio.src && audio.readyState >= 2) {
      stopAudition();
      studioChainRef.current?.resumeIfSuspended();
      applyPreservesPitch(audio);
      audio.playbackRate = clampRate(rateRef.current);
      audio.volume = volumeRef.current;
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          scheduleRollingPrefetch(
            activeBook,
            segmentIndexRef.current,
            voiceRef.current,
            styleRef.current,
          );
        })
        .catch(() => {
          void loadAndPlaySegment(segmentIndexRef.current, { overrideEngine: "neural" });
        });
    } else {
      void loadAndPlaySegment(segmentIndexRef.current, { overrideEngine: "neural" });
    }
  }, [
    getActiveAudio,
    isLoadingAudio,
    isPlaying,
    loadAndPlaySegment,
    pause,
    scheduleRollingPrefetch,
    stopAudition,
  ]);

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

      const audio = getActiveAudio();
      if (!audio || !Number.isFinite(audio.duration)) return;
      const target = Math.max(0, Math.min(audio.duration, audio.currentTime + deltaSeconds));
      audio.currentTime = target;
      setCurrentTime(target);
    },
    [getActiveAudio, loadAndPlaySegment],
  );

  const seekTo = useCallback(
    (seconds: number) => {
      if (engineRef.current !== "neural") return;
      const audio = getActiveAudio();
      if (!audio || !Number.isFinite(audio.duration)) return;
      const target = Math.max(0, Math.min(audio.duration, seconds));
      audio.currentTime = target;
      setCurrentTime(target);
    },
    [getActiveAudio],
  );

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
        getActiveAudio()?.pause();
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
        const url = await fetchNarrationAudioUrl(sampleText, targetVoice, targetStyle);
        const previewAudio = new Audio(url);
        applyPreservesPitch(previewAudio);
        previewAudio.playbackRate = clampRate(rateRef.current);
        previewAudio.volume = volumeRef.current;
        auditionAudioRef.current = previewAudio;

        const chain = studioChainRef.current;
        if (chain) {
          chain.attachAudioElement(previewAudio);
          chain.setVoiceProfile(targetVoice);
          chain.resumeIfSuspended();
        }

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
    [getActiveAudio],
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
