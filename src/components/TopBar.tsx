import { Upload } from "lucide-react";
import type { AppTab } from "../types";
import { PWAInstallButton } from "./PWAInstallButton";

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onTriggerUpload: () => void;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string }> = [
  { id: "library", label: "Thư viện" },
  { id: "reader", label: "Phòng đọc" },
  { id: "voices", label: "Giọng đọc" },
];

export function TopBar({
  activeTab,
  onSelectTab,
  onTriggerUpload,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 bg-[#F9F7F2]/95 backdrop-blur-sm border-b border-[#E4DDD0]">
      <div className="max-w-6xl mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2.5 sm:gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab("library")}
          className="font-serif text-base sm:text-lg font-semibold tracking-tight text-[#1C1917] truncate min-w-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1B4332]"
        >
          Sách Nói Free For Everyone
        </button>

        {/* Zone 2: 3 clean single-line text nav links */}
        <nav
          aria-label="Điều hướng chính"
          className="hidden md:flex items-center gap-7 text-sm font-medium shrink-0"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1B4332] ${
                  isActive
                    ? "text-[#1B4332]"
                    : "text-[#57534E] hover:text-[#1C1917]"
                }`}
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className={`absolute left-0 right-0 -bottom-0.5 h-[1.5px] bg-[#1B4332] transition-opacity duration-150 ${
                    isActive ? "opacity-100" : "opacity-0"
                  }`}
                />
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Install App + Primary CTA */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onTriggerUpload}
            className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-medium text-[#F9F7F2] bg-[#1B4332] hover:bg-[#143326] rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4332]"
          >
            <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Nhập PDF</span>
            <span className="hidden sm:inline">Nhập sách PDF</span>
          </button>
        </div>
      </div>

      {/* Mobile compact 3-tab row */}
      <nav
        aria-label="Điều hướng di động"
        className="md:hidden border-t border-[#E4DDD0] px-4 grid grid-cols-3 h-10"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                isActive
                  ? "border-[#1B4332] text-[#1B4332]"
                  : "border-transparent text-[#57534E]"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
