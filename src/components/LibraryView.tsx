import { useState } from "react";
import type { DragEvent } from "react";
import {
  AlertCircle,
  BookOpen,
  Headphones,
  Loader2,
  Trash2,
} from "lucide-react";
import type { BookItem } from "../types";

interface LibraryViewProps {
  books: BookItem[];
  activeBookId: string | null;
  isPlaying: boolean;
  isImporting: boolean;
  importProgress: { current: number; total: number } | null;
  importError: string | null;
  onImportPdfFile: (file: File) => void;
  onTriggerFilePicker: () => void;
  onOpenBook: (bookId: string, autoPlay?: boolean) => void;
  onDeleteBook: (bookId: string) => void;
  onClearImportError: () => void;
}

type ShelfFilter = "all" | "imported" | "sample";

function CoverVisual({ book }: { book: BookItem }) {
  const [imgFailed, setImgFailed] = useState(false);

  if (book.coverUrl && !imgFailed) {
    return (
      <img
        src={book.coverUrl}
        alt={`Bìa sách ${book.title}`}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
      />
    );
  }

  return (
    <div className="w-full h-full bg-[#EFEAE0] flex flex-col justify-between p-5 text-[#1C1917]">
      <span className="text-[11px] text-[#57534E]">
        {book.isSample ? "Mẫu" : "PDF"}
      </span>
      <div>
        <h4 className="font-serif text-lg font-semibold leading-snug line-clamp-3">
          {book.title}
        </h4>
        <p className="mt-1 text-xs text-[#57534E] truncate">{book.author}</p>
      </div>
      <div className="h-px w-8 bg-[#1B4332]/40" />
    </div>
  );
}

export function LibraryView({
  books,
  activeBookId,
  isPlaying,
  isImporting,
  importProgress,
  importError,
  onImportPdfFile,
  onTriggerFilePicker,
  onOpenBook,
  onDeleteBook,
  onClearImportError,
}: LibraryViewProps) {
  const [filter, setFilter] = useState<ShelfFilter>("all");
  const [isDragging, setIsDragging] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredBooks = books.filter((book) => {
    if (filter === "imported") return !book.isSample;
    if (filter === "sample") return book.isSample;
    return true;
  });

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget === e.target) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onImportPdfFile(file);
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 transition-colors ${
        isDragging ? "ring-2 ring-[#1B4332]/30 ring-inset rounded-2xl" : ""
      }`}
    >
      {/* Transient import progress or error bar */}
      {isImporting && (
        <div className="rounded-xl border border-[#E4DDD0] bg-white px-4 py-3 flex items-center gap-3">
          <Loader2 className="w-4 h-4 text-[#1B4332] animate-spin shrink-0" />
          <span className="text-sm text-[#1C1917]">Đang nhập sách PDF...</span>
          {importProgress && (
            <span className="ml-auto text-xs font-mono tabular-nums text-[#57534E]">
              {importProgress.current} / {importProgress.total} trang
            </span>
          )}
        </div>
      )}

      {importError && (
        <div className="rounded-xl border border-[#E6C7BA] bg-[#FDF4F0] px-4 py-3 flex items-center justify-between gap-3 text-sm text-[#7F1D1D]">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{importError}</span>
          </div>
          <button
            type="button"
            onClick={onClearImportError}
            className="text-xs font-medium underline shrink-0 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Clean Shelf Header & Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="font-serif text-xl sm:text-2xl font-medium text-[#1C1917]">
            Thư viện
          </h1>
          <span className="text-xs font-mono tabular-nums text-[#78716C]">
            {filteredBooks.length} cuốn
          </span>
        </div>

        <div
          role="group"
          aria-label="Lọc sách"
          className="inline-flex items-center p-0.5 bg-[#F1ECE2] rounded-lg border border-[#E4DDD0]"
        >
          {(
            [
              { id: "all", label: "Tất cả" },
              { id: "imported", label: "PDF của tôi" },
              { id: "sample", label: "Sách mẫu" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                filter === tab.id
                  ? "bg-white text-[#1C1917] shadow-xs"
                  : "text-[#57534E] hover:text-[#1C1917]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Book Grid */}
      {filteredBooks.length === 0 ? (
        <div className="rounded-2xl border border-[#E4DDD0] bg-white py-12 px-6 text-center space-y-3">
          <BookOpen className="w-7 h-7 text-[#1B4332] mx-auto" />
          <p className="text-sm text-[#57534E]">Chưa có sách PDF nào.</p>
          <button
            type="button"
            onClick={onTriggerFilePicker}
            className="px-4 py-2 text-xs font-medium text-[#F9F7F2] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer"
          >
            Nhập sách PDF
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {filteredBooks.map((book) => {
            const isActive = book.id === activeBookId;
            const progressPct =
              book.segments.length > 0
                ? Math.round(
                    ((book.lastSegmentIndex + 1) / book.segments.length) * 100,
                  )
                : 0;
            const hasProgress = book.lastSegmentIndex > 0;

            return (
              <article
                key={book.id}
                className="group flex flex-col bg-white rounded-2xl border border-[#E4DDD0] overflow-hidden transition-colors hover:border-[#C5BBA8]"
              >
                <button
                  type="button"
                  onClick={() => onOpenBook(book.id, false)}
                  className="relative aspect-[16/10] w-full bg-[#EFEAE0] overflow-hidden text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#1B4332]"
                >
                  <CoverVisual book={book} />
                </button>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs text-[#78716C] flex items-center gap-1.5 font-mono tabular-nums">
                      <span>{book.totalPages} trang</span>
                      <span aria-hidden="true">·</span>
                      <span>~{book.estimatedMinutes} phút</span>
                    </p>

                    <button
                      type="button"
                      onClick={() => onOpenBook(book.id, false)}
                      className="block text-left cursor-pointer"
                    >
                      <h2 className="font-serif text-lg font-medium text-[#1C1917] group-hover:text-[#1B4332] transition-colors line-clamp-2">
                        {book.title}
                      </h2>
                    </button>

                    <p className="text-xs text-[#57534E] truncate">
                      {book.author}
                    </p>
                  </div>

                  {hasProgress && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-[#78716C] font-mono tabular-nums">
                        <span>Đã nghe</span>
                        <span>{progressPct}%</span>
                      </div>
                      <div className="h-1 bg-[#EFE9DC] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#1B4332]"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="pt-2.5 border-t border-[#F1ECE2] flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenBook(book.id, true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1B4332] hover:bg-[#143326] text-[#F9F7F2] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Headphones className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {isActive && isPlaying
                          ? "Đang phát"
                          : hasProgress
                            ? "Nghe tiếp"
                            : "Nghe"}
                      </span>
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenBook(book.id, false)}
                        className="px-3 py-2 text-xs font-medium text-[#57534E] hover:text-[#1C1917] rounded-lg hover:bg-[#F9F7F2] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Đọc
                      </button>

                      {!book.isSample &&
                        (confirmDeleteId === book.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteBook(book.id);
                              setConfirmDeleteId(null);
                            }}
                            onMouseLeave={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1.5 text-xs font-medium text-white bg-[#991B1B] rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            Xóa?
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(book.id)}
                            aria-label={`Xóa ${book.title}`}
                            className="p-2 text-[#78716C] hover:text-[#991B1B] hover:bg-[#FDF2F2] rounded-lg transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        ))}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
