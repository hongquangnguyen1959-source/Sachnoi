import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BookItem,
  ReadingStyle,
  VoiceEngine,
  VoiceGender,
} from "../types";
import {
  buildStreamingNarrationUrl,
  fetchNarrationAudioUrl,
  getCachedNarrationUrlSync,
  getLocalCachedNarrationUrl,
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
  prewarmSegments: (indices: number[]) => void;
}

// Keep 6 full paragraphs pre-buffered ahead so even long bilingual passages transition with 0ms gap
const PREFETCH_LOOKAHEAD = 6;

// 1-sample silent WAV used to unlock both HTMLAudioElements on mobile Brave/Chrome/Safari
// inside the initial user tap gesture
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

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
  const decksUnlockedRef = useRef(false);
  const studioChainRef = useRef<StudioAudioChain | null>(null);
  const activeDeckIdxRef = useRef<0 | 1>(0);
  const loadedKeyRef = useRef<string | null>(null);
  const standbyKeyRef = useRef<string | null>(null);

  const auditionAudioRef = useRef<HTMLAudioElement | null>(null);
  const deviceSessionRef = useRef<DeviceSpeechSession | null>(null);
  const auditionDeviceRef = useRef<DeviceSpeechSession | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const prefetchAbortRef = useRef<AbortController | null>(null);
  const prefetchDelayTimerRef = useRef<number | null>(null);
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

  const clearPrefetchDelayTimer = useCallback(() => {
    if (prefetchDelayTimerRef.current !== null) {
      window.clearTimeout(prefetchDelayTimerRef.current);
      prefetchDelayTimerRef.current = null;
    }
  }, []);

  /**
   * Unlocks the standby deck silently inside a real user tap so mobile browsers (Brave/Chrome/Safari)
   * permit instant gapless deck-swapping inside `onended` without throwing NotAllowedError.
   */
  const unlockStandbyDeckOnGesture = useCallback(() => {
    if (decksUnlockedRef.current) return;
    const standby = getStandbyAudio();
    if (!standby || standbyKeyRef.current !== null) return;
    decksUnlockedRef.current = true;
    const prevMuted = standby.muted;
    standby.muted = true;
    standby.src = SILENT_WAV_DATA_URI;
    const p = standby.play();
    if (p) {
      p.then(() => {
        if (standby.src === SILENT_WAV_DATA_URI) {
          standby.pause();
          standby.muted = prevMuted;
          standby.removeAttribute("src");
          standbyKeyRef.current = null;
        } else {
          standby.muted = false;
        }
      }).catch(() => {
        if (standby.src === SILENT_WAV_DATA_URI) {
          standby.muted = prevMuted;
        }
        decksUnlockedRef.current = false;
      });
    } else {
      standby.pause();
      standby.muted = prevMuted;
    }
  }, [getStandbyAudio]);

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
      standby.muted = false;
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
      clearPrefetchDelayTimer();
      // Abort previous loop controller cleanly; underlying network fetches continue populating cache!
      prefetchAbortRef.current?.abort();
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return;
      }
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

      // Immediately prime standby deck if next paragraph is already cached in RAM
      const nextItem = upcoming[0];
      const instantNextUrl = getCachedNarrationUrlSync(
        nextItem.text,
        chosenVoice,
        chosenStyle,
        nextItem.isHeading,
      );
      if (instantNextUrl) {
        primeStandbyDeck(
          activeBook.id,
          nextItem.index,
          chosenVoice,
          chosenStyle,
          instantNextUrl,
        );
      }

      void prefetchNarrationQueue(upcoming, chosenVoice, chosenStyle, {
        signal: controller.signal,
        concurrency: 3,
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
      }).then(() => {
        // After forward buffer is warm, silently pre-warm the current paragraph in the OPPOSITE
        // gender so tapping Male <-> Female switches instantaneously (0ms)!
        if (controller.signal.aborted) return;
        const curSeg = activeBook.segments[segmentIndexRef.current];
        if (!curSeg) return;
        const oppositeVoice: VoiceGender = chosenVoice === "male" ? "female" : "male";
        if (
          !getCachedNarrationUrlSync(
            curSeg.text,
            oppositeVoice,
            chosenStyle,
            curSeg.isHeading,
          )
        ) {
          void fetchNarrationAudioUrl(curSeg.text, oppositeVoice, chosenStyle, {
            isHeading: curSeg.isHeading,
          }).catch(() => {
            // Silent opposite-voice warm failure
          });
        }
      });
    },
    [clearPrefetchDelayTimer, primeStandbyDeck],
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
        fromUserGesture?: boolean;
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
      clearPrefetchDelayTimer();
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

      const playWithDeviceFallback = (fallbackFromNeural = false) => {
        clearLoadingTimer();
        const wordsCount = segment.text.split(/\s+/).filter(Boolean).length;
        const estDuration = Math.max(2, wordsCount / 2.6 / rateRef.current);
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
          startSentenceIndex: fallbackFromNeural ? 0 : startSentenceIdx,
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
              // If user's preference is neural, re-evaluate on next segment (uses IndexedDB cache or online neural if Wi-Fi returned)
              void loadAndPlaySegment(
                nextIndex,
                fallbackFromNeural ? undefined : { overrideEngine: "device" },
              );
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
      };

      // Offline browser speech mode
      if (chosenEngine === "device") {
        playWithDeviceFallback(false);
        return;
      }

      if (options?.fromUserGesture) {
        unlockStandbyDeckOnGesture();
      }

      // Attach warm studio EQ chain on user gesture & resume context
      const chain = studioChainRef.current;
      if (chain && decksRef.current) {
        chain.attachAudioElement(decksRef.current[0]);
        chain.attachAudioElement(decksRef.current[1]);
        chain.setVoiceProfile(chosenVoice);
        chain.resumeIfSuspended();
      }

      // Free unlimited single-voice expressive Neural TTS
      const instantUrl = getCachedNarrationUrlSync(
        segment.text,
        chosenVoice,
        chosenStyle,
        segment.isHeading,
      );

      const isCurrentlyOffline =
        typeof navigator !== "undefined" && !navigator.onLine;

      if (!instantUrl) {
        if (!isCurrentlyOffline) {
          // Wait 320ms before displaying loading spinner so fast local/stream hits stay seamless
          loadingDelayTimerRef.current = window.setTimeout(() => {
            if (seq === requestSeqRef.current) {
              setIsLoadingAudio(true);
            }
          }, 320);

          // Kick off lookahead prefetching right away so N+1..N+6 buffer in parallel
          prefetchDelayTimerRef.current = window.setTimeout(() => {
            if (seq === requestSeqRef.current && bookRef.current?.id === activeBook.id) {
              scheduleRollingPrefetch(activeBook, index, chosenVoice, chosenStyle);
            }
          }, 180);
        }
      } else {
        setIsLoadingAudio(false);
        scheduleRollingPrefetch(activeBook, index, chosenVoice, chosenStyle);
      }

      try {
        // 1. RAM cache (0ms) or IndexedDB (~3ms offline)
        const localUrl =
          instantUrl ??
          (await getLocalCachedNarrationUrl(
            segment.text,
            chosenVoice,
            chosenStyle,
            segment.isHeading,
          ));

        if (seq !== requestSeqRef.current) return;

        // If offline and segment isn't cached in IndexedDB, check Service Worker stream cache or fall back seamlessly to offline Device Speech
        if (!localUrl && typeof navigator !== "undefined" && !navigator.onLine) {
          const cachedStreamUrl = buildStreamingNarrationUrl(
            segment.text,
            chosenVoice,
            chosenStyle,
            segment.isHeading,
          );
          let hasSwCache = false;
          if (cachedStreamUrl && typeof caches !== "undefined") {
            try {
              const swMatch = await caches.match(cachedStreamUrl);
              hasSwCache = Boolean(swMatch);
            } catch {
              hasSwCache = false;
            }
          }
          if (!hasSwCache) {
            playWithDeviceFallback(true);
            return;
          }
        }

        // 2. If not cached locally, stream progressively via GET /api/tts-neural so audio starts
        // on the VERY FIRST MP3 chunk (~0.4-0.8s) instead of waiting for full paragraph download!
        const streamUrl = !localUrl
          ? buildStreamingNarrationUrl(
              segment.text,
              chosenVoice,
              chosenStyle,
              segment.isHeading,
            )
          : null;

        let audioUrl = localUrl ?? streamUrl;
        let usedProgressiveStream = Boolean(!localUrl && streamUrl);

        if (!audioUrl) {
          audioUrl = await fetchNarrationAudioUrl(segment.text, chosenVoice, chosenStyle, {
            isHeading: segment.isHeading,
            signal: controller.signal,
          });
        }

        if (seq !== requestSeqRef.current) return;

        loadedKeyRef.current = `${activeBook.id}:${index}:${chosenVoice}:${chosenStyle}`;
        audio.muted = false;
        audio.src = audioUrl;
        audio.currentTime = 0;
        applyPreservesPitch(audio);
        audio.playbackRate = clampRate(rateRef.current);
        audio.volume = volumeRef.current;
        chain?.resumeIfSuspended();

        try {
          await audio.play();
        } catch (streamPlayErr) {
          // If progressive GET stream failed (e.g. transient 502 or offline), retry via POST or fall back offline
          if (!usedProgressiveStream || controller.signal.aborted || seq !== requestSeqRef.current) {
            throw streamPlayErr;
          }
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            playWithDeviceFallback(true);
            return;
          }
          const fallbackUrl = await fetchNarrationAudioUrl(
            segment.text,
            chosenVoice,
            chosenStyle,
            {
              isHeading: segment.isHeading,
              signal: controller.signal,
            },
          );
          if (seq !== requestSeqRef.current) return;
          audio.muted = false;
          audio.src = fallbackUrl;
          audio.currentTime = 0;
          applyPreservesPitch(audio);
          audio.playbackRate = clampRate(rateRef.current);
          audio.volume = volumeRef.current;
          chain?.resumeIfSuspended();
          await audio.play();
        }

        if (seq === requestSeqRef.current) {
          clearLoadingTimer();
          setIsLoadingAudio(false);
          setIsPlaying(true);
          scheduleRollingPrefetch(activeBook, index, chosenVoice, chosenStyle);
        }
      } catch (err) {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        // If offline or network unreachable, seamlessly read via on-device Vietnamese voice instead of failing
        if (
          typeof navigator !== "undefined" &&
          !navigator.onLine
        ) {
          playWithDeviceFallback(true);
          return;
        }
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
      clearPrefetchDelayTimer,
      getActiveAudio,
      getStandbyAudio,
      scheduleRollingPrefetch,
      stopAudition,
      unlockStandbyDeckOnGesture,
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
        // Ignore natural pause fired right as a track ends so UI stays continuously playing during seamless transitions
        if (isCurrentActive() && !deck.ended) {
          setIsPlaying(false);
        }
      };

      const handlePlay = () => {
        if (isCurrentActive()) setIsPlaying(true);
      };

      const handlePlaying = () => {
        if (isCurrentActive()) {
          clearLoadingTimer();
          setIsLoadingAudio(false);
          setIsPlaying(true);
        }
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

        const nextSegment = activeBook.segments[nextIndex];
        const chosenVoice = voiceRef.current;
        const chosenStyle = styleRef.current;
        const nextDeckIdx: 0 | 1 = deckIdx === 0 ? 1 : 0;
        const standby = decksRef.current?.[nextDeckIdx];
        const expectedNextKey = `${activeBook.id}:${nextIndex}:${chosenVoice}:${chosenStyle}`;

        const playCachedOnSameUnlockedDeck = (cachedUrl: string) => {
          loadedKeyRef.current = expectedNextKey;
          standbyKeyRef.current = null;
          deck.muted = false;
          deck.src = cachedUrl;
          applyPreservesPitch(deck);
          deck.playbackRate = clampRate(rateRef.current);
          deck.volume = volumeRef.current;
          deck.currentTime = 0;

          setCurrentSegmentIndex(nextIndex);
          segmentIndexRef.current = nextIndex;
          setCurrentTime(0);
          setDuration(0);
          setIsLoadingAudio(false);
          setIsPlaying(true);
          onProgressRef.current?.(activeBook.id, nextIndex);

          studioChainRef.current?.resumeIfSuspended();
          const p = deck.play();
          if (p) {
            p.then(() => {
              scheduleRollingPrefetch(activeBook, nextIndex, chosenVoice, chosenStyle);
            }).catch(() => {
              void loadAndPlaySegment(nextIndex, { overrideEngine: "neural" });
            });
          } else {
            scheduleRollingPrefetch(activeBook, nextIndex, chosenVoice, chosenStyle);
          }
        };

        // LAYER 1 (0ms GAPLESS): swap immediately to pre-warmed standby deck
        if (
          standby &&
          standbyKeyRef.current === expectedNextKey &&
          standby.src
        ) {
          const standbyUrl = standby.src;
          activeDeckIdxRef.current = nextDeckIdx;
          loadedKeyRef.current = expectedNextKey;
          standbyKeyRef.current = null;

          standby.muted = false;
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
                // Mobile autoplay fallback: switch back to the already-unlocked deck with same blob URL!
                activeDeckIdxRef.current = deckIdx;
                playCachedOnSameUnlockedDeck(standbyUrl);
              });
          } else {
            scheduleRollingPrefetch(activeBook, nextIndex, chosenVoice, chosenStyle);
          }
          return;
        }

        // LAYER 2 (~10ms INSTANT): play already-cached blob URL directly on the unlocked active deck
        const cachedNextUrl = getCachedNarrationUrlSync(
          nextSegment.text,
          chosenVoice,
          chosenStyle,
          nextSegment.isHeading,
        );
        if (cachedNextUrl) {
          playCachedOnSameUnlockedDeck(cachedNextUrl);
          return;
        }

        // LAYER 3: await in-flight prefetch or IndexedDB hit
        void loadAndPlaySegment(nextIndex, { overrideEngine: "neural" });
      };

      deck.addEventListener("timeupdate", handleTimeUpdate);
      deck.addEventListener("loadedmetadata", handleLoadedMetadata);
      deck.addEventListener("pause", handlePause);
      deck.addEventListener("play", handlePlay);
      deck.addEventListener("playing", handlePlaying);
      deck.addEventListener("ended", handleEnded);

      return () => {
        deck.removeEventListener("timeupdate", handleTimeUpdate);
        deck.removeEventListener("loadedmetadata", handleLoadedMetadata);
        deck.removeEventListener("pause", handlePause);
        deck.removeEventListener("play", handlePlay);
        deck.removeEventListener("playing", handlePlaying);
        deck.removeEventListener("ended", handleEnded);
      };
    };

    const cleanupA = bindDeckListeners(0, deckA);
    const cleanupB = bindDeckListeners(1, deckB);

    return () => {
      clearLoadingTimer();
      clearPrefetchDelayTimer();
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
  }, [clearLoadingTimer, clearPrefetchDelayTimer, loadAndPlaySegment, scheduleRollingPrefetch]);

  // Reset cleanly when switching books and silently pre-warm opening 4 paragraphs
  const prevBookIdRef = useRef<string | null>(null);
  useEffect(() => {
    const newBookId = book?.id ?? null;
    if (prevBookIdRef.current !== newBookId) {
      prevBookIdRef.current = newBookId;
      clearLoadingTimer();
      clearPrefetchDelayTimer();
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

      if (
        book &&
        engineRef.current === "neural" &&
        (typeof navigator === "undefined" || navigator.onLine)
      ) {
        const controller = new AbortController();
        prefetchAbortRef.current = controller;
        const warmItems: Array<{ index: number; text: string; isHeading?: boolean }> = [];
        for (let offset = 0; offset < 4; offset++) {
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
          concurrency: 2,
        });
      }
    }
  }, [book, clearLoadingTimer, clearPrefetchDelayTimer]);

  // Apply playbackRate live to both audio decks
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

    unlockStandbyDeckOnGesture();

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
          void loadAndPlaySegment(segmentIndexRef.current, {
            overrideEngine: "neural",
            fromUserGesture: true,
          });
        });
    } else {
      void loadAndPlaySegment(segmentIndexRef.current, {
        overrideEngine: "neural",
        fromUserGesture: true,
      });
    }
  }, [
    getActiveAudio,
    isLoadingAudio,
    isPlaying,
    loadAndPlaySegment,
    pause,
    scheduleRollingPrefetch,
    stopAudition,
    unlockStandbyDeckOnGesture,
  ]);

  const playSegment = useCallback(
    (index: number) => {
      void loadAndPlaySegment(index, { startSentenceIdx: 0, fromUserGesture: true });
    },
    [loadAndPlaySegment],
  );

  const nextSegment = useCallback(() => {
    const activeBook = bookRef.current;
    if (!activeBook) return;
    const next = Math.min(segmentIndexRef.current + 1, activeBook.segments.length - 1);
    if (next !== segmentIndexRef.current || !isPlayingRef.current) {
      void loadAndPlaySegment(next, { startSentenceIdx: 0, fromUserGesture: true });
    }
  }, [loadAndPlaySegment]);

  const prevSegment = useCallback(() => {
    const prev = Math.max(segmentIndexRef.current - 1, 0);
    void loadAndPlaySegment(prev, { startSentenceIdx: 0, fromUserGesture: true });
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

      const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
      if (engineRef.current === "device" || isOffline) {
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

  const prewarmSegments = useCallback((indices: number[]) => {
    const activeBook = bookRef.current;
    if (
      !activeBook ||
      engineRef.current !== "neural" ||
      indices.length === 0 ||
      (typeof navigator !== "undefined" && !navigator.onLine)
    ) {
      return;
    }
    const chosenVoice = voiceRef.current;
    const chosenStyle = styleRef.current;

    const toWarm = indices
      .map((idx) => activeBook.segments[idx])
      .filter(
        (seg): seg is NonNullable<typeof seg> =>
          Boolean(seg) &&
          !getCachedNarrationUrlSync(seg.text, chosenVoice, chosenStyle, seg.isHeading),
      )
      .slice(0, 2)
      .map((seg) => ({
        index: seg.index,
        text: seg.text,
        isHeading: seg.isHeading,
      }));

    if (toWarm.length === 0) return;
    void prefetchNarrationQueue(toWarm, chosenVoice, chosenStyle, {
      concurrency: 2,
    });
  }, []);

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
    prewarmSegments,
  };
}
