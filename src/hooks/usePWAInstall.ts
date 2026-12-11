import { useCallback, useEffect, useState } from "react";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

declare global {
  interface Window {
    __deferredPWAInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export type InstallOutcome = "accepted" | "dismissed" | "unavailable";
export type InstallStatus = "idle" | "installing" | "installed";

function getGlobalPrompt(): BeforeInstallPromptEvent | null {
  if (typeof window === "undefined") return null;
  return window.__deferredPWAInstallPrompt ?? null;
}

function setGlobalPrompt(prompt: BeforeInstallPromptEvent | null) {
  if (typeof window !== "undefined") {
    window.__deferredPWAInstallPrompt = prompt;
  }
}

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function detectIOS(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent.toLowerCase();
  return (
    /iphone|ipad|ipod/.test(ua) ||
    (ua.includes("macintosh") && window.navigator.maxTouchPoints > 1)
  );
}

function detectAndroid(): boolean {
  if (typeof window === "undefined") return false;
  return /android/i.test(window.navigator.userAgent);
}

function detectInIframe(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => getGlobalPrompt(),
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandalone());
  const [installStatus, setInstallStatus] = useState<InstallStatus>(() =>
    detectStandalone() ? "installed" : "idle",
  );
  const [isIOS] = useState<boolean>(() => detectIOS());
  const [isAndroid] = useState<boolean>(() => detectAndroid());
  const [isInIframe] = useState<boolean>(() => detectInIframe());

  useEffect(() => {
    const syncStandalone = () => {
      const standalone = detectStandalone();
      setIsInstalled(standalone);
      if (standalone) setInstallStatus("installed");
    };
    syncStandalone();

    const existingPrompt = getGlobalPrompt();
    if (existingPrompt) {
      setDeferredPrompt(existingPrompt);
    }

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      const promptEvent = event as BeforeInstallPromptEvent;
      setGlobalPrompt(promptEvent);
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      setGlobalPrompt(null);
      setDeferredPrompt(null);
      setIsInstalled(true);
      setInstallStatus("installed");
    };

    const mediaQuery = window.matchMedia("(display-mode: standalone)");
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    mediaQuery.addEventListener?.("change", syncStandalone);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      mediaQuery.removeEventListener?.("change", syncStandalone);
    };
  }, []);

  const install = useCallback(async (): Promise<InstallOutcome> => {
    const promptEvent = deferredPrompt ?? getGlobalPrompt();
    if (!promptEvent) return "unavailable";

    // A BeforeInstallPromptEvent can only be invoked once; clear immediately to avoid stale errors
    setGlobalPrompt(null);
    setDeferredPrompt(null);

    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === "accepted") {
        setInstallStatus("installing");
        return "accepted";
      }
      return "dismissed";
    } catch {
      return "unavailable";
    }
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    installStatus,
    isIOS,
    isAndroid,
    isInIframe,
    install,
  };
}
