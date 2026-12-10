import { useState } from "react";
import type { DragEvent } from "react";
import {
  AlertCircle,
  BookOpen,
  FileText,
  Headphones,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";
import type { BookItem, VoiceGender } from "../types";
import { HERO_DESK_IMAGE } from "../data/sampleBooks";

interface LibraryViewProps {
  books: BookItem[];
  activeBookId: string | null;
  isPlaying: boolean;
  voice: VoiceGender;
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
    <div className="w-full h-full bg-[#EFEAE0] flex flex-col justify-between p-6 text-[#1C1917]">
      <span className="text-xs tracking-wider text-[#57534E] font-sans">
        {book.isSample ? "Tuyển tập văn học" : "Bản in PDF"}
      </span>
      <div>
        <h4 className="font-serif text-xl font-semibold leading-snug line-clamp-4">
          {book.title}
        </h4>
        <p className="mt-2 text-xs text-[#57534E]">{book.author}</p>
      </div>
      <div className="h-px w-10 bg-[#1B4332]/40" />
    </div>
  );
}

export function LibraryView({
  books,
  activeBookId,
  isPlaying,
  voice,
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
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const importedCount = books.filter((b) => !b.isSample).length;
  const filteredBooks = books.filter((book) => {
    if (filter === "imported") return !book.isSample;
    if (filter === "sample") return book.isSample;
    return true;
  });

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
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
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-14 space-y-14">
      {/* Editorial Split Hero + PDF Dropzone */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-between space-y-8">
          <div className="space-y-4">
            <p className="text-xs font-medium tracking-wide text-[#57534E]">
              Phòng nghe sách nói từ tệp PDF · Giọng đọc nam và nữ tự nhiên
            </p>
            <h1 className="font-serif text-3xl sm:text-4xl lg:text-[2.95rem] font-medium leading-[1.15] tracking-tight text-[#1C1917] max-w-2xl">
              Mở trang sách PDF, thả lỏng đôi mắt và lắng nghe câu chuyện cất lời.
            </h1>
            <p className="text-base text-[#57534E] leading-relaxed max-w-xl">
              Tải lên bất kỳ cuốn sách, giáo trình hay tài liệu PDF nào của bạn.
              Chuyển đổi mượt mà giữa giọng nam Nam Minh trầm ấm, rõ chữ và
              giọng nữ Hoài My truyền cảm, cùng tốc độ đọc tùy chỉnh tự nhiên.
            </p>
          </div>

          {/* Interactive PDF Import Dropzone */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`rounded-2xl border border-dashed p-6 sm:p-8 transition-colors duration-150 ${
              isDragging
                ? "border-[#1B4332] bg-[#E8F0EC]/70"
                : "border-[#CFC6B6] bg-white hover:border-[#1B4332]/60"
            }`}
          >
            {isImporting ? (
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                <div className="w-11 h-11 rounded-xl bg-[#E8F0EC] text-[#1B4332] flex items-center justify-center shrink-0">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-[#1C1917]">
                    Đang trích xuất văn bản và tạo bìa sách từ tệp PDF...
                  </p>
                  {importProgress && (
                    <p className="mt-1 text-sm text-[#57534E] font-mono tabular-nums">
                      Trang {importProgress.current} / {importProgress.total}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
                <div className="flex items-start gap-4">
                  <div className="w-11 h-11 rounded-xl bg-[#F1ECE2] text-[#1B4332] flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="font-medium text-[#1C1917]">
                      Kéo thả tệp sách PDF vào đây
                    </p>
                    <p className="mt-1 text-sm text-[#57534E]">
                      Hỗ trợ tiếng Việt có dấu · Lưu cục bộ ngay trên trình duyệt
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onTriggerFilePicker}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-[#F9F7F2] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4332]"
                >
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>Chọn tệp PDF</span>
                </button>
              </div>
            )}

            {importError && (
              <div className="mt-4 pt-4 border-t border-[#E4DDD0] flex items-start justify-between gap-3 text-sm text-[#7F1D1D]">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{importError}</span>
                </div>
                <button
                  type="button"
                  onClick={onClearImportError}
                  className="text-xs underline shrink-0 cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Hero Editorial Photograph */}
        <figure className="lg:col-span-5 flex flex-col">
          <div className="flex-1 min-h-[280px] lg:min-h-0 rounded-2xl overflow-hidden border border-[#E4DDD0] bg-[#EFEAE0]">
            {!heroImgFailed ? (
              <img
                src={HERO_DESK_IMAGE}
                alt="Cuốn sách giấy mở rộng bên tai nghe phòng thu và tách trà trên bàn gỗ sồi"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full lg:h-full object-cover"
              />
            ) : (
              <div className="w-full h-full min-h-[280px] flex flex-col items-center justify-center p-8 text-center text-[#57534E]">
                <Headphones className="w-10 h-10 text-[#1B4332] mb-3" />
                <p className="font-serif text-lg text-[#1C1917]">
                  Không gian nghe sách tĩnh lặng
                </p>
              </div>
            )}
          </div>
          <figcaption className="mt-2.5 text-xs font-serif italic text-[#57534E]">
            Giọng đọc đang chọn:{" "}
            {voice === "male"
              ? "Nam Minh (Giọng Nam trầm ấm, rõ chữ)"
              : "Hoài My (Giọng Nữ truyền cảm)"}
          </figcaption>
        </figure>
      </section>

      {/* Hairline Editorial Rule */}
      <hr className="border-[#E4DDD0]" />

      {/* Bookshelf Section */}
      <section aria-labelledby="shelf-heading" className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2
              id="shelf-heading"
              className="font-serif text-2xl sm:text-3xl font-medium text-[#1C1917]"
            >
              Kệ sách của bạn
            </h2>
            <p className="mt-1 text-sm text-[#57534E] font-sans tabular-nums">
              {books.length} cuốn sẵn sàng · {importedCount} tệp PDF đã nhập
            </p>
          </div>

          {/* Interactive filter segmented buttons */}
          <div
            role="group"
            aria-label="Lọc kệ sách"
            className="inline-flex items-center p-1 bg-[#F1ECE2] rounded-lg border border-[#E4DDD0] self-start sm:self-auto"
          >
            {(
              [
                { id: "all", label: "Tất cả" },
                { id: "imported", label: "Sách PDF của tôi" },
                { id: "sample", label: "Tuyển tập mẫu" },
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

        {filteredBooks.length === 0 ? (
          <div className="rounded-2xl border border-[#E4DDD0] bg-white p-12 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-[#F1ECE2] text-[#1B4332] mx-auto flex items-center justify-center">
              <BookOpen className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-serif text-xl font-medium text-[#1C1917]">
                Chưa có tệp PDF nào được nhập
              </h3>
              <p className="text-sm text-[#57534E] max-w-md mx-auto">
                Hãy tải lên một cuốn sách định dạng PDF từ máy của bạn để bắt đầu
                nghe với giọng đọc tự nhiên.
              </p>
            </div>
            <button
              type="button"
              onClick={onTriggerFilePicker}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#F9F7F2] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Nhập sách PDF ngay</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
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
                  {/* 3:4 Cover Showcase */}
                  <button
                    type="button"
                    onClick={() => onOpenBook(book.id, false)}
                    className="relative aspect-[4/3] sm:aspect-[4/3] w-full bg-[#EFEAE0] overflow-hidden text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#1B4332]"
                  >
                    <CoverVisual book={book} />
                  </button>

                  {/* Editorial Card Body — zero pill badges */}
                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <p className="text-xs text-[#57534E] flex items-center gap-1.5">
                        <span>{book.isSample ? "Tuyển tập mẫu" : "Sách PDF"}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {book.totalPages} trang
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          ~{book.estimatedMinutes} phút
                        </span>
                      </p>

                      <button
                        type="button"
                        onClick={() => onOpenBook(book.id, false)}
                        className="block text-left cursor-pointer"
                      >
                        <h3 className="font-serif text-xl font-medium text-[#1C1917] group-hover:text-[#1B4332] transition-colors line-clamp-2">
                          {book.title}
                        </h3>
                      </button>

                      <p className="text-sm text-[#57534E]">{book.author}</p>
                    </div>

                    {/* Progress bar (if listener has already started) */}
                    {hasProgress && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-xs text-[#57534E] font-mono tabular-nums">
                          <span>Tiến độ đọc</span>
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

                    {/* Action row */}
                    <div className="pt-3 border-t border-[#F1ECE2] flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenBook(book.id, true)}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#1B4332] hover:bg-[#143326] text-[#F9F7F2] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Headphones className="w-4 h-4" aria-hidden="true" />
                        <span>
                          {isActive && isPlaying
                            ? "Đang phát"
                            : hasProgress
                              ? "Nghe tiếp"
                              : "Nghe sách"}
                        </span>
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenBook(book.id, false)}
                          className="px-3 py-2 text-xs font-medium text-[#57534E] hover:text-[#1C1917] rounded-lg hover:bg-[#F9F7F2] transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Mở trang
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
                              Xác nhận xóa
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(book.id)}
                              aria-label={`Xóa sách ${book.title}`}
                              title="Xóa khỏi thư viện"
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
      </section>
    </div>
  );
}
