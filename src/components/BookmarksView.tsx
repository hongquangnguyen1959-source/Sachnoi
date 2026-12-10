import { Bookmark, Headphones, Trash2 } from "lucide-react";
import type { BookmarkItem } from "../types";

interface BookmarksViewProps {
  bookmarks: BookmarkItem[];
  onJumpToBookmark: (bookId: string, segmentIndex: number) => void;
  onDeleteBookmark: (bookmarkId: string) => void;
}

function formatDate(ts: number): string {
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(ts));
}

export function BookmarksView({
  bookmarks,
  onJumpToBookmark,
  onDeleteBookmark,
}: BookmarksViewProps) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-14 space-y-8">
      <header className="space-y-2 pb-6 border-b border-[#E4DDD0]">
        <p className="text-xs font-medium text-[#57534E] font-mono tabular-nums">
          {bookmarks.length} đoạn trích đã lưu
        </p>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium text-[#1C1917]">
          Dấu trang & Trích dẫn
        </h1>
        <p className="text-sm text-[#57534E]">
          Những đoạn văn bạn đánh dấu trong lúc nghe sách sẽ được lưu lại tại đây để mở nghe lại bất cứ lúc nào.
        </p>
      </header>

      {bookmarks.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E4DDD0] p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-[#F1ECE2] text-[#1B4332] mx-auto flex items-center justify-center">
            <Bookmark className="w-5 h-5" />
          </div>
          <h2 className="font-serif text-xl font-medium text-[#1C1917]">
            Chưa có dấu trang nào
          </h2>
          <p className="text-sm text-[#57534E] max-w-md mx-auto">
            Khi đang nghe sách trong Phòng đọc, nhấn nút Đánh dấu bên dưới bất kỳ đoạn văn yêu thích nào để lưu lại.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#E4DDD0] bg-white rounded-2xl border border-[#E4DDD0]">
          {bookmarks.map((item) => (
            <article key={item.id} className="p-6 sm:p-8 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#57534E]">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-[#1C1917]">
                    {item.bookTitle}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Trang {item.pageNumber}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {formatDate(item.createdAt)}
                  </span>
                </div>
              </div>

              <blockquote className="font-serif text-lg sm:text-xl italic text-[#1C1917] leading-relaxed">
                “{item.excerpt}”
              </blockquote>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() =>
                    onJumpToBookmark(item.bookId, item.segmentIndex)
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] hover:bg-[#143326] text-[#F9F7F2] transition-colors cursor-pointer"
                >
                  <Headphones className="w-3.5 h-3.5" />
                  <span>Mở và nghe từ đoạn này</span>
                </button>

                <button
                  type="button"
                  onClick={() => onDeleteBookmark(item.id)}
                  aria-label="Xóa dấu trang"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-[#78716C] hover:text-[#991B1B] hover:bg-[#FDF2F2] rounded-lg transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
