import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Headphones,
  Loader2,
  Pause,
  Play,
} from "lucide-react";
import type { BookItem, ReadingStyle, VoiceEngine, VoiceGender } from "../types";
import { loadPdfBuffer } from "../services/storageService";
import { renderPdfPageToCanvas } from "../services/pdfService";
import { downloadSegmentAudio } from "../services/ttsAudioService";
import { collapseSpacedLetters, isListItemStart } from "../utils/speechText";

type BookBlock =
  | { type: "heading"; pageNumber: number; segment: BookItem["segments"][number] }
  | { type: "paragraph"; startPage: number; segments: BookItem["segments"] };

const SENTENCE_END_RE = /[.!?…:"”'’)\]]$/;
const LOWERCASE_START_RE =
  /^[a-zàáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/;

function shouldContinueParagraph(
  prev: BookItem["segments"][number],
  curr: BookItem["segments"][number],
): boolean {
  const prevText = prev.text.trim();
  const currText = curr.text.trim();
  if (!prevText || !currText) return false;
  // Numbered/bulleted list items (e.g. "1. ", "2. ") ALWAYS start on a new line
  if (isListItemStart(currText)) return false;
  if (curr.continuesPrevious) return true;
  if (isListItemStart(prevText)) {
    return LOWERCASE_START_RE.test(currText);
  }
  if (!SENTENCE_END_RE.test(prevText)) return true;
  if (LOWERCASE_START_RE.test(currText)) return true;
  return false;
}

interface ReaderViewProps {
  book: BookItem | null;
  currentSegmentIndex: number;
  isPlaying: boolean;
  isLoadingAudio: boolean;
  engine: VoiceEngine;
  voice: VoiceGender;
  style: ReadingStyle;
  fontSize: "sm" | "md" | "lg";
  onPlaySegment: (index: number) => void;
  onTogglePlay: () => void;
  onChangeFontSize: (size: "sm" | "md" | "lg") => void;
  onPrewarmVisibleSegments?: (indices: number[]) => void;
  onBackToLibrary: () => void;
}

export function ReaderView({
  book,
  currentSegmentIndex,
  isPlaying,
  isLoadingAudio,
  engine,
  voice,
  style,
  fontSize,
  onPlaySegment,
  onTogglePlay,
  onChangeFontSize,
  onPrewarmVisibleSegments,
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
  const segmentRefs = useRef<Map<number, HTMLElement>>(new Map());
  const visibleIndicesRef = useRef<Set<number>>(new Set());
  const prewarmTimerRef = useRef<number | null>(null);
  const prewarmCbRef = useRef(onPrewarmVisibleSegments);
  prewarmCbRef.current = onPrewarmVisibleSegments;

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

  const activeSegment = book?.segments[currentSegmentIndex];
  useEffect(() => {
    if (activeSegment) {
      setPdfViewPage(activeSegment.pageNumber);
    }
  }, [activeSegment?.pageNumber]);

  useEffect(() => {
    if (viewMode !== "text" || !autoScroll) return;
    const node = segmentRefs.current.get(currentSegmentIndex);
    if (node) {
      node.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [currentSegmentIndex, viewMode, autoScroll]);

  // Quietly pre-warm up to 2 paragraphs currently visible in the viewport after scrolling settles,
  // so tapping any visible paragraph on another page starts instantaneously (0ms).
  useEffect(() => {
    if (viewMode !== "text" || !book || engine !== "neural") return;
    if (typeof IntersectionObserver === "undefined") return;

    visibleIndicesRef.current.clear();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const idxStr = (entry.target as HTMLElement).dataset.segIndex;
          if (!idxStr) continue;
          const idx = Number(idxStr);
          if (entry.isIntersecting) {
            visibleIndicesRef.current.add(idx);
          } else {
            visibleIndicesRef.current.delete(idx);
          }
        }
        if (prewarmTimerRef.current !== null) {
          window.clearTimeout(prewarmTimerRef.current);
        }
        prewarmTimerRef.current = window.setTimeout(() => {
          const sorted = Array.from(visibleIndicesRef.current)
            .sort((a, b) => a - b)
            .slice(0, 2);
          if (sorted.length > 0) {
            prewarmCbRef.current?.(sorted);
          }
        }, 420);
      },
      { rootMargin: "-15% 0px -25% 0px", threshold: 0.1 },
    );

    for (const [idx, el] of segmentRefs.current.entries()) {
      el.dataset.segIndex = String(idx);
      observer.observe(el);
    }

    return () => {
      observer.disconnect();
      if (prewarmTimerRef.current !== null) {
        window.clearTimeout(prewarmTimerRef.current);
        prewarmTimerRef.current = null;
      }
    };
  }, [book?.id, viewMode, engine]);

  useEffect(() => {
    if (viewMode !== "pdf" || !pdfBuffer || !canvasRef.current) return;
    let cancelled = false;
    setRenderingPdfPage(true);

    const width = Math.min(pdfContainerRef.current?.clientWidth || 680, 760);
    renderPdfPageToCanvas(pdfBuffer, pdfViewPage, canvasRef.current, width)
      .catch(() => {
        // Ignore rapid page turn errors
      })
      .finally(() => {
        if (!cancelled) setRenderingPdfPage(false);
      });

    return () => {
      cancelled = true;
    };
  }, [viewMode, pdfBuffer, pdfViewPage]);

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

  const bookBlocks = useMemo<BookBlock[]>(() => {
    if (!book) return [];
    const blocks: BookBlock[] = [];

    for (const seg of book.segments) {
      if (seg.isHeading) {
        blocks.push({ type: "heading", pageNumber: seg.pageNumber, segment: seg });
        continue;
      }

      const lastBlock = blocks[blocks.length - 1];
      if (lastBlock && lastBlock.type === "paragraph") {
        const prevSeg = lastBlock.segments[lastBlock.segments.length - 1];
        if (shouldContinueParagraph(prevSeg, seg)) {
          lastBlock.segments.push(seg);
          continue;
        }
      }

      blocks.push({
        type: "paragraph",
        startPage: seg.pageNumber,
        segments: [seg],
      });
    }

    return blocks;
  }, [book]);

  if (!book) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <p className="font-serif text-xl text-[#1C1917]">Chưa chọn sách</p>
        <button
          type="button"
          onClick={onBackToLibrary}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#1B4332] text-[#F9F7F2] hover:bg-[#143326] cursor-pointer"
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

  const handleDownloadSegment = async (
    segIndex: number,
    text: string,
    isHeading?: boolean,
  ) => {
    setDownloadingIndex(segIndex);
    try {
      const safeName = `${book.title.slice(0, 30).replace(/\s+/g, "_")}_doan_${segIndex + 1}`;
      await downloadSegmentAudio(text, voice, style, safeName, isHeading);
    } finally {
      setDownloadingIndex(null);
    }
  };

  const pagesList = Array.from(pageFirstSegmentMap.keys());

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 sm:py-8">
      {/* Compact Reader Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
        <button
          type="button"
          onClick={onBackToLibrary}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#57534E] hover:text-[#1C1917] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Thư viện</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {book.hasPdfBinary && pdfBuffer && (
            <div
              role="group"
              aria-label="Chế độ xem"
              className="inline-flex items-center p-0.5 bg-[#F1ECE2] rounded-lg border border-[#E4DDD0]"
            >
              <button
                type="button"
                onClick={() => setViewMode("text")}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === "text"
                    ? "bg-white text-[#1C1917] shadow-xs"
                    : "text-[#57534E] hover:text-[#1C1917]"
                }`}
              >
                Văn bản
              </button>
              <button
                type="button"
                onClick={() => setViewMode("pdf")}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === "pdf"
                    ? "bg-white text-[#1C1917] shadow-xs"
                    : "text-[#57534E] hover:text-[#1C1917]"
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF gốc</span>
              </button>
            </div>
          )}

          {viewMode === "text" && (
            <>
              <div
                role="group"
                aria-label="Cỡ chữ"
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
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      fontSize === size.id
                        ? "bg-white text-[#1C1917] shadow-xs"
                        : "text-[#57534E] hover:text-[#1C1917]"
                    }`}
                  >
                    {size.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setAutoScroll((v) => !v)}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                  autoScroll
                    ? "bg-[#E8F0EC] border-[#1B4332]/25 text-[#1B4332]"
                    : "bg-white border-[#E4DDD0] text-[#57534E]"
                }`}
              >
                Tự cuộn
              </button>
            </>
          )}
        </div>
      </div>

      {/* Continuous Printed Book Sheet */}
      <article className="bg-[#FCFBF7] rounded-2xl border border-[#E4DDD0] px-5 sm:px-11 lg:px-16 py-7 sm:py-11 shadow-[0_1px_2px_rgba(28,25,23,0.03)]">
        {/* Minimal Book Header */}
        <header className="pb-6 border-b border-[#E8E1D3] space-y-2 text-center sm:text-left">
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#1C1917] leading-tight">
            {book.title}
          </h1>
          <p className="text-xs text-[#78716C] flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <span>{book.author}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{book.totalPages} trang</span>
          </p>
        </header>

        {/* Quiet sticky page/playback strip */}
        {viewMode === "text" && activeSegment && (
          <div className="sticky top-[96px] md:top-[64px] z-20 -mx-5 sm:-mx-11 lg:-mx-16 px-5 sm:px-11 lg:px-16 py-2 bg-[#FCFBF7]/95 backdrop-blur-sm border-b border-[#EFE9DC] flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="font-mono font-medium tabular-nums text-[#1B4332] whitespace-nowrap">
                Trang {activeSegment.pageNumber} / {book.totalPages}
              </span>
              {isLoadingAudio ? (
                <span className="inline-flex items-center gap-1 text-[#78716C] truncate">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[#1B4332]" />
                  <span>Đang tải...</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onTogglePlay}
                  className="inline-flex items-center gap-1 text-[#57534E] hover:text-[#1B4332] cursor-pointer whitespace-nowrap"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-3 h-3" />
                      <span>Đang đọc</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3" />
                      <span>Nghe</span>
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {pagesList.length > 1 && (
                <select
                  aria-label="Chọn trang"
                  value={activeSegment.pageNumber}
                  onChange={(e) => {
                    const pageNum = Number(e.target.value);
                    const firstIdx = pageFirstSegmentMap.get(pageNum);
                    if (firstIdx !== undefined) {
                      setPdfViewPage(pageNum);
                      onPlaySegment(firstIdx);
                    }
                  }}
                  className="rounded-md border border-[#E4DDD0] bg-white px-2 py-1 text-xs font-mono tabular-nums text-[#1C1917] focus:outline-none focus:border-[#1B4332] cursor-pointer"
                >
                  {pagesList.map((pageNum) => (
                    <option key={pageNum} value={pageNum}>
                      Trang {pageNum}
                    </option>
                  ))}
                </select>
              )}

              {engine === "neural" && (
                <button
                  type="button"
                  disabled={downloadingIndex === currentSegmentIndex}
                  onClick={() =>
                    handleDownloadSegment(
                      currentSegmentIndex,
                      activeSegment.text,
                      activeSegment.isHeading,
                    )
                  }
                  aria-label="Tải MP3"
                  title="Tải MP3 đoạn đang đọc"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[#57534E] hover:text-[#1C1917] hover:bg-[#F1ECE2] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {downloadingIndex === currentSegmentIndex ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">MP3</span>
                </button>
              )}
            </div>
          </div>
        )}

        {viewMode === "pdf" && pdfBuffer ? (
          <div ref={pdfContainerRef} className="pt-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={pdfViewPage <= 1}
                  onClick={() => setPdfViewPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E4DDD0] text-[#1C1917] hover:bg-[#F9F7F2] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Trước</span>
                </button>
                <span className="text-xs font-mono tabular-nums text-[#57534E] px-2">
                  {pdfViewPage} / {book.totalPages}
                </span>
                <button
                  type="button"
                  disabled={pdfViewPage >= book.totalPages}
                  onClick={() =>
                    setPdfViewPage((p) => Math.min(book.totalPages, p + 1))
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E4DDD0] text-[#1C1917] hover:bg-[#F9F7F2] disabled:opacity-40 cursor-pointer"
                >
                  <span>Sau</span>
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F9F7F2] hover:bg-[#143326] cursor-pointer"
              >
                <Headphones className="w-3.5 h-3.5" />
                <span>Đọc trang {pdfViewPage}</span>
              </button>
            </div>

            <div className="relative rounded-xl border border-[#E4DDD0] bg-[#F9F7F2] p-3 flex justify-center overflow-x-auto min-h-[420px]">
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
          /* Continuous Book-Style Literary Prose with Soft Pale-Yellow Active Highlight */
          <div className="pt-7 max-w-[65ch] mx-auto space-y-4">
            {bookBlocks.map((block, blockIdx) => {
              const blockPage =
                block.type === "heading" ? block.pageNumber : block.startPage;
              const prevBlock = blockIdx > 0 ? bookBlocks[blockIdx - 1] : null;
              const prevBlockEndPage = prevBlock
                ? prevBlock.type === "heading"
                  ? prevBlock.pageNumber
                  : prevBlock.segments[prevBlock.segments.length - 1].pageNumber
                : null;
              const showPageMarker =
                blockIdx > 0 &&
                prevBlockEndPage !== null &&
                blockPage !== prevBlockEndPage;

              if (block.type === "heading") {
                const seg = block.segment;
                const isActive = seg.index === currentSegmentIndex;
                const displayText = collapseSpacedLetters(seg.text);

                return (
                  <div key={seg.id}>
                    {showPageMarker && (
                      <div className="flex items-center gap-3 my-6 select-none">
                        <div className="h-px flex-1 bg-[#EAE3D7]" />
                        <span className="text-[11px] font-mono tabular-nums text-[#8C8478]">
                          Trang {blockPage} / {book.totalPages}
                        </span>
                        <div className="h-px flex-1 bg-[#EAE3D7]" />
                      </div>
                    )}
                    <h2
                      ref={(el) => {
                        if (el) segmentRefs.current.set(seg.index, el);
                        else segmentRefs.current.delete(seg.index);
                      }}
                      role="button"
                      tabIndex={0}
                      onClick={() => onPlaySegment(seg.index)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onPlaySegment(seg.index);
                        }
                      }}
                      className="font-serif text-xl sm:text-2xl font-semibold text-[#1C1917] leading-snug text-center pt-5 pb-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1B4332] rounded"
                    >
                      <span
                        className={`inline box-decoration-clone rounded-[4px] px-1.5 py-0.5 transition-colors duration-200 ${
                          isActive
                            ? "bg-[#FEF3B7] text-[#1C1917]"
                            : "hover:bg-[#F4EEE0]"
                        }`}
                      >
                        {displayText}
                      </span>
                    </h2>
                  </div>
                );
              }

              const firstSegId = block.segments[0]?.id ?? `p-${blockIdx}`;
              const isListBlock =
                block.segments.length > 0 && isListItemStart(block.segments[0].text);
              return (
                <div key={firstSegId}>
                  {showPageMarker && (
                    <div className="flex items-center gap-3 my-6 select-none">
                      <div className="h-px flex-1 bg-[#EAE3D7]" />
                      <span className="text-[11px] font-mono tabular-nums text-[#8C8478]">
                        Trang {blockPage} / {book.totalPages}
                      </span>
                      <div className="h-px flex-1 bg-[#EAE3D7]" />
                    </div>
                  )}
                  <p
                    className={`font-serif ${proseSizeClass} text-[#26221E] text-justify ${
                      isListBlock ? "pl-5 sm:pl-7 indent-0" : "indent-7 sm:indent-9"
                    }`}
                  >
                    {block.segments.map((seg, sIdx) => {
                      const isActive = seg.index === currentSegmentIndex;
                      const displayText = collapseSpacedLetters(seg.text);

                      return (
                        <span key={seg.id}>
                          {sIdx > 0 ? " " : null}
                          <span
                            ref={(el) => {
                              if (el) segmentRefs.current.set(seg.index, el);
                              else segmentRefs.current.delete(seg.index);
                            }}
                            role="button"
                            tabIndex={0}
                            onClick={() => onPlaySegment(seg.index)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                onPlaySegment(seg.index);
                              }
                            }}
                            className={`box-decoration-clone rounded-[3px] px-0.5 py-0.5 transition-colors duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1B4332] ${
                              isActive
                                ? "bg-[#FEF3B7] text-[#1C1917]"
                                : "hover:bg-[#F4EEE0]"
                            }`}
                          >
                            {displayText}
                          </span>
                        </span>
                      );
                    })}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </article>
    </div>
  );
}
