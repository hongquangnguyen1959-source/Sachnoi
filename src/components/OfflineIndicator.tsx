import { WifiOff } from "lucide-react";
import { useOnlineStatus } from "../hooks/useOnlineStatus";

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-[#FEF3C7] border-b border-[#F59E0B]/35 text-[#92400E] px-4 py-2 text-xs font-medium"
    >
      <div className="max-w-6xl mx-auto flex items-center justify-center gap-2 text-center">
        <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>
          Đang ngoại tuyến — Vẫn đọc sách PDF và nghe giọng đọc không cần Wi-Fi.
        </span>
      </div>
    </div>
  );
}
