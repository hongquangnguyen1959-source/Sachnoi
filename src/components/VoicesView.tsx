import { useEffect, useState } from "react";
import { Check, Clock, Loader2, Square, Volume2 } from "lucide-react";
import type { ReadingStyle, VoiceEngine, VoiceGender } from "../types";
import {
  READING_STYLES,
  SPEED_PRESETS,
  VOICE_PROFILES,
} from "../data/sampleBooks";
import {
  subscribeDeviceVoices,
  type DeviceVoiceOption,
} from "../services/browserSpeechService";

interface VoicesViewProps {
  engine: VoiceEngine;
  voice: VoiceGender;
  style: ReadingStyle;
  playbackRate: number;
  sleepRemainingSec: number | null;
  auditioningVoice: VoiceGender | null;
  deviceFemaleVoiceURI?: string;
  deviceMaleVoiceURI?: string;
  onChangeEngine: (engine: VoiceEngine) => void;
  onChangeVoice: (voice: VoiceGender) => void;
  onChangeStyle: (style: ReadingStyle) => void;
  onChangeSpeed: (rate: number) => void;
  onSetSleepMinutes: (minutes: number | null) => void;
  onChangeDeviceVoiceURI: (gender: VoiceGender, voiceURI?: string) => void;
  onAuditionVoice: (
    voice: VoiceGender,
    style: ReadingStyle,
    text: string,
  ) => Promise<void>;
  onStopAudition: () => void;
}

function formatCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function VoicesView({
  engine,
  voice,
  style,
  playbackRate,
  sleepRemainingSec,
  auditioningVoice,
  deviceFemaleVoiceURI,
  deviceMaleVoiceURI,
  onChangeEngine,
  onChangeVoice,
  onChangeStyle,
  onChangeSpeed,
  onSetSleepMinutes,
  onChangeDeviceVoiceURI,
  onAuditionVoice,
  onStopAudition,
}: VoicesViewProps) {
  const [customText, setCustomText] = useState(
    "Một cuốn sách hay giống như một người bạn điềm tĩnh, luôn sẵn sàng trò chuyện cùng bạn.",
  );
  const [loadingVoice, setLoadingVoice] = useState<VoiceGender | null>(null);
  const [deviceVoices, setDeviceVoices] = useState<DeviceVoiceOption[]>([]);

  useEffect(() => {
    return subscribeDeviceVoices(setDeviceVoices);
  }, []);

  const handleTest = async (targetVoice: VoiceGender, textToSpeak: string) => {
    if (auditioningVoice === targetVoice) {
      onStopAudition();
      return;
    }
    setLoadingVoice(targetVoice);
    try {
      await onAuditionVoice(targetVoice, style, textToSpeak);
    } finally {
      setLoadingVoice(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Primary Panel: Giọng đọc tự nhiên (moved cleanly from ReaderView + unified) */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-[#E4DDD0] p-5 sm:p-6 space-y-5">
          <h1 className="font-serif text-xl font-medium text-[#1C1917]">
            Giọng đọc tự nhiên
          </h1>

          {/* Engine Toggle */}
          <div
            role="group"
            aria-label="Nguồn giọng đọc"
            className="grid grid-cols-2 gap-1 p-1 bg-[#F1ECE2] rounded-lg border border-[#E4DDD0]"
          >
            <button
              type="button"
              onClick={() => onChangeEngine("neural")}
              className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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
              className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                engine === "device"
                  ? "bg-white text-[#1B4332] shadow-xs"
                  : "text-[#57534E] hover:text-[#1C1917]"
              }`}
            >
              Thiết bị (Offline)
            </button>
          </div>

          {/* 2 Voice Cards: Male & Female */}
          <div className="space-y-2.5">
            {VOICE_PROFILES.map((profile) => {
              const selected = voice === profile.id;
              const isAuditioning = auditioningVoice === profile.id;
              const isLoading = loadingVoice === profile.id;

              return (
                <div
                  key={profile.id}
                  className={`rounded-xl border p-4 transition-colors space-y-3 ${
                    selected
                      ? "border-[#1B4332] bg-[#F5F9F7]"
                      : "border-[#E4DDD0] bg-[#FAF8F4] hover:border-[#CFC6B6]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onChangeVoice(profile.id)}
                      className="text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-serif text-base font-semibold text-[#1C1917]">
                          {profile.name}
                        </span>
                        <span className="text-xs text-[#57534E]">
                          · {profile.genderLabel}
                        </span>
                        {selected && (
                          <Check className="w-3.5 h-3.5 text-[#1B4332] shrink-0" />
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#57534E]">
                        {profile.timbre}
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => handleTest(profile.id, profile.sampleText)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E4DDD0] bg-white hover:border-[#1B4332]/50 text-[#1C1917] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {isLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1B4332]" />
                      ) : isAuditioning ? (
                        <Square className="w-3 h-3 fill-current text-[#1B4332]" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 text-[#1B4332]" />
                      )}
                      <span>{isAuditioning ? "Dừng" : "Nghe thử"}</span>
                    </button>
                  </div>

                  {engine === "device" && deviceVoices.length > 1 && (
                    <select
                      aria-label={`Chọn giọng thiết bị cho ${profile.name}`}
                      value={
                        (profile.id === "female"
                          ? deviceFemaleVoiceURI
                          : deviceMaleVoiceURI) ?? ""
                      }
                      onChange={(e) =>
                        onChangeDeviceVoiceURI(
                          profile.id,
                          e.target.value || undefined,
                        )
                      }
                      className="w-full rounded-lg border border-[#DFD7C8] bg-white px-3 py-1.5 text-xs text-[#1C1917] focus:outline-none focus:border-[#1B4332]"
                    >
                      <option value="">Tự động</option>
                      {deviceVoices.map((dv) => (
                        <option key={dv.voiceURI} value={dv.voiceURI}>
                          {dv.displayName}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>

          {/* Reading Style */}
          <div className="pt-4 border-t border-[#F1ECE2] space-y-2.5">
            <p className="text-xs font-medium text-[#57534E]">Sắc thái đọc</p>
            <div className="grid grid-cols-3 gap-2">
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

        {/* Secondary Column: Speed & Sleep Timer */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white rounded-2xl border border-[#E4DDD0] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg font-medium text-[#1C1917]">
                Tốc độ đọc
              </h2>
              <span className="font-mono text-base font-semibold tabular-nums text-[#1B4332]">
                {playbackRate.toFixed(2)}x
              </span>
            </div>

            <div className="space-y-1.5">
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
                <span>0.6x</span>
                <span>1.0x</span>
                <span>2.0x</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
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

          <section className="bg-white rounded-2xl border border-[#E4DDD0] p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="inline-flex items-center gap-1.5 font-serif text-lg font-medium text-[#1C1917]">
                <Clock className="w-4 h-4 text-[#57534E]" />
                <span>Hẹn giờ tắt</span>
              </h2>
              {sleepRemainingSec !== null && (
                <span className="text-xs font-mono tabular-nums text-[#1B4332] font-medium">
                  {formatCountdown(sleepRemainingSec)}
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
          </section>
        </div>
      </div>

      {/* Compact Custom Text Test */}
      <section className="bg-white rounded-2xl border border-[#E4DDD0] p-5 sm:p-6 space-y-3">
        <h2 className="font-serif text-base font-medium text-[#1C1917]">
          Nghe thử đoạn văn
        </h2>

        <textarea
          rows={2}
          maxLength={450}
          value={customText}
          onChange={(e) => setCustomText(e.target.value)}
          placeholder="Nhập câu bất kỳ để nghe thử..."
          className="w-full rounded-xl border border-[#DFD7C8] bg-[#FAF8F4] px-3.5 py-2.5 font-serif text-sm sm:text-base text-[#1C1917] focus:outline-none focus:border-[#1B4332] resize-none"
        />

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={!customText.trim() || loadingVoice !== null}
            onClick={() => handleTest("male", customText.trim())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1B4332] hover:bg-[#143326] text-[#F9F7F2] disabled:opacity-50 cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Thử giọng Nam</span>
          </button>
          <button
            type="button"
            disabled={!customText.trim() || loadingVoice !== null}
            onClick={() => handleTest("female", customText.trim())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E4DDD0] bg-[#FAF8F4] hover:border-[#1B4332] text-[#1C1917] disabled:opacity-50 cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5 text-[#1B4332]" />
            <span>Thử giọng Nữ</span>
          </button>
        </div>
      </section>
    </div>
  );
}
