import { useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  MoreVertical,
  Share,
  Smartphone,
  WifiOff,
  X,
} from "lucide-react";
import { usePWAInstall } from "../hooks/usePWAInstall";

export function PWAInstallButton() {
  const {
    isInstallable,
    isInstalled,
    installStatus,
    isIOS,
    isAndroid,
    isInIframe,
    install,
  } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Hide automatically once running as an installed app on the home screen
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (installStatus === "installing") {
      setShowGuide(true);
      return;
    }
    if (isInstallable) {
      const outcome = await install();
      if (outcome === "accepted") {
        setShowGuide(true);
        return;
      }
      if (outcome === "dismissed") {
        return;
      }
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Tải ứng dụng về điện thoại để dùng không cần Wi-Fi"
        className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm font-medium text-[#1B4332] bg-[#F9F7F2] hover:bg-[#EFE9DC] border border-[#1B4332]/35 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4332]"
      >
        {installStatus === "installing" ? (
          <>
            <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 animate-spin" aria-hidden="true" />
            <span>Đang cài...</span>
          </>
        ) : (
          <>
            <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
            <span>Tải app</span>
          </>
        )}
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4 py-6 backdrop-blur-[2px]"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#E4DDD0] bg-[#F9F7F2] p-5 shadow-xl text-[#1C1917]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#1B4332] text-[#F9F7F2] flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3
                    id="pwa-install-title"
                    className="font-serif text-base font-semibold text-[#1C1917]"
                  >
                    {installStatus === "installing"
                      ? "Đang cài Sách Nói về máy"
                      : "Cài đặt về điện thoại"}
                  </h3>
                  <p className="text-xs text-[#57534E]">
                    Mở trực tiếp từ màn hình chính, không cần Wi-Fi
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Đóng"
                className="p-1.5 rounded-lg text-[#57534E] hover:bg-[#EFE9DC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {installStatus === "installing" ? (
              <div className="mt-4 space-y-2.5 text-sm text-[#292524]">
                <div className="rounded-xl bg-white/85 border border-[#E4DDD0] p-3.5 leading-relaxed">
                  Điện thoại đang tạo biểu tượng{" "}
                  <strong className="font-semibold text-[#1B4332]">Sách Nói</strong>{" "}
                  trực tiếp trên <strong>màn hình chính</strong> (mất khoảng 5–10 giây, ứng dụng web không lưu trong thư mục Tải xuống).
                </div>
                <p className="text-xs text-[#57534E] px-1">
                  Sau khi thấy biểu tượng xuất hiện trên màn hình chính, bạn có thể tắt Wi-Fi và mở dùng bình thường.
                </p>
              </div>
            ) : isInIframe ? (
              <div className="mt-4 space-y-3 text-sm text-[#292524]">
                <div className="rounded-xl bg-white/85 border border-[#E4DDD0] p-3.5 leading-relaxed">
                  Trình duyệt không cho phép cài app từ bên trong khung xem trước. Hãy mở trực tiếp trang web (ví dụ đường link Vercel của bạn) bằng{" "}
                  <strong>Chrome / Brave / Safari</strong> rồi bấm <strong>Tải app</strong>.
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#1B4332]/35 bg-white hover:bg-[#EFE9DC] py-2.5 text-sm font-medium text-[#1B4332] transition-colors cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Đã sao chép đường link</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Sao chép link để mở bằng trình duyệt</span>
                    </>
                  )}
                </button>
              </div>
            ) : isInstallable ? (
              <div className="mt-4 space-y-3 text-sm text-[#292524]">
                <div className="rounded-xl bg-white/85 border border-[#E4DDD0] p-3.5 leading-relaxed">
                  Trình duyệt đã sẵn sàng cài đặt{" "}
                  <strong className="font-semibold text-[#1B4332]">Sách Nói</strong>{" "}
                  trực tiếp lên màn hình chính điện thoại.
                </div>
                <button
                  type="button"
                  onClick={() => void install()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#1B4332] hover:bg-[#143326] py-2.5 text-sm font-medium text-[#F9F7F2] transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Cài đặt ngay về máy</span>
                </button>
              </div>
            ) : isIOS ? (
              <ol className="mt-4 space-y-2.5 text-sm text-[#292524]">
                <li className="flex items-start gap-2.5 rounded-xl bg-white/80 border border-[#E4DDD0] p-3">
                  <span className="w-5 h-5 rounded-full bg-[#1B4332] text-[#F9F7F2] text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    Nhấn nút{" "}
                    <strong className="inline-flex items-center gap-1 font-semibold text-[#1B4332]">
                      Chia sẻ <Share className="w-3.5 h-3.5 inline" />
                    </strong>{" "}
                    ở thanh dưới trình duyệt Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-white/80 border border-[#E4DDD0] p-3">
                  <span className="w-5 h-5 rounded-full bg-[#1B4332] text-[#F9F7F2] text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Kéo xuống chọn{" "}
                    <strong className="font-semibold text-[#1B4332]">
                      Thêm vào màn hình chính
                    </strong>{" "}
                    rồi nhấn <strong>Thêm</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2.5 text-sm text-[#292524]">
                <li className="flex items-start gap-2.5 rounded-xl bg-white/80 border border-[#E4DDD0] p-3">
                  <span className="w-5 h-5 rounded-full bg-[#1B4332] text-[#F9F7F2] text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    {isAndroid ? (
                      <>
                        Nhấn biểu tượng menu{" "}
                        <strong className="inline-flex items-center font-semibold text-[#1B4332]">
                          <MoreVertical className="w-3.5 h-3.5 inline" />
                        </strong>{" "}
                        của trình duyệt (Chrome / Brave).
                      </>
                    ) : (
                      <>
                        Nhấn biểu tượng{" "}
                        <strong className="inline-flex items-center gap-1 font-semibold text-[#1B4332]">
                          Cài đặt <ExternalLink className="w-3.5 h-3.5 inline" />
                        </strong>{" "}
                        trên thanh địa chỉ hoặc menu{" "}
                        <strong className="inline-flex items-center font-semibold text-[#1B4332]">
                          <MoreVertical className="w-3.5 h-3.5 inline" />
                        </strong>{" "}
                        của trình duyệt.
                      </>
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-white/80 border border-[#E4DDD0] p-3">
                  <span className="w-5 h-5 rounded-full bg-[#1B4332] text-[#F9F7F2] text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Chọn{" "}
                    <strong className="font-semibold text-[#1B4332]">
                      Cài đặt ứng dụng
                    </strong>{" "}
                    hoặc{" "}
                    <strong className="font-semibold text-[#1B4332]">
                      Thêm vào màn hình chính
                    </strong>
                    , chờ vài giây để biểu tượng xuất hiện trên màn hình chính.
                  </span>
                </li>
              </ol>
            )}

            <div className="mt-3.5 flex items-center gap-2 rounded-xl bg-[#1B4332]/8 px-3 py-2 text-xs text-[#1B4332]">
              <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                Sách PDF đã nhập và đoạn đã nghe được lưu ngay trên máy để dùng không cần Wi-Fi.
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-xl bg-[#1B4332] hover:bg-[#143326] py-2.5 text-sm font-medium text-[#F9F7F2] transition-colors cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </>
  );
}
