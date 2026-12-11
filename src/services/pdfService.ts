import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { BookItem, BookSegment } from "../types";
import {
  collapseSpacedLetters,
  repairBrokenVietnameseWords,
} from "../utils/speechText";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfTextItem {
  str: string;
  transform: number[];
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

function cleanFileNameTitle(fileName: string): string {
  return fileName
    .replace(/\.pdf$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isLikelyHeading(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 3 || trimmed.length > 95) return false;
  if (/^(chương|phần|mục|lời nói đầu|lời mở đầu|chapter|part)\b/i.test(trimmed)) {
    return true;
  }
  const letters = trimmed.replace(/[^a-zA-ZÀ-ỹ]/g, "");
  if (letters.length >= 4 && letters === letters.toUpperCase() && !/[.,;!?]$/.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Splits a long paragraph into natural narration chunks (~260-460 chars)
 * breaking strictly at sentence endings so the narrator sounds natural and smooth.
 */
function splitParagraphIntoChunks(paragraph: string, maxChars = 420): string[] {
  const cleaned = paragraph.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  // Split by sentence punctuation while keeping punctuation attached
  const sentences = cleaned.match(/[^.!?…]+[.!?…]+(?:\s+|$)|[^.!?…]+$/g) || [cleaned];
  const chunks: string[] = [];
  let current = "";

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;

    if (current.length + sentence.length + 1 <= maxChars) {
      current = current ? `${current} ${sentence}` : sentence;
    } else {
      if (current) chunks.push(current);
      if (sentence.length <= maxChars) {
        current = sentence;
      } else {
        // Fallback: split very long single sentence at commas or spaces
        const words = sentence.split(" ");
        let piece = "";
        for (const word of words) {
          if (piece.length + word.length + 1 <= maxChars) {
            piece = piece ? `${piece} ${word}` : word;
          } else {
            if (piece) chunks.push(piece);
            piece = word;
          }
        }
        current = piece;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function extractParagraphsFromTextItems(items: PdfTextItem[]): Array<{ text: string; isHeading: boolean }> {
  interface LineGroup {
    y: number;
    height: number;
    endX: number;
    hasPosition: boolean;
    text: string;
  }

  const lines: LineGroup[] = [];
  let currentLine: LineGroup | null = null;

  for (const item of items) {
    const text = item.str;
    if (!text) continue;
    const x = item.transform?.[4] ?? 0;
    const y = item.transform?.[5] ?? 0;
    const width = typeof item.width === "number" ? item.width : 0;
    const height = Math.abs(item.height || item.transform?.[0] || 12);
    const hasPos = Array.isArray(item.transform) && item.transform.length >= 6 && width > 0;

    if (!currentLine || Math.abs(currentLine.y - y) > Math.max(height * 0.55, 4)) {
      if (currentLine && currentLine.text.trim()) {
        lines.push(currentLine);
      }
      currentLine = {
        y,
        height,
        endX: x + width,
        hasPosition: hasPos,
        text,
      };
    } else {
      const fontSize = Math.max(height, currentLine.height, 8);
      const gap = x - currentLine.endX;
      let separator = "";

      if (
        currentLine.text.length > 0 &&
        !currentLine.text.endsWith(" ") &&
        !text.startsWith(" ") &&
        !/^[,.;:!?)\]]/.test(text)
      ) {
        if (currentLine.hasPosition && hasPos) {
          // Serif capitals & Vietnamese font switches (e.g. "T" + "ướng") often report slightly wider kerning gaps;
          // avoid inserting a spurious space between a standalone consonant onset and a lowercase Vietnamese continuation.
          const trailingToken = currentLine.text.match(/(?:^|\s)([A-Za-zÀ-ỹ]+)$/)?.[1] ?? "";
          const looksLikeSplitOnset =
            /^(?:b|c|ch|d|đ|g|gh|gi|h|k|kh|l|m|n|ng|ngh|nh|p|ph|q|qu|r|s|t|th|tr|v|x)$/i.test(
              trailingToken,
            ) &&
            /^[a-zàáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/.test(
              text,
            );
          const spaceThreshold = looksLikeSplitOnset ? fontSize * 0.38 : fontSize * 0.24;

          if (gap > spaceThreshold) {
            separator = gap > fontSize * 0.58 ? "  " : " ";
          }
        } else {
          separator = " ";
        }
      }

      currentLine.text += separator + text;
      if (hasPos) {
        currentLine.endX = Math.max(currentLine.endX, x + width);
        currentLine.hasPosition = true;
      }
    }
  }
  if (currentLine && currentLine.text.trim()) {
    lines.push(currentLine);
  }

  if (lines.length === 0) return [];

  // Calculate typical vertical line spacing to detect paragraph breaks
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const gap = Math.abs(lines[i - 1].y - lines[i].y);
    if (gap > 2 && gap < 60) gaps.push(gap);
  }
  gaps.sort((a, b) => a - b);
  const medianGap = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)] : 14;
  const paragraphThreshold = medianGap * 1.42;

  const paragraphs: Array<{ text: string; isHeading: boolean }> = [];
  let buffer = "";
  let prevLine: LineGroup | null = null;

  const cleanExtractedText = (raw: string): string =>
    repairBrokenVietnameseWords(
      collapseSpacedLetters(raw.replace(/[©®™]/g, ""))
        .replace(/\s+([,.;:!?])/g, "$1")
        .replace(/\s+/g, " ")
        .trim(),
    );

  const flushBuffer = () => {
    const normalized = cleanExtractedText(buffer);
    // Skip standalone page numbers
    if (normalized && !/^\d{1,4}$/.test(normalized)) {
      paragraphs.push({
        text: normalized,
        isHeading: isLikelyHeading(normalized),
      });
    }
    buffer = "";
  };

  for (const line of lines) {
    const lineText = cleanExtractedText(line.text);
    if (!lineText) continue;

    // Skip isolated page headers/footers like "Trang 12" or bare numbers
    if (/^(trang\s*)?\d{1,4}$/i.test(lineText)) continue;

    const lineIsHeading = isLikelyHeading(lineText);
    const verticalGap = prevLine ? Math.abs(prevLine.y - line.y) : 0;
    const isNewParagraph =
      lineIsHeading ||
      (prevLine !== null && verticalGap > paragraphThreshold) ||
      (buffer.length > 0 && /[.!?…]$/.test(buffer.trim()) && verticalGap > medianGap * 1.18);

    if (isNewParagraph && buffer) {
      flushBuffer();
    }

    if (lineIsHeading) {
      paragraphs.push({ text: lineText, isHeading: true });
      prevLine = line;
      continue;
    }

    if (buffer.endsWith("-") && !buffer.endsWith(" -")) {
      buffer = buffer.slice(0, -1) + lineText;
    } else {
      buffer = buffer ? `${buffer} ${lineText}` : lineText;
    }
    prevLine = line;
  }

  flushBuffer();
  return paragraphs;
}

async function renderCoverThumbnail(pdfDoc: pdfjsLib.PDFDocumentProxy): Promise<string> {
  try {
    const page = await pdfDoc.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    const targetWidth = 360;
    const scale = targetWidth / baseViewport.width;
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;

    return canvas.toDataURL("image/jpeg", 0.84);
  } catch {
    return "";
  }
}

export interface ParsedPdfResult {
  book: BookItem;
  pdfBuffer: ArrayBuffer;
}

export async function parsePdfFile(
  file: File,
  onProgress?: (currentPage: number, totalPages: number) => void,
): Promise<ParsedPdfResult> {
  const originalBuffer = await file.arrayBuffer();
  // Clone buffer before PDF.js transfers ownership to its web worker
  const storageBuffer = originalBuffer.slice(0);

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(originalBuffer) });
  const pdfDoc = await loadingTask.promise;

  const totalPages = pdfDoc.numPages;
  let title = cleanFileNameTitle(file.name) || "Tài liệu PDF";
  let author = "Sách PDF cá nhân";

  try {
    const meta = await pdfDoc.getMetadata();
    const info = meta?.info as Record<string, unknown> | undefined;
    if (typeof info?.Title === "string" && info.Title.trim().length > 2) {
      title = repairBrokenVietnameseWords(info.Title.trim());
    }
    if (typeof info?.Author === "string" && info.Author.trim().length > 1) {
      author = repairBrokenVietnameseWords(info.Author.trim());
    }
  } catch {
    // Fallback to filename
  }

  const coverUrl = await renderCoverThumbnail(pdfDoc);
  const bookId = `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const segments: BookSegment[] = [];

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    onProgress?.(pageNum, totalPages);
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const rawItems: PdfTextItem[] = [];
    for (const item of textContent.items) {
      if ("str" in item && typeof item.str === "string") {
        rawItems.push({
          str: item.str,
          transform: item.transform,
          width: typeof item.width === "number" ? item.width : undefined,
          height: item.height,
          hasEOL: item.hasEOL,
        });
      }
    }

    const paragraphs = extractParagraphsFromTextItems(rawItems);
    for (const para of paragraphs) {
      if (para.isHeading) {
        segments.push({
          id: `${bookId}-seg-${segments.length}`,
          index: segments.length,
          pageNumber: pageNum,
          text: para.text,
          isHeading: true,
        });
      } else {
        const chunks = splitParagraphIntoChunks(para.text, 420);
        for (let c = 0; c < chunks.length; c++) {
          segments.push({
            id: `${bookId}-seg-${segments.length}`,
            index: segments.length,
            pageNumber: pageNum,
            text: chunks[c],
            isHeading: false,
            continuesPrevious: c > 0,
          });
        }
      }
    }
  }

  await loadingTask.destroy();

  if (segments.length === 0) {
    throw new Error(
      "Không tìm thấy lớp văn bản trong tệp PDF này (có thể đây là tệp ảnh quét). Vui lòng chọn tệp PDF có chữ có thể bôi đen.",
    );
  }

  const totalWords = segments.reduce(
    (sum, seg) => sum + seg.text.split(/\s+/).filter(Boolean).length,
    0,
  );
  const estimatedMinutes = Math.max(1, Math.round(totalWords / 155));

  const book: BookItem = {
    id: bookId,
    title,
    author,
    totalPages,
    totalWords,
    estimatedMinutes,
    coverUrl,
    isSample: false,
    hasPdfBinary: true,
    createdAt: Date.now(),
    lastSegmentIndex: 0,
    segments,
  };

  return { book, pdfBuffer: storageBuffer };
}

export async function renderPdfPageToCanvas(
  pdfBuffer: ArrayBuffer,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  targetWidth: number,
): Promise<void> {
  // Always clone so repeated page renders never fail on detached ArrayBuffer
  const copy = pdfBuffer.slice(0);
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(copy) });
  const pdfDoc = await loadingTask.promise;

  try {
    const clampedPage = Math.max(1, Math.min(pageNumber, pdfDoc.numPages));
    const page = await pdfDoc.getPage(clampedPage);
    const baseViewport = page.getViewport({ scale: 1 });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = (targetWidth / baseViewport.width) * dpr;
    const viewport = page.getViewport({ scale });

    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    canvas.style.width = `${Math.round(viewport.width / dpr)}px`;
    canvas.style.height = `${Math.round(viewport.height / dpr)}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;
  } finally {
    await loadingTask.destroy();
  }
}
