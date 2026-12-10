import { useEffect, useState } from "react";
import { Check, Headphones, Loader2, Square, Volume2 } from "lucide-react";
import type { ReadingStyle, VoiceEngine, VoiceGender } from "../types";
import {
  READING_STYLES,
  SPEED_PRESETS,
  STUDIO_MIC_IMAGE,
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
  auditioningVoice: VoiceGender | null;
  deviceFemaleVoiceURI?: string;
  deviceMaleVoiceURI?: string;
  onChangeEngine: (engine: VoiceEngine) => void;
  onChangeVoice: (voice: VoiceGender) => void;
  onChangeStyle: (style: ReadingStyle) => void;
  onChangeSpeed: (rate: number) => void;
  onChangeDeviceVoiceURI: (gender: VoiceGender, voiceURI?: string) => void;
  onAuditionVoice: (
    voice: VoiceGender,
    style: ReadingStyle,
    text: string,
  ) => Promise<void>;
  onStopAudition: () => void;
}

export function VoicesView({
  engine,
  voice,
  style,
  playbackRate,
  auditioningVoice,
  deviceFemaleVoiceURI,
  deviceMaleVoiceURI,
  onChangeEngine,
  onChangeVoice,
  onChangeStyle,
  onChangeSpeed,
  onChangeDeviceVoiceURI,
  onAuditionVoice,
  onStopAudition,
}: VoicesViewProps) {
  const [customText, setCustomText] = useState(
    "Một cuốn sách hay giống như một người bạn điềm tĩnh, luôn sẵn sàng trò chuyện cùng bạn bất cứ khi nào bạn cần khoảng lặng.",
  );
  const [studioImgFailed, setStudioImgFailed] = useState(false);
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
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-14 space-y-12">
      {/* Studio Intro Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <p className="text-xs font-medium text-[#57534E]">
              Phòng thử giọng · Tổng hợp giọng nói tự nhiên thế hệ mới
            </p>
            <h1 className="font-serif text-3xl sm:text-4xl font-medium text-[#1C1917] leading-tight">
              Hai giọng đọc nam và nữ được tinh chỉnh cho văn học Việt.
            </h1>
            <p className="text-base text-[#57534E] leading-relaxed">
              Mỗi giọng đọc đều giữ nhịp ngắt nghỉ tự nhiên theo dấu phẩy, dấu
              chấm và cảm xúc của câu văn. Khi tăng hoặc giảm tốc độ đọc, cao độ
              giọng nói vẫn được giữ nguyên để không bị biến tiếng.
            </p>
          </div>

          {/* Reading Style + Speed Preview Controls */}
          <div className="bg-white rounded-2xl border border-[#E4DDD0] p-6 space-y-5">
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#57534E]">
                Chế độ tổng hợp giọng đọc
              </p>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F1ECE2] rounded-lg border border-[#E4DDD0]">
                <button
                  type="button"
                  onClick={() => onChangeEngine("neural")}
                  className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    engine === "neural"
                      ? "bg-white text-[#1B4332] shadow-xs"
                      : "text-[#57534E] hover:text-[#1C1917]"
                  }`}
                >
                  Giọng Neural (Miễn phí)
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
              <p className="text-xs text-[#78716C]">
                {engine === "neural"
                  ? "Giọng Neural Nam Minh & Hoài My chuẩn sách nói, miễn phí, không cần API key và không giới hạn số trang."
                  : "Sử dụng trực tiếp bộ đọc tiếng Việt cài sẵn trên máy khi bạn muốn nghe hoàn toàn ngoại tuyến."}
              </p>
            </div>

            <div className="pt-4 border-t border-[#F1ECE2] space-y-2.5">
              <p className="text-xs font-medium text-[#57534E]">
                Sắc thái kể chuyện
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {READING_STYLES.map((item) => {
                  const active = style === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onChangeStyle(item.id)}
                      className={`p-3 text-left rounded-xl border transition-colors cursor-pointer ${
                        active
                          ? "border-[#1B4332] bg-[#F5F9F7]"
                          : "border-[#E4DDD0] bg-[#FAF8F4] hover:border-[#CFC6B6]"
                      }`}
                    >
                      <p className="text-sm font-medium text-[#1C1917]">
                        {item.label}
                      </p>
                      <p className="mt-1 text-xs text-[#57534E] leading-snug">
                        {item.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 border-t border-[#F1ECE2] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#57534E]">
                  Tốc độ đọc thử & đọc sách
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
                className="editorial-range w-full"
              />
              <div className="flex flex-wrap gap-1.5">
                {SPEED_PRESETS.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => onChangeSpeed(rate)}
                    className={`px-3 py-1 text-xs font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                      Math.abs(playbackRate - rate) < 0.02
                        ? "bg-[#1B4332] text-[#F9F7F2] border-[#1B4332]"
                        : "bg-[#F9F7F2] text-[#44403C] border-[#E4DDD0]"
                    }`}
                  >
                    {rate}x
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <figure className="lg:col-span-6 flex flex-col">
          <div className="flex-1 min-h-[280px] rounded-2xl overflow-hidden border border-[#E4DDD0] bg-[#EFEAE0]">
            {!studioImgFailed ? (
              <img
                src={STUDIO_MIC_IMAGE}
                alt="Phòng thu âm sách nói ốp gỗ sồi với micro thu âm chuyên dụng"
                referrerPolicy="no-referrer"
                onError={() => setStudioImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full min-h-[280px] flex flex-col items-center justify-center p-8 text-[#57534E]">
                <Headphones className="w-10 h-10 text-[#1B4332] mb-2" />
                <p className="font-serif text-lg text-[#1C1917]">
                  Phòng thu âm sách nói
                </p>
              </div>
            )}
          </div>
          <figcaption className="mt-2.5 text-xs font-serif italic text-[#57534E]">
            Chuyển đổi giọng đọc bất cứ lúc nào ngay cả khi đang nghe dở một trang sách.
          </figcaption>
        </figure>
      </section>

      {/* Two Voice Profile Cards (Female & Male) */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {VOICE_PROFILES.map((profile) => {
          const isSelected = voice === profile.id;
          const isPlayingSample = auditioningVoice === profile.id;
          const isLoading = loadingVoice === profile.id;

          return (
            <article
              key={profile.id}
              className={`bg-white rounded-2xl border p-7 flex flex-col justify-between gap-6 transition-colors ${
                isSelected ? "border-[#1B4332]" : "border-[#E4DDD0]"
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <p className="text-xs font-medium text-[#57534E]">
                    {profile.genderLabel} · {profile.timbre}
                  </p>
                  {isSelected && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4332]">
                      <Check className="w-3.5 h-3.5" />
                      <span>Đang chọn</span>
                    </span>
                  )}
                </div>

                <h2 className="font-serif text-2xl font-medium text-[#1C1917]">
                  {profile.name}
                </h2>
                <p className="text-sm text-[#57534E] leading-relaxed">
                  {profile.description}
                </p>
                <p className="text-xs text-[#78716C] pt-1">
                  Phù hợp với: {profile.bestFor}
                </p>

                {engine === "device" && deviceVoices.length > 1 && (
                  <div className="pt-2 space-y-1">
                    <label
                      htmlFor={`voice-select-${profile.id}`}
                      className="block text-xs text-[#57534E]"
                    >
                      Giọng tiếng Việt trên thiết bị ({deviceVoices.length} giọng khả dụng)
                    </label>
                    <select
                      id={`voice-select-${profile.id}`}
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
                      className="w-full rounded-lg border border-[#DFD7C8] bg-[#FAF8F4] px-3 py-1.5 text-xs text-[#1C1917] focus:outline-none focus:border-[#1B4332]"
                    >
                      <option value="">Tự động chọn giọng phù hợp nhất</option>
                      {deviceVoices.map((dv) => (
                        <option key={dv.voiceURI} value={dv.voiceURI}>
                          {dv.displayName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="pt-5 border-t border-[#F1ECE2] flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => handleTest(profile.id, profile.sampleText)}
                  disabled={isLoading}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-[#E4DDD0] bg-[#FAF8F4] hover:border-[#1B4332] text-[#1C1917] transition-colors cursor-pointer"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#1B4332]" />
                  ) : isPlayingSample ? (
                    <Square className="w-3.5 h-3.5 fill-current text-[#1B4332]" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-[#1B4332]" />
                  )}
                  <span>{isPlayingSample ? "Dừng nghe thử" : "Nghe giọng mẫu"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onChangeVoice(profile.id)}
                  className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-[#E8F0EC] text-[#1B4332]"
                      : "bg-[#1B4332] hover:bg-[#143326] text-[#F9F7F2]"
                  }`}
                >
                  {isSelected ? "Đang sử dụng giọng này" : `Chọn giọng ${profile.name}`}
                </button>
              </div>
            </article>
          );
        })}
      </section>

      {/* Custom Sentence Audition Box */}
      <section className="bg-white rounded-2xl border border-[#E4DDD0] p-7 space-y-4">
        <div className="space-y-1">
          <h2 className="font-serif text-xl font-medium text-[#1C1917]">
            Thử giọng với đoạn văn của riêng bạn
          </h2>
          <p className="text-sm text-[#57534E]">
            Nhập vài câu bất kỳ để so sánh trực tiếp độ tự nhiên giữa giọng nữ và giọng nam.
          </p>
        </div>

        <textarea
          rows={3}
          maxLength={450}
          value={customText}
          onChange={(e) => setCustomText(e.target.value)}
          placeholder="Nhập đoạn văn tiếng Việt để nghe thử..."
          className="w-full rounded-xl border border-[#DFD7C8] bg-[#FAF8F4] px-4 py-3 font-serif text-base text-[#1C1917] focus:outline-none focus:border-[#1B4332] resize-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-mono tabular-nums text-[#78716C]">
            {customText.trim().length} / 450 ký tự
          </span>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={!customText.trim() || loadingVoice !== null}
              onClick={() => handleTest("male", customText.trim())}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#1B4332] hover:bg-[#143326] text-[#F9F7F2] disabled:opacity-50 cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              <span>Đọc bằng giọng Nam (Nam Minh)</span>
            </button>
            <button
              type="button"
              disabled={!customText.trim() || loadingVoice !== null}
              onClick={() => handleTest("female", customText.trim())}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-[#E4DDD0] bg-[#FAF8F4] hover:border-[#1B4332] text-[#1C1917] disabled:opacity-50 cursor-pointer"
            >
              <Volume2 className="w-4 h-4 text-[#1B4332]" />
              <span>Đọc bằng giọng Nữ (Hoài My)</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
