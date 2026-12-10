import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileText,
  Headphones,
  Loader2,
  Pause,
  Play,
  Volume2,
} from "lucide-react";
import type {
  BookItem,
  BookmarkItem,
  ReadingStyle,
  VoiceEngine,
  VoiceGender,
} from "../types";
import {
  READING_STYLES,
  SPEED_PRESETS,
  VOICE_PROFILES,
} from "../data/sampleBooks";
import { loadPdfBuffer } from "../services/storageService";
import { renderPdfPageToCanvas } from "../services/pdfService";
import { downloadSegmentAudio } from "../services/ttsAudioService";

interface ReaderViewProps {
  book: BookItem | null;
  currentSegmentIndex: number;
  isPlaying: boolean;
  isLoadingAudio: boolean;
  engine: VoiceEngine;
  voice: VoiceGender;
  style: ReadingStyle;
  playbackRate: number;
  fontSize: "sm" | "md" | "lg";
  sleepRemainingSec: number | null;
  auditioningVoice: VoiceGender | null;
  bookmarks: BookmarkItem[];
  onPlaySegment: (index: number) => void;
  onTogglePlay: () => void;
  onChangeEngine: (engine: VoiceEngine) => void;
  onChangeVoice: (voice: VoiceGender) => void;
  onChangeStyle: (style: ReadingStyle) => void;
  onChangeSpeed: (rate: number) => void;
  onChangeFontSize: (size: "sm" | "md" | "lg") => void;
  onSetSleepMinutes: (minutes: number | null) => void;
  onToggleBookmark: (segmentIndex: number) => void;
  onAuditionVoice: (voice: VoiceGender, style: ReadingStyle, text: string) => void;
  onStopAudition: () => void;
  onBackToLibrary: () => void;
}

function formatCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function ReaderView({
  book,
  currentSegmentIndex,
  isPlaying,
  isLoadingAudio,
  engine,
  voice,
  style,
  playbackRate,
  fontSize,
  sleepRemainingSec,
  auditioningVoice,
  bookmarks,
  onPlaySegment,
  onTogglePlay,
  onChangeEngine,
  onChangeVoice,
  onChangeStyle,
  onChangeSpeed,
  onChangeFontSize,
  onSetSleepMinutes,
  onToggleBookmark,
  onAuditionVoice,
  onStopAudition,
  onBackToLibrary,
}: ReaderViewProps) {
  const [viewMode, setViewMode] = useState<"text" | "pdf">("text");
  const [autoScroll, setAutoScroll] = useState(true);
  const [pdfBuffer, setPdfBuffer] = useState<ArrayBuffer | null>(null);
  const [pdfViewPage, setPdfViewPage] = useState(1);
  const [renderingPdfPage, setRenderingPdfPage] = useState(false);
  const [downloadingIndex, setDownloadingIndex] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfContainerRef = useRef<HTMLDivElement | null>(null);
  const segmentRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  // Reset view mode when book changes and load stored PDF binary if available
  useEffect(() => {
    setViewMode("text");
    setPdfBuffer(null);
    setPdfViewPage(1);
    if (!book?.hasPdfBinary) return;

    let cancelled = false;
    loadPdfBuffer(book.id).then((buf) => {
      if (!cancelled && buf) {
        setPdfBuffer(buf);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [book?.id, book?.hasPdfBinary]);

  // Sync displayed PDF page when narration advances to a new page
  const activeSegment = book?.segments[currentSegmentIndex];
  useEffect(() => {
    if (activeSegment) {
      setPdfViewPage(activeSegment.pageNumber);
    }
  }, [activeSegment?.pageNumber]);

  // Auto-scroll active paragraph smoothly into comfortable reading zone
  useEffect(() => {
    if (viewMode !== "text" || !autoScroll) return;
    const node = segmentRefs.current.get(currentSegmentIndex);
    if (node) {
      node.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [currentSegmentIndex, viewMode, autoScroll]);

  // Render original PDF page canvas when viewing in PDF mode
  useEffect(() => {
    if (viewMode !== "pdf" || !pdfBuffer || !canvasRef.current) return;
    let cancelled = false;
    setRenderingPdfPage(true);

    const width = Math.min(pdfContainerRef.current?.clientWidth || 680, 720);
    renderPdfPageToCanvas(pdfBuffer, pdfViewPage, canvasRef.current, width)
      .catch(() => {
        // Ignore render errors on rapid page turns
      })
      .finally(() => {
        if (!cancelled) setRenderingPdfPage(false);
      });

    return () => {
      cancelled = true;
    };
  }, [viewMode, pdfBuffer, pdfViewPage]);

  // Build quick page index from segments
  const pageFirstSegmentMap = useMemo(() => {
    const map = new Map<number, number>();
    if (!book) return map;
    for (const seg of book.segments) {
      if (!map.has(seg.pageNumber)) {
        map.set(seg.pageNumber, seg.index);
      }
    }
    return map;
  }, [book]);

  const bookmarkedIndexSet = useMemo(() => {
    if (!book) return new Set<number>();
    return new Set(
      bookmarks
        .filter((b) => b.bookId === book.id)
        .map((b) => b.segmentIndex),
    );
  }, [bookmarks, book]);

  if (!book) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center space-y-5">
        <h2 className="font-serif text-3xl font-medium text-[#1C1917]">
          Chưa chọn cuốn sách nào
        </h2>
        <p className="text-sm text-[#57534E]">
          Hãy mở một cuốn sách từ thư viện hoặc nhập tệp PDF mới để bắt đầu nghe.
        </p>
        <button
          type="button"
          onClick={onBackToLibrary}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-[#1B4332] text-[#F9F7F2] hover:bg-[#143326] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Về thư viện</span>
        </button>
      </div>
    );
  }

  const proseSizeClass =
    fontSize === "sm"
      ? "text-[16px] leading-[1.8]"
      : fontSize === "lg"
        ? "text-[21px] leading-[1.9]"
        : "text-[18px] leading-[1.85]";

  const handleDownloadSegment = async (segIndex: number, text: string) => {
    setDownloadingIndex(segIndex);
    try {
      const safeName = `${book.title.slice(0, 30).replace(/\s+/g, "_")}_doan_${segIndex + 1}`;
      await downloadSegmentAudio(text, voice, safeName);
    } finally {
      setDownloadingIndex(null);
    }
  };

  const pagesList = Array.from(pageFirstSegmentMap.keys());

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10">
      {/* Top quiet breadcrumb & reader toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#E4DDD0]">
        <button
          type="button"
          onClick={onBackToLibrary}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#57534E] hover:text-[#1C1917] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Thư viện sách</span>
        </button>

        <div className="flex flex-wrap items-center gap-3">
          {/* Switch between synced editorial text and original PDF page */}
          {book.hasPdfBinary && pdfBuffer && (
            <div
              role="group"
              aria-label="Chế độ hiển thị trang sách"
              className="inline-flex items-center p-0.5 bg-[#F1ECE2] rounded-lg border border-[#E4DDD0]"
            >
              <button
                type="button"
                onClick={() => setViewMode("text")}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === "text"
                    ? "bg-white text-[#1C1917] shadow-xs"
                    : "text-[#57534E] hover:text-[#1C1917]"
                }`}
              >
                Văn bản đồng bộ
              </button>
              <button
                type="button"
                onClick={() => setViewMode("pdf")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === "pdf"
                    ? "bg-white text-[#1C1917] shadow-xs"
                    : "text-[#57534E] hover:text-[#1C1917]"
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Trang PDF gốc</span>
              </button>
            </div>
          )}

          {/* Font size switcher (only in text view) */}
          {viewMode === "text" && (
            <div
              role="group"
              aria-label="Cỡ chữ đọc"
              className="inline-flex items-center p-0.5 bg-[#F1ECE2] rounded-lg border border-[#E4DDD0]"
            >
              {(
                [
                  { id: "sm", label: "A-" },
                  { id: "md", label: "A" },
                  { id: "lg", label: "A+" },
                ] as const
              ).map((size) => (
                <button
                  key={size.id}
                  type="button"
                  onClick={() => onChangeFontSize(size.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    fontSize === size.id
                      ? "bg-white text-[#1C1917] shadow-xs"
                      : "text-[#57534E] hover:text-[#1C1917]"
                  }`}
                >
                  {size.label}
                </button>
              ))}
            </div>
          )}

          {viewMode === "text" && (
            <button
              type="button"
              onClick={() => setAutoScroll((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                autoScroll
                  ? "bg-[#E8F0EC] border-[#1B4332]/25 text-[#1B4332]"
                  : "bg-white border-[#E4DDD0] text-[#57534E]"
              }`}
            >
              {autoScroll ? "Tự cuộn theo giọng: Bật" : "Tự cuộn: Tắt"}
            </button>
          )}
        </div>
      </div>

      {/* Asymmetric Two-Column Editorial Layout: 70% Reading Sheet / 30% Control Rail */}
      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* Main Reading Column */}
        <article className="lg:col-span-8 bg-white rounded-2xl border border-[#E4DDD0] px-6 sm:px-10 lg:px-14 py-10 sm:py-12">
          {/* Monograph Book Header */}
          <header className="pb-8 border-b border-[#E4DDD0] space-y-3">
            <p className="text-xs text-[#57534E] flex flex-wrap items-center gap-2 font-sans">
              <span>{book.author}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {book.totalPages} trang
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {book.totalWords.toLocaleString("vi-VN")} từ
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Ước tính {book.estimatedMinutes} phút nghe
              </span>
            </p>
            <h1 className="font-serif text-3xl sm:text-4xl font-medium text-[#1C1917] leading-tight">
              {book.title}
            </h1>
            <p className="text-sm text-[#57534E]">
              Nhấn trực tiếp vào bất kỳ đoạn văn nào bên dưới để nghe từ đúng vị trí đó.
            </p>
          </header>

          {viewMode === "pdf" && pdfBuffer ? (
            /* Authentic PDF Page Canvas Viewer */
            <div ref={pdfContainerRef} className="pt-8 space-y-5">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pdfViewPage <= 1}
                    onClick={() => setPdfViewPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E4DDD0] text-[#1C1917] hover:bg-[#F9F7F2] disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Trang trước</span>
                  </button>
                  <span className="text-xs font-mono tabular-nums text-[#57534E] px-2">
                    Trang {pdfViewPage} / {book.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={pdfViewPage >= book.totalPages}
                    onClick={() =>
                      setPdfViewPage((p) => Math.min(book.totalPages, p + 1))
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E4DDD0] text-[#1C1917] hover:bg-[#F9F7F2] disabled:opacity-40 cursor-pointer"
                  >
                    <span>Trang sau</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const segIdx = pageFirstSegmentMap.get(pdfViewPage);
                    if (segIdx !== undefined) {
                      onPlaySegment(segIdx);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F9F7F2] hover:bg-[#143326] cursor-pointer"
                >
                  <Headphones className="w-3.5 h-3.5" />
                  <span>Đọc từ trang {pdfViewPage}</span>
                </button>
              </div>

              <div className="relative rounded-xl border border-[#E4DDD0] bg-[#F9F7F2] p-4 flex justify-center overflow-x-auto min-h-[480px]">
                {renderingPdfPage && (
                  <div className="absolute inset-0 bg-[#F9F7F2]/70 flex items-center justify-center z-10">
                    <Loader2 className="w-6 h-6 text-[#1B4332] animate-spin" />
                  </div>
                )}
                <canvas
                  ref={canvasRef}
                  className="shadow-sm rounded bg-white max-w-full h-auto"
                />
              </div>
            </div>
          ) : (
            /* Synchronized Editorial Literary Prose */
            <div className="pt-8 max-w-prose mx-auto space-y-5">
              {book.segments.map((seg, idx) => {
                const isActive = idx === currentSegmentIndex;
                const isNewPage =
                  idx === 0 ||
                  book.segments[idx - 1].pageNumber !== seg.pageNumber;
                const isBookmarked = bookmarkedIndexSet.has(idx);

                return (
                  <div key={seg.id}>
                    {isNewPage && (
                      <div
                        className={`flex items-center gap-4 ${
                          idx === 0 ? "mb-6" : "mt-10 mb-6"
                        }`}
                      >
                        <span className="text-xs font-mono tabular-nums text-[#78716C] shrink-0">
                          Trang {seg.pageNumber}
                        </span>
                        <div className="h-px flex-1 bg-[#EAE3D7]" />
                      </div>
                    )}

                    <div
                      ref={(el) => {
                        if (el) segmentRefs.current.set(idx, el);
                        else segmentRefs.current.delete(idx);
                      }}
                      className={`group relative rounded-xl transition-colors duration-200 ${
                        isActive
                          ? "bg-[#EFE9DC] px-5 py-4 -mx-5"
                          : "hover:bg-[#F9F7F2] px-5 py-3 -mx-5"
                      }`}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => onPlaySegment(idx)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onPlaySegment(idx);
                          }
                        }}
                        className="cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1B4332] rounded"
                      >
                        {seg.isHeading ? (
                          <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#1C1917] leading-snug">
                            {seg.text}
                          </h2>
                        ) : (
                          <p
                            className={`font-serif ${proseSizeClass} ${
                              isActive ? "text-[#1C1917]" : "text-[#292524]"
                            }`}
                          >
                            {seg.text}
                          </p>
                        )}
                      </div>

                      {/* Subtle inline passage controls */}
                      <div
                        className={`mt-2.5 flex items-center justify-between gap-3 text-xs transition-opacity duration-150 ${
                          isActive || isBookmarked
                            ? "opacity-100"
                            : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
                        }`}
                      >
                        <div className="flex items-center gap-2 text-[#1B4332] font-medium">
                          {isActive ? (
                            <button
                              type="button"
                              onClick={onTogglePlay}
                              className="inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              {isLoadingAudio ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>Đang tạo giọng đọc...</span>
                                </>
                              ) : isPlaying ? (
                                <>
                                  <Pause className="w-3.5 h-3.5" />
                                  <span>Đang đọc đoạn này</span>
                                </>
                              ) : (
                                <>
                                  <Play className="w-3.5 h-3.5" />
                                  <span>Tiếp tục đọc</span>
                                </>
                              )}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onPlaySegment(idx)}
                              className="inline-flex items-center gap-1 text-[#57534E] hover:text-[#1B4332] cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                              <span>Nghe từ đây</span>
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onToggleBookmark(idx)}
                            aria-label={
                              isBookmarked ? "Bỏ dấu trang" : "Lưu dấu trang"
                            }
                            title={
                              isBookmarked ? "Bỏ dấu trang" : "Lưu dấu trang"
                            }
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors cursor-pointer ${
                              isBookmarked
                                ? "text-[#1B4332] bg-[#E8F0EC]"
                                : "text-[#57534E] hover:text-[#1C1917] hover:bg-white/80"
                            }`}
                          >
                            <Bookmark
                              className={`w-3.5 h-3.5 ${
                                isBookmarked ? "fill-current" : ""
                              }`}
                            />
                            <span>{isBookmarked ? "Đã lưu" : "Đánh dấu"}</span>
                          </button>

                          {engine === "neural" && (
                            <button
                              type="button"
                              disabled={downloadingIndex === idx}
                              onClick={() => handleDownloadSegment(idx, seg.text)}
                              aria-label="Tải âm thanh MP3 đoạn này"
                              title="Tải âm thanh MP3 đoạn này"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[#57534E] hover:text-[#1C1917] hover:bg-white/80 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {downloadingIndex === idx ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                              <span className="hidden sm:inline">MP3</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>

        {/* Right Curatorial Margin Rail (Voice, Speed, Pages, Sleep Timer) */}
        <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-24">
          {/* Voice & Style Panel */}
          <section className="bg-white rounded-2xl border border-[#E4DDD0] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg font-medium text-[#1C1917]">
                Giọng đọc tự nhiên
              </h2>
              <span className="text-xs text-[#57534E]">2 giọng đọc</span>
            </div>

            {/* Voice Engine Selector */}
            <div className="space-y-1.5">
              <div
                role="group"
                aria-label="Chọn nguồn tổng hợp giọng đọc"
                className="grid grid-cols-2 gap-1 p-1 bg-[#F1ECE2] rounded-lg border border-[#E4DDD0]"
              >
                <button
                  type="button"
                  onClick={() => onChangeEngine("neural")}
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    engine === "neural"
                      ? "bg-white text-[#1B4332] shadow-xs"
                      : "text-[#57534E] hover:text-[#1C1917]"
                  }`}
                >
                  Giọng Neural chuẩn
                </button>
                <button
                  type="button"
                  onClick={() => onChangeEngine("device")}
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    engine === "device"
                      ? "bg-white text-[#1B4332] shadow-xs"
                      : "text-[#57534E] hover:text-[#1C1917]"
                  }`}
                >
                  Thiết bị (Offline)
                </button>
              </div>
              <p className="text-[11px] text-[#78716C] leading-snug">
                {engine === "neural"
                  ? "Giọng Nam Minh & Hoài My tự nhiên · Không cần API · Không giới hạn"
                  : "Đọc trực tiếp bằng giọng cài sẵn trên máy khi không có mạng"}
              </p>
            </div>

            <div className="space-y-2.5">
              {VOICE_PROFILES.map((profile) => {
                const selected = voice === profile.id;
                const isAuditioning = auditioningVoice === profile.id;

                return (
                  <div
                    key={profile.id}
                    className={`rounded-xl border p-4 transition-colors ${
                      selected
                        ? "border-[#1B4332] bg-[#F5F9F7]"
                        : "border-[#E4DDD0] bg-[#FAF8F4] hover:border-[#CFC6B6]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onChangeVoice(profile.id)}
                        className="text-left flex-1 cursor-pointer"
                      >
                        <div className="flex items-baseline gap-2">
                          <span className="font-serif text-base font-semibold text-[#1C1917]">
                            {profile.name}
                          </span>
                          <span className="text-xs text-[#57534E]">
                            {profile.genderLabel}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#57534E] leading-relaxed">
                          {profile.timbre}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (isAuditioning) {
                            onStopAudition();
                          } else {
                            onAuditionVoice(
                              profile.id,
                              style,
                              profile.sampleText,
                            );
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E4DDD0] bg-white hover:border-[#1B4332]/50 text-[#1C1917] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-[#1B4332]" />
                        <span>{isAuditioning ? "Dừng" : "Nghe thử"}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Reading tone selector */}
            <div className="pt-4 border-t border-[#F1ECE2] space-y-2.5">
              <p className="text-xs font-medium text-[#57534E]">
                Sắc thái kể chuyện
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {READING_STYLES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChangeStyle(item.id)}
                    className={`py-2 px-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                      style === item.id
                        ? "bg-[#1B4332] text-[#F9F7F2] border-[#1B4332]"
                        : "bg-[#F9F7F2] text-[#44403C] border-[#E4DDD0] hover:border-[#1B4332]/40"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Speed Control Panel */}
          <section className="bg-white rounded-2xl border border-[#E4DDD0] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg font-medium text-[#1C1917]">
                Tốc độ đọc
              </h2>
              <span className="font-mono text-base font-semibold tabular-nums text-[#1B4332]">
                {playbackRate.toFixed(2)}x
              </span>
            </div>

            <div className="space-y-2">
              <input
                type="range"
                aria-label="Điều chỉnh tốc độ đọc"
                min={0.6}
                max={2.0}
                step={0.05}
                value={playbackRate}
                onChange={(e) => onChangeSpeed(Number(e.target.value))}
                className="editorial-range w-full"
              />
              <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#78716C]">
                <span>0.6x Chậm</span>
                <span>1.0x Chuẩn</span>
                <span>2.0x Nhanh</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 pt-1">
              {SPEED_PRESETS.map((rate) => {
                const active = Math.abs(playbackRate - rate) < 0.02;
                return (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => onChangeSpeed(rate)}
                    className={`py-1.5 text-xs font-mono tabular-nums rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? "bg-[#1B4332] text-[#F9F7F2] border-[#1B4332]"
                        : "bg-[#F9F7F2] text-[#44403C] border-[#E4DDD0] hover:border-[#1B4332]/40"
                    }`}
                  >
                    {rate}x
                  </button>
                );
              })}
            </div>
          </section>

          {/* Page Navigation & Sleep Timer */}
          <section className="bg-white rounded-2xl border border-[#E4DDD0] p-6 space-y-5">
            {/* Quick page jump */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-[#57534E]">
                <span className="font-medium text-[#1C1917]">Đi tới trang</span>
                <span className="font-mono tabular-nums">
                  Trang {activeSegment?.pageNumber ?? 1} / {book.totalPages}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-1">
                {pagesList.map((pageNum) => {
                  const isCurrentPage = activeSegment?.pageNumber === pageNum;
                  return (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => {
                        const firstIdx = pageFirstSegmentMap.get(pageNum);
                        if (firstIdx !== undefined) {
                          setPdfViewPage(pageNum);
                          onPlaySegment(firstIdx);
                        }
                      }}
                      className={`min-w-[36px] h-8 px-2 text-xs font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                        isCurrentPage
                          ? "bg-[#1B4332] text-white border-[#1B4332]"
                          : "bg-[#F9F7F2] text-[#44403C] border-[#E4DDD0] hover:border-[#1B4332]/50"
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sleep timer */}
            <div className="pt-4 border-t border-[#F1ECE2] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1C1917]">
                  <Clock className="w-3.5 h-3.5 text-[#57534E]" />
                  <span>Hẹn giờ tắt</span>
                </span>
                {sleepRemainingSec !== null && (
                  <span className="text-xs font-mono tabular-nums text-[#1B4332] font-medium">
                    Còn {formatCountdown(sleepRemainingSec)}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {[null, 15, 30, 60].map((mins) => {
                  const active =
                    mins === null
                      ? sleepRemainingSec === null
                      : sleepRemainingSec !== null &&
                        Math.ceil(sleepRemainingSec / 60) <= mins &&
                        Math.ceil(sleepRemainingSec / 60) >
                          (mins === 15 ? 0 : mins === 30 ? 15 : 30);
                  return (
                    <button
                      key={mins ?? "off"}
                      type="button"
                      onClick={() => onSetSleepMinutes(mins)}
                      className={`py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? "bg-[#1B4332] text-[#F9F7F2] border-[#1B4332]"
                          : "bg-[#F9F7F2] text-[#44403C] border-[#E4DDD0] hover:border-[#1B4332]/40"
                      }`}
                    >
                      {mins === null ? "Tắt" : `${mins}p`}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
