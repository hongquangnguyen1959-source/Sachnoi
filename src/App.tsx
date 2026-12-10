import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import type {
  AppTab,
  BookItem,
  BookmarkItem,
  ReaderPreferences,
  ReadingStyle,
  VoiceEngine,
  VoiceGender,
} from "./types";
import { SAMPLE_BOOKS } from "./data/sampleBooks";
import {
  deleteBookmark,
  deleteSavedBook,
  loadBookmarks,
  loadPreferences,
  loadSavedBooks,
  saveBook,
  saveBookmark,
  savePreferences,
} from "./services/storageService";
import { parsePdfFile } from "./services/pdfService";
import { useAudiobookPlayer } from "./hooks/useAudiobookPlayer";
import { TopBar } from "./components/TopBar";
import { LibraryView } from "./components/LibraryView";
import { ReaderView } from "./components/ReaderView";
import { VoicesView } from "./components/VoicesView";
import { BookmarksView } from "./components/BookmarksView";
import { AudioPlayerBar } from "./components/AudioPlayerBar";

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>("library");
  const [books, setBooks] = useState<BookItem[]>(SAMPLE_BOOKS);
  const [activeBookId, setActiveBookId] = useState<string | null>(
    SAMPLE_BOOKS[0]?.id ?? null,
  );
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [prefs, setPrefs] = useState<ReaderPreferences>(() => loadPreferences());

  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingPlayTargetRef = useRef<{
    bookId: string;
    segmentIndex: number;
  } | null>(null);

  // Hydrate imported books & saved progress/bookmarks from IndexedDB
  useEffect(() => {
    let mounted = true;
    Promise.all([loadSavedBooks(), loadBookmarks()]).then(
      ([savedBooks, savedBookmarks]) => {
        if (!mounted) return;

        const savedMap = new Map(savedBooks.map((b) => [b.id, b]));
        const mergedSamples = SAMPLE_BOOKS.map((sample) => {
          const saved = savedMap.get(sample.id);
          return saved
            ? { ...sample, lastSegmentIndex: saved.lastSegmentIndex }
            : sample;
        });
        const importedBooks = savedBooks.filter((b) => !b.isSample);
        setBooks([...importedBooks, ...mergedSamples]);
        setBookmarks(savedBookmarks);
      },
    );
    return () => {
      mounted = false;
    };
  }, []);

  // Persist user preferences cleanly
  const updatePrefs = useCallback(
    (patch: Partial<ReaderPreferences>) => {
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        savePreferences(next);
        return next;
      });
    },
    [],
  );

  const activeBook = useMemo(
    () => books.find((b) => b.id === activeBookId) ?? null,
    [books, activeBookId],
  );

  const handleSegmentProgress = useCallback(
    (bookId: string, segmentIndex: number) => {
      setBooks((prev) =>
        prev.map((book) => {
          if (book.id !== bookId) return book;
          const updated = { ...book, lastSegmentIndex: segmentIndex };
          void saveBook(updated);
          return updated;
        }),
      );
    },
    [],
  );

  const player = useAudiobookPlayer({
    book: activeBook,
    engine: prefs.engine,
    voice: prefs.voice,
    style: prefs.style,
    playbackRate: prefs.playbackRate,
    volume: prefs.volume,
    deviceFemaleVoiceURI: prefs.deviceFemaleVoiceURI,
    deviceMaleVoiceURI: prefs.deviceMaleVoiceURI,
    onSegmentProgress: handleSegmentProgress,
  });

  // Execute deferred play when switching books or jumping from a bookmark
  useEffect(() => {
    const target = pendingPlayTargetRef.current;
    if (target && activeBook && activeBook.id === target.bookId) {
      pendingPlayTargetRef.current = null;
      player.playSegment(target.segmentIndex);
    }
  }, [activeBook, player]);

  // Global keyboard shortcuts (Space to play/pause when not focused in a form field)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "BUTTON" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === "Space" && activeBook) {
        e.preventDefault();
        player.togglePlayPause();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeBook, player]);

  const handleTriggerFilePicker = useCallback(() => {
    setImportError(null);
    fileInputRef.current?.click();
  }, []);

  const handleImportPdfFile = useCallback(async (file: File) => {
    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setImportError("Vui lòng chọn tệp có định dạng .pdf hợp lệ.");
      setActiveTab("library");
      return;
    }

    setImportError(null);
    setIsImporting(true);
    setImportProgress({ current: 1, total: 1 });
    setActiveTab("library");

    try {
      const { book, pdfBuffer } = await parsePdfFile(file, (cur, total) => {
        setImportProgress({ current: cur, total });
      });

      await saveBook(book, pdfBuffer);
      setBooks((prev) => [book, ...prev]);
      setActiveBookId(book.id);
      setActiveTab("reader");
    } catch (err) {
      setImportError(
        err instanceof Error
          ? err.message
          : "Không thể đọc tệp PDF này. Vui lòng thử một tệp khác.",
      );
    } finally {
      setIsImporting(false);
      setImportProgress(null);
    }
  }, []);

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      void handleImportPdfFile(file);
    }
  };

  const handleOpenBook = useCallback(
    (bookId: string, autoPlay = false) => {
      const targetBook = books.find((b) => b.id === bookId);
      if (!targetBook) return;

      const startIdx = Math.min(
        targetBook.lastSegmentIndex || 0,
        Math.max(0, targetBook.segments.length - 1),
      );

      if (activeBookId === bookId) {
        setActiveTab("reader");
        if (autoPlay && !player.isPlaying) {
          player.playSegment(startIdx);
        }
      } else {
        if (autoPlay) {
          pendingPlayTargetRef.current = { bookId, segmentIndex: startIdx };
        }
        setActiveBookId(bookId);
        setActiveTab("reader");
      }
    },
    [books, activeBookId, player],
  );

  const handleDeleteBook = useCallback(
    (bookId: string) => {
      void deleteSavedBook(bookId);
      setBooks((prev) => {
        const remaining = prev.filter((b) => b.id !== bookId);
        if (activeBookId === bookId) {
          player.pause();
          setActiveBookId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
    },
    [activeBookId, player],
  );

  const handleToggleBookmark = useCallback(
    (segmentIndex: number) => {
      if (!activeBook) return;
      const seg = activeBook.segments[segmentIndex];
      if (!seg) return;

      const existing = bookmarks.find(
        (b) => b.bookId === activeBook.id && b.segmentIndex === segmentIndex,
      );

      if (existing) {
        void deleteBookmark(existing.id);
        setBookmarks((prev) => prev.filter((b) => b.id !== existing.id));
      } else {
        const newItem: BookmarkItem = {
          id: `bm-${activeBook.id}-${segmentIndex}`,
          bookId: activeBook.id,
          bookTitle: activeBook.title,
          segmentIndex,
          pageNumber: seg.pageNumber,
          excerpt: seg.text,
          createdAt: Date.now(),
        };
        void saveBookmark(newItem);
        setBookmarks((prev) => [newItem, ...prev]);
      }
    },
    [activeBook, bookmarks],
  );

  const handleDeleteBookmark = useCallback((bookmarkId: string) => {
    void deleteBookmark(bookmarkId);
    setBookmarks((prev) => prev.filter((b) => b.id !== bookmarkId));
  }, []);

  const handleJumpToBookmark = useCallback(
    (bookId: string, segmentIndex: number) => {
      const targetBook = books.find((b) => b.id === bookId);
      if (!targetBook) return;

      if (activeBookId === bookId) {
        setActiveTab("reader");
        player.playSegment(segmentIndex);
      } else {
        pendingPlayTargetRef.current = { bookId, segmentIndex };
        setActiveBookId(bookId);
        setActiveTab("reader");
      }
    },
    [books, activeBookId, player],
  );

  const handleChangeEngine = useCallback(
    (engine: VoiceEngine) => updatePrefs({ engine }),
    [updatePrefs],
  );

  const handleChangeVoice = useCallback(
    (voice: VoiceGender) => updatePrefs({ voice }),
    [updatePrefs],
  );

  const handleChangeStyle = useCallback(
    (style: ReadingStyle) => updatePrefs({ style }),
    [updatePrefs],
  );

  const handleChangeSpeed = useCallback(
    (playbackRate: number) => updatePrefs({ playbackRate }),
    [updatePrefs],
  );

  const handleChangeVolume = useCallback(
    (volume: number) => updatePrefs({ volume }),
    [updatePrefs],
  );

  const handleChangeFontSize = useCallback(
    (fontSize: "sm" | "md" | "lg") => updatePrefs({ fontSize }),
    [updatePrefs],
  );

  const handleChangeDeviceVoiceURI = useCallback(
    (gender: VoiceGender, voiceURI?: string) => {
      if (gender === "female") {
        updatePrefs({ deviceFemaleVoiceURI: voiceURI });
      } else {
        updatePrefs({ deviceMaleVoiceURI: voiceURI });
      }
    },
    [updatePrefs],
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#F9F7F2] text-[#1C1917]">
      {/* Hidden native PDF file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={handleFileInputChange}
        className="hidden"
        aria-hidden="true"
      />

      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onTriggerUpload={handleTriggerFilePicker}
      />

      <main className={`flex-1 ${activeBook ? "pb-32" : "pb-16"}`}>
        {activeTab === "library" && (
          <LibraryView
            books={books}
            activeBookId={activeBookId}
            isPlaying={player.isPlaying}
            voice={prefs.voice}
            isImporting={isImporting}
            importProgress={importProgress}
            importError={importError}
            onImportPdfFile={(file) => void handleImportPdfFile(file)}
            onTriggerFilePicker={handleTriggerFilePicker}
            onOpenBook={handleOpenBook}
            onDeleteBook={handleDeleteBook}
            onClearImportError={() => setImportError(null)}
          />
        )}

        {activeTab === "reader" && (
          <ReaderView
            book={activeBook}
            currentSegmentIndex={player.currentSegmentIndex}
            isPlaying={player.isPlaying}
            isLoadingAudio={player.isLoadingAudio}
            engine={prefs.engine}
            voice={prefs.voice}
            style={prefs.style}
            playbackRate={prefs.playbackRate}
            fontSize={prefs.fontSize}
            sleepRemainingSec={player.sleepRemainingSec}
            auditioningVoice={player.auditioningVoice}
            bookmarks={bookmarks}
            onPlaySegment={player.playSegment}
            onTogglePlay={player.togglePlayPause}
            onChangeEngine={handleChangeEngine}
            onChangeVoice={handleChangeVoice}
            onChangeStyle={handleChangeStyle}
            onChangeSpeed={handleChangeSpeed}
            onChangeFontSize={handleChangeFontSize}
            onSetSleepMinutes={player.setSleepMinutes}
            onToggleBookmark={handleToggleBookmark}
            onAuditionVoice={(v, s, text) => void player.auditionVoice(v, s, text)}
            onStopAudition={player.stopAudition}
            onBackToLibrary={() => setActiveTab("library")}
          />
        )}

        {activeTab === "voices" && (
          <VoicesView
            engine={prefs.engine}
            voice={prefs.voice}
            style={prefs.style}
            playbackRate={prefs.playbackRate}
            auditioningVoice={player.auditioningVoice}
            deviceFemaleVoiceURI={prefs.deviceFemaleVoiceURI}
            deviceMaleVoiceURI={prefs.deviceMaleVoiceURI}
            onChangeEngine={handleChangeEngine}
            onChangeVoice={handleChangeVoice}
            onChangeStyle={handleChangeStyle}
            onChangeSpeed={handleChangeSpeed}
            onChangeDeviceVoiceURI={handleChangeDeviceVoiceURI}
            onAuditionVoice={player.auditionVoice}
            onStopAudition={player.stopAudition}
          />
        )}

        {activeTab === "bookmarks" && (
          <BookmarksView
            bookmarks={bookmarks}
            onJumpToBookmark={handleJumpToBookmark}
            onDeleteBookmark={handleDeleteBookmark}
          />
        )}
      </main>

      <footer
        className={`border-t border-[#E4DDD0] py-6 text-center text-xs text-[#78716C] ${
          activeBook ? "mb-20 sm:mb-22" : ""
        }`}
      >
        <p>Văn Thanh · Phòng đọc sách nói PDF</p>
      </footer>

      <AudioPlayerBar
        book={activeBook}
        currentSegmentIndex={player.currentSegmentIndex}
        isPlaying={player.isPlaying}
        isLoadingAudio={player.isLoadingAudio}
        currentTime={player.currentTime}
        duration={player.duration}
        voice={prefs.voice}
        playbackRate={prefs.playbackRate}
        volume={prefs.volume}
        error={player.error}
        errorCode={player.errorCode}
        onTogglePlay={player.togglePlayPause}
        onPrevSegment={player.prevSegment}
        onNextSegment={player.nextSegment}
        onSeekBy={player.seekBy}
        onSeekTo={player.seekTo}
        onChangeVoice={handleChangeVoice}
        onChangeSpeed={handleChangeSpeed}
        onChangeVolume={handleChangeVolume}
        onOpenReader={() => setActiveTab("reader")}
        onRetry={() => player.playSegment(player.currentSegmentIndex)}
        onClearError={player.clearError}
        onSwitchToDeviceEngine={() => handleChangeEngine("device")}
      />
    </div>
  );
}
