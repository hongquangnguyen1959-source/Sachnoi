import { useState } from "react";
import { Download, MoreVertical, Share, Smartphone, WifiOff, X } from "lucide-react";
import { usePWAInstall } from "../hooks/usePWAInstall";

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Hide automatically once running as an installed app on the home screen
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Tải ứng dụng về điện thoại để dùng không cần Wi-Fi"
        className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm font-medium text-[#1B4332] bg-[#F9F7F2] hover:bg-[#EFE9DC] border border-[#1B4332]/35 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4332]"
      >
        <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
        <span>Tải app</span>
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
                    Cài đặt về điện thoại
                  </h3>
                  <p className="text-xs text-[#57534E]">
                    Mở nhanh như app và dùng khi không có Wi-Fi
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

            {isIOS ? (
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
                        Nhấn biểu tượng <strong>Cài đặt</strong> trên thanh địa chỉ hoặc menu{" "}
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
                    .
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
              Đã hiểu
            </button>
          </div>
        </div>
      )}
    </>
  );
}
