import type { BookItem, BookmarkItem, ReaderPreferences } from "../types";
import {
  rebalanceSentenceSegments,
  repairBrokenVietnameseWords,
  splitInlineNumberedListSegments,
  stripRepeatingRunningHeaders,
} from "../utils/speechText";

const DB_NAME = "van_thanh_audiobook_db";
const DB_VERSION = 2;
const STORE_BOOKS = "books";
const STORE_PDFS = "pdfs";
const STORE_BOOKMARKS = "bookmarks";
const STORE_AUDIO_CACHE = "audio_cache";
const PREFS_KEY = "van_thanh_reader_prefs_v5";
const LEGACY_PREFS_KEY = "van_thanh_reader_prefs_v4";

export const DEFAULT_PREFERENCES: ReaderPreferences = {
  engine: "neural",
  voice: "male",
  style: "warm",
  playbackRate: 1.0,
  volume: 1.0,
  fontSize: "md",
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BOOKS)) {
        db.createObjectStore(STORE_BOOKS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_PDFS)) {
        db.createObjectStore(STORE_PDFS);
      }
      if (!db.objectStoreNames.contains(STORE_BOOKMARKS)) {
        db.createObjectStore(STORE_BOOKMARKS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_AUDIO_CACHE)) {
        db.createObjectStore(STORE_AUDIO_CACHE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadCachedAudioBlob(key: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_AUDIO_CACHE, "readonly");
      const req = tx.objectStore(STORE_AUDIO_CACHE).get(key);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveCachedAudioBlob(key: string, blob: Blob): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_AUDIO_CACHE, "readwrite");
      tx.objectStore(STORE_AUDIO_CACHE).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Non-fatal if browser storage quota is exceeded
  }
}

export async function loadSavedBooks(): Promise<BookItem[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKS, "readonly");
      const req = tx.objectStore(STORE_BOOKS).getAll();
      req.onsuccess = () => {
        const list = (req.result as BookItem[]) || [];
        const repairedList = list.map((book) => {
          if (book.isSample || !Array.isArray(book.segments)) return book;
          let changed = false;
          const fixedTitle = repairBrokenVietnameseWords(book.title);
          if (fixedTitle !== book.title) changed = true;
          const fixedSegments = book.segments.map((seg) => {
            const fixedText = repairBrokenVietnameseWords(seg.text);
            if (fixedText !== seg.text) {
              changed = true;
              return { ...seg, text: fixedText };
            }
            return seg;
          });
          const {
            segments: headerCleanedSegments,
            changed: headersChanged,
            remapIndex: remapAfterHeaders,
          } = stripRepeatingRunningHeaders(fixedSegments, fixedTitle);
          if (headersChanged) changed = true;

          const {
            segments: listSplitSegments,
            changed: listsChanged,
            remapIndex: remapAfterLists,
          } = splitInlineNumberedListSegments(headerCleanedSegments);
          if (listsChanged) changed = true;

          const {
            segments: rebalancedSegments,
            changed: rebalancedChanged,
            remapIndex: remapAfterRebalance,
          } = rebalanceSentenceSegments(listSplitSegments);
          if (rebalancedChanged) changed = true;

          if (!changed) return book;
          const prevIdx = book.lastSegmentIndex || 0;
          const nextIdx = remapAfterRebalance(remapAfterLists(remapAfterHeaders(prevIdx)));
          const updatedBook: BookItem = {
            ...book,
            title: fixedTitle,
            lastSegmentIndex: nextIdx,
            segments: rebalancedSegments,
          };
          // Silently persist cleaned, header-free, list-formatted & sentence-rebalanced text back to IndexedDB
          void saveBook(updatedBook);
          return updatedBook;
        });
        repairedList.sort((a, b) => b.createdAt - a.createdAt);
        resolve(repairedList);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveBook(book: BookItem, pdfBuffer?: ArrayBuffer): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const stores = pdfBuffer ? [STORE_BOOKS, STORE_PDFS] : [STORE_BOOKS];
      const tx = db.transaction(stores, "readwrite");
      tx.objectStore(STORE_BOOKS).put(book);
      if (pdfBuffer) {
        tx.objectStore(STORE_PDFS).put(pdfBuffer, book.id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Non-fatal if browser storage quota is exceeded
  }
}

export async function loadPdfBuffer(bookId: string): Promise<ArrayBuffer | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PDFS, "readonly");
      const req = tx.objectStore(STORE_PDFS).get(bookId);
      req.onsuccess = () => resolve((req.result as ArrayBuffer) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteSavedBook(bookId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_BOOKS, STORE_PDFS], "readwrite");
      tx.objectStore(STORE_BOOKS).delete(bookId);
      tx.objectStore(STORE_PDFS).delete(bookId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage delete errors
  }
}

export async function loadBookmarks(): Promise<BookmarkItem[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKMARKS, "readonly");
      const req = tx.objectStore(STORE_BOOKMARKS).getAll();
      req.onsuccess = () => {
        const list = (req.result as BookmarkItem[]) || [];
        list.sort((a, b) => b.createdAt - a.createdAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveBookmark(item: BookmarkItem): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKMARKS, "readwrite");
      tx.objectStore(STORE_BOOKMARKS).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export async function deleteBookmark(bookmarkId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BOOKMARKS, "readwrite");
      tx.objectStore(STORE_BOOKMARKS).delete(bookmarkId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export function loadPreferences(): ReaderPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    const legacyRaw = !raw ? localStorage.getItem(LEGACY_PREFS_KEY) : null;
    if (!raw && !legacyRaw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse((raw ?? legacyRaw)!) as Partial<ReaderPreferences>;
    return {
      engine: raw && parsed.engine === "device" ? "device" : "neural",
      voice: parsed.voice === "female" ? "female" : "male",
      // Upgrade legacy preferences once to expressive "warm" (Truyền cảm) storytelling
      style:
        raw && (parsed.style === "natural" || parsed.style === "calm")
          ? parsed.style
          : "warm",
      playbackRate:
        typeof parsed.playbackRate === "number" &&
        parsed.playbackRate >= 0.6 &&
        parsed.playbackRate <= 2.0
          ? parsed.playbackRate
          : 1.0,
      volume:
        typeof parsed.volume === "number" &&
        parsed.volume >= 0 &&
        parsed.volume <= 1
          ? parsed.volume
          : 1.0,
      fontSize:
        parsed.fontSize === "sm" || parsed.fontSize === "lg"
          ? parsed.fontSize
          : "md",
      deviceFemaleVoiceURI:
        typeof parsed.deviceFemaleVoiceURI === "string"
          ? parsed.deviceFemaleVoiceURI
          : undefined,
      deviceMaleVoiceURI:
        typeof parsed.deviceMaleVoiceURI === "string"
          ? parsed.deviceMaleVoiceURI
          : undefined,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: ReaderPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore
  }
}
