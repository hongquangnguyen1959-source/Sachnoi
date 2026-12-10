import { useState } from "react";
import {
  AlertCircle,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { BookItem, VoiceGender } from "../types";
import { SPEED_PRESETS } from "../data/sampleBooks";

interface AudioPlayerBarProps {
  book: BookItem | null;
  currentSegmentIndex: number;
  isPlaying: boolean;
  isLoadingAudio: boolean;
  currentTime: number;
  duration: number;
  voice: VoiceGender;
  playbackRate: number;
  volume: number;
  error: string | null;
  errorCode: string | null;
  onTogglePlay: () => void;
  onPrevSegment: () => void;
  onNextSegment: () => void;
  onSeekBy: (delta: number) => void;
  onSeekTo: (seconds: number) => void;
  onChangeVoice: (voice: VoiceGender) => void;
  onChangeSpeed: (rate: number) => void;
  onChangeVolume: (vol: number) => void;
  onOpenReader: () => void;
  onRetry: () => void;
  onClearError: () => void;
  onSwitchToDeviceEngine: () => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function AudioPlayerBar({
  book,
  currentSegmentIndex,
  isPlaying,
  isLoadingAudio,
  currentTime,
  duration,
  voice,
  playbackRate,
  volume,
  error,
  errorCode,
  onTogglePlay,
  onPrevSegment,
  onNextSegment,
  onSeekBy,
  onSeekTo,
  onChangeVoice,
  onChangeSpeed,
  onChangeVolume,
  onOpenReader,
  onRetry,
  onClearError,
  onSwitchToDeviceEngine,
}: AudioPlayerBarProps) {
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);

  if (!book) return null;

  const currentSegment = book.segments[currentSegmentIndex];
  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="fixed bottom-0 inset-x-0 z-40">
      {/* Error feedback banner (only rendered when an error occurs) */}
      {error && (
        <div className="bg-[#FDF4F0] border-t border-[#E6C7BA] text-[#7C2D12] px-4 py-3">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <AlertCircle className="w-4 h-4 mt-0.5 sm:mt-0 shrink-0" aria-hidden="true" />
              <p className="leading-snug">{error}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
              {errorCode && errorCode !== "DEVICE_ERROR" && (
                <button
                  type="button"
                  onClick={onSwitchToDeviceEngine}
                  className="px-3 py-1.5 text-xs font-medium bg-[#1B4332] text-[#F9F7F2] rounded-md hover:bg-[#143326] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Dùng giọng thiết bị
                </button>
              )}
              <button
                type="button"
                onClick={onRetry}
                className="px-3 py-1.5 text-xs font-medium border border-[#7C2D12]/30 text-[#7C2D12] rounded-md hover:bg-[#7C2D12]/10 transition-colors cursor-pointer whitespace-nowrap"
              >
                Thử lại
              </button>
              <button
                type="button"
                onClick={onClearError}
                aria-label="Đóng thông báo lỗi"
                className="p-1 text-[#7C2D12] hover:bg-[#7C2D12]/10 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main compact player dock */}
      <div className="bg-[#FFFFFF]/96 backdrop-blur-md border-t border-[#E4DDD0] shadow-[0_-4px_24px_rgba(28,25,23,0.06)]">
        {/* Thin top progress rail */}
        <div className="relative h-1 w-full bg-[#EBE4D6]">
          <div
            className="h-full bg-[#1B4332] transition-[width] duration-150"
            style={{ width: `${progressPercent}%` }}
          />
          <input
            type="range"
            aria-label="Tiến độ đoạn đọc hiện tại"
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(currentTime, duration || 1)}
            onChange={(e) => onSeekTo(Number(e.target.value))}
            className="absolute -top-2 inset-x-0 w-full h-5 opacity-0 cursor-pointer"
          />
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 sm:py-3">
          {/* Mobile top info strip: full book title + unclipped page counter */}
          <button
            type="button"
            onClick={onOpenReader}
            className="sm:hidden w-full flex items-center justify-between gap-3 pb-2 mb-2 border-b border-[#F1ECE2] text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1B4332] rounded"
          >
            <span className="font-serif text-sm font-semibold text-[#1C1917] truncate min-w-0 flex-1">
              {book.title}
            </span>
            <span className="text-xs font-mono font-semibold tabular-nums text-[#1B4332] shrink-0 whitespace-nowrap">
              Trang {currentSegment?.pageNumber ?? 1} / {book.totalPages}
            </span>
          </button>

          <div className="flex items-center justify-between gap-3 sm:gap-4">
            {/* Desktop Left: Active book info with full page counter */}
            <button
              type="button"
              onClick={onOpenReader}
              className="hidden sm:flex items-center gap-3 min-w-0 max-w-[300px] text-left group cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1B4332] rounded-md"
            >
              <div className="w-10 h-13 rounded bg-[#F1ECE2] border border-[#E4DDD0] overflow-hidden shrink-0">
                {book.coverUrl ? (
                  <img
                    src={book.coverUrl}
                    alt={`Bìa sách ${book.title}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center font-serif text-xs font-semibold text-[#1B4332]">
                    {book.title.slice(0, 2).toUpperCase()}
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <p className="font-serif text-sm font-semibold text-[#1C1917] group-hover:text-[#1B4332] transition-colors truncate">
                  {book.title}
                </p>
                <p className="text-xs text-[#57534E] font-mono tabular-nums whitespace-nowrap">
                  <span className="font-semibold text-[#1B4332]">
                    Trang {currentSegment?.pageNumber ?? 1} / {book.totalPages}
                  </span>
                  <span className="hidden md:inline text-[#78716C]">
                    {" "}
                    · Đoạn {currentSegmentIndex + 1}/{book.segments.length}
                  </span>
                </p>
              </div>
            </button>

            {/* Center (or Left on mobile): Transport controls */}
            <div className="flex items-center gap-1.5 sm:gap-2.5">
              <button
                type="button"
                onClick={onPrevSegment}
                disabled={currentSegmentIndex === 0}
                aria-label="Đoạn trước"
                title="Đoạn trước"
                className="w-9 h-9 sm:w-10 sm:h-10 inline-flex items-center justify-center rounded-full text-[#44403C] hover:bg-[#F1ECE2] disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer"
              >
                <SkipBack className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => onSeekBy(-10)}
                aria-label="Lùi 10 giây"
                title="Lùi 10 giây"
                className="hidden sm:inline-flex w-9 h-9 items-center justify-center rounded-full text-[#44403C] hover:bg-[#F1ECE2] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? "Tạm dừng" : "Phát sách nói"}
                className="w-11 h-11 inline-flex items-center justify-center rounded-full bg-[#1B4332] hover:bg-[#143326] text-[#F9F7F2] transition-transform duration-150 active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4332]"
              >
                {isLoadingAudio ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => onSeekBy(10)}
                aria-label="Tiến 10 giây"
                title="Tiến 10 giây"
                className="hidden sm:inline-flex w-9 h-9 items-center justify-center rounded-full text-[#44403C] hover:bg-[#F1ECE2] transition-colors cursor-pointer"
              >
                <RotateCw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onNextSegment}
                disabled={currentSegmentIndex >= book.segments.length - 1}
                aria-label="Đoạn tiếp theo"
                title="Đoạn tiếp theo"
                className="w-9 h-9 sm:w-10 sm:h-10 inline-flex items-center justify-center rounded-full text-[#44403C] hover:bg-[#F1ECE2] disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
              </button>

              <span className="hidden lg:inline-block ml-2 text-xs font-mono tabular-nums text-[#57534E] min-w-[78px]">
                {formatTime(currentTime)} / {formatTime(duration)}
              </span>
            </div>

            {/* Right: Voice toggle, speed control, volume */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              {/* Voice segmented toggle (Male / Female) */}
              <div
                role="group"
                aria-label="Chọn giọng đọc"
                className="hidden sm:inline-flex items-center p-0.5 bg-[#F1ECE2] rounded-lg border border-[#E4DDD0]"
              >
                <button
                  type="button"
                  onClick={() => onChangeVoice("male")}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    voice === "male"
                      ? "bg-white text-[#1B4332] shadow-xs"
                      : "text-[#57534E] hover:text-[#1C1917]"
                  }`}
                >
                  Nam · Nam Minh
                </button>
                <button
                  type="button"
                  onClick={() => onChangeVoice("female")}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    voice === "female"
                      ? "bg-white text-[#1B4332] shadow-xs"
                      : "text-[#57534E] hover:text-[#1C1917]"
                  }`}
                >
                  Nữ · Hoài My
                </button>
              </div>

              {/* Mobile compact voice switch */}
              <button
                type="button"
                onClick={() => onChangeVoice(voice === "female" ? "male" : "female")}
                className="sm:hidden px-3 py-1.5 text-xs font-medium rounded-lg bg-[#F1ECE2] text-[#1C1917] whitespace-nowrap cursor-pointer"
              >
                {voice === "female" ? "Giọng Nữ" : "Giọng Nam"}
              </button>

              {/* Speed selector popover */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setSpeedMenuOpen((prev) => !prev)}
                  aria-expanded={speedMenuOpen}
                  aria-label="Chỉnh tốc độ đọc"
                  className="px-2.5 py-1.5 text-xs font-mono font-medium tabular-nums rounded-lg border border-[#E4DDD0] bg-white hover:bg-[#F9F7F2] text-[#1C1917] whitespace-nowrap cursor-pointer"
                >
                  {playbackRate.toFixed(2).replace(/\.00$/, ".0")}x
                </button>

              {speedMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-10"
                    onClick={() => setSpeedMenuOpen(false)}
                  />
                  <div className="absolute right-0 bottom-12 z-20 w-64 p-4 bg-white border border-[#E4DDD0] rounded-xl shadow-lg">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-medium text-[#57534E]">
                        Tốc độ giọng đọc
                      </span>
                      <span className="text-sm font-mono font-semibold tabular-nums text-[#1B4332]">
                        {playbackRate.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={2.0}
                      step={0.05}
                      value={playbackRate}
                      onChange={(e) => onChangeSpeed(Number(e.target.value))}
                      className="editorial-range w-full mb-3"
                    />
                    <div className="grid grid-cols-3 gap-1.5">
                      {SPEED_PRESETS.map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => {
                            onChangeSpeed(rate);
                            setSpeedMenuOpen(false);
                          }}
                          className={`py-1.5 text-xs font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                            Math.abs(playbackRate - rate) < 0.02
                              ? "bg-[#1B4332] text-white border-[#1B4332]"
                              : "bg-[#F9F7F2] text-[#44403C] border-[#E4DDD0] hover:border-[#1B4332]/40"
                          }`}
                        >
                          {rate}x
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Volume slider (desktop) */}
            <div className="hidden xl:flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChangeVolume(volume > 0 ? 0 : 1)}
                aria-label={volume > 0 ? "Tắt tiếng" : "Bật tiếng"}
                className="p-1.5 text-[#57534E] hover:text-[#1C1917] cursor-pointer"
              >
                {volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                aria-label="Âm lượng"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => onChangeVolume(Number(e.target.value))}
                className="editorial-range w-20"
              />
            </div>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
