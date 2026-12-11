import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { BookItem, BookSegment } from "../types";
import {
  canonicalRunningHeaderKey,
  collapseSpacedLetters,
  isListItemStart,
  rebalanceSentenceSegments,
  repairBrokenVietnameseWords,
  splitInlineNumberedListSegments,
  splitParagraphByCompleteSentences,
  stripRepeatingRunningHeaders,
} from "../utils/speechText";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfTextItem {
  str: string;
  transform: number[];
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

interface PdfLineGroup {
  y: number;
  height: number;
  endX: number;
  hasPosition: boolean;
  text: string;
}

const GENERIC_PDF_TITLE_RE =
  /^(?:untitled|document|noname|no\s*name|microsoft\s*word|word\s*document|slide|book|ebook|pdf)(?:\s*\d*)?$/i;

function cleanFileNameTitle(fileName: string): string {
  return fileName
    .replace(/\.pdf$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanExtractedLineText(raw: string): string {
  return repairBrokenVietnameseWords(
    collapseSpacedLetters(raw.replace(/[©®™]/g, ""))
      .replace(/\s+([,.;:!?])/g, "$1")
      .replace(/\s+/g, " ")
      .trim(),
  );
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
 * Splits a long paragraph strictly at complete sentence boundaries so highlighting and
 * speech never stop awkwardly mid-sentence (leaving orphan words before a period).
 */
function splitParagraphIntoChunks(paragraph: string, maxChars = 420): string[] {
  return splitParagraphByCompleteSentences(paragraph, maxChars, 950);
}

function groupTextItemsIntoLines(items: PdfTextItem[]): PdfLineGroup[] {
  const lines: PdfLineGroup[] = [];
  let currentLine: PdfLineGroup | null = null;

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

  return lines;
}

function isMarginBandLine(
  line: PdfLineGroup,
  lineIdx: number,
  totalLines: number,
  pageHeight: number,
  cleanText: string,
): boolean {
  if (pageHeight > 0 && (line.y >= pageHeight * 0.85 || line.y <= pageHeight * 0.15)) {
    return true;
  }
  const isEdgeLine = lineIdx < 2 || lineIdx >= totalLines - 2;
  if (isEdgeLine && (isLikelyHeading(cleanText) || (cleanText.length <= 75 && !/[.!?…]$/.test(cleanText)))) {
    return true;
  }
  return false;
}

function extractParagraphsFromLines(
  lines: PdfLineGroup[],
  pageHeight: number,
  runningMarginKeys: Set<string>,
): Array<{ text: string; isHeading: boolean }> {
  if (lines.length === 0) return [];

  // Filter out detected repeating running headers/footers sitting in top/bottom margins
  // BEFORE calculating paragraph gaps and assembling paragraphs, so they never break prose.
  const filteredLines: PdfLineGroup[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const cleanText = cleanExtractedLineText(line.text);
    if (!cleanText) continue;

    // Skip isolated page numbers/markers like "Trang 12", "43", "- 43 -"
    if (/^[-–—|·•\s]*(?:(?:trang|tr\.?|page|p\.?)\s*)?\d{1,4}(?:\s*[/\\-]\s*\d{1,4})?[-–—|·•\s]*$/i.test(cleanText)) {
      continue;
    }

    if (
      runningMarginKeys.size > 0 &&
      isMarginBandLine(line, i, lines.length, pageHeight, cleanText)
    ) {
      const key = canonicalRunningHeaderKey(cleanText);
      if (key && runningMarginKeys.has(key)) {
        continue;
      }
    }

    filteredLines.push(line);
  }

  if (filteredLines.length === 0) return [];

  // Calculate typical vertical line spacing to detect paragraph breaks
  const gaps: number[] = [];
  for (let i = 1; i < filteredLines.length; i++) {
    const gap = Math.abs(filteredLines[i - 1].y - filteredLines[i].y);
    if (gap > 2 && gap < 60) gaps.push(gap);
  }
  gaps.sort((a, b) => a - b);
  const medianGap = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)] : 14;
  const paragraphThreshold = medianGap * 1.42;

  const paragraphs: Array<{ text: string; isHeading: boolean }> = [];
  let buffer = "";
  let prevLine: PdfLineGroup | null = null;

  const flushBuffer = () => {
    const normalized = cleanExtractedLineText(buffer);
    if (normalized && !/^\d{1,4}$/.test(normalized)) {
      paragraphs.push({
        text: normalized,
        isHeading: isLikelyHeading(normalized),
      });
    }
    buffer = "";
  };

  for (const line of filteredLines) {
    const lineText = cleanExtractedLineText(line.text);
    if (!lineText) continue;

    const lineIsHeading = isLikelyHeading(lineText);
    const lineIsListItem = isListItemStart(lineText);
    const verticalGap = prevLine ? Math.abs(prevLine.y - line.y) : 0;
    const isNewParagraph =
      lineIsHeading ||
      lineIsListItem ||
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
    if (
      typeof info?.Title === "string" &&
      info.Title.trim().length > 2 &&
      !GENERIC_PDF_TITLE_RE.test(info.Title.trim())
    ) {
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

  // Phase 1: Extract grouped lines + page height for every page
  const extractedPages: Array<{ pageNum: number; pageHeight: number; lines: PdfLineGroup[] }> = [];

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    onProgress?.(pageNum, totalPages);
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1 });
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
    extractedPages.push({
      pageNum,
      pageHeight: viewport.height,
      lines: groupTextItemsIntoLines(rawItems),
    });
  }

  await loadingTask.destroy();

  // Phase 2: Detect repeating running headers/footers in top/bottom margins across pages
  const runningMarginKeys = new Set<string>();
  if (totalPages >= 4) {
    const marginKeyPages = new Map<string, Set<number>>();
    for (const { pageNum, pageHeight, lines } of extractedPages) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const cleanText = cleanExtractedLineText(line.text);
        if (!cleanText) continue;
        if (!isMarginBandLine(line, i, lines.length, pageHeight, cleanText)) continue;
        const key = canonicalRunningHeaderKey(cleanText);
        if (!key) continue;
        let pages = marginKeyPages.get(key);
        if (!pages) {
          pages = new Set<number>();
          marginKeyPages.set(key, pages);
        }
        pages.add(pageNum);
      }
    }
    for (const [key, pages] of marginKeyPages.entries()) {
      if (pages.size >= 3) {
        runningMarginKeys.add(key);
      }
    }
  }

  // Phase 3: Assemble clean paragraphs & reading segments
  const segments: BookSegment[] = [];
  for (const { pageNum, pageHeight, lines } of extractedPages) {
    const paragraphs = extractParagraphsFromLines(lines, pageHeight, runningMarginKeys);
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

  // Strip repeating book titles/running headers, separate inline numbered lists, then stitch cross-page sentences
  const { segments: headerCleanedSegments } = stripRepeatingRunningHeaders(segments, title);
  const { segments: listSplitSegments } = splitInlineNumberedListSegments(headerCleanedSegments);
  const { segments: balancedSegments } = rebalanceSentenceSegments(listSplitSegments);

  if (balancedSegments.length === 0) {
    throw new Error(
      "Không tìm thấy lớp văn bản trong tệp PDF này (có thể đây là tệp ảnh quét). Vui lòng chọn tệp PDF có chữ có thể bôi đen.",
    );
  }

  const totalWords = balancedSegments.reduce(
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
    segments: balancedSegments,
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
