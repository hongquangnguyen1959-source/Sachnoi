/**
 * Shared text normalization and bilingual (Vietnamese / English) detection utilities
 * used across PDF extraction, Neural TTS (Express & Vercel), and offline device speech.
 */

const VIETNAMESE_DIACRITICS_RE =
  /[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ]/;

const LETTER_CHAR_RE = /[A-Za-zÀ-ỹ]/;

// True acronyms that should remain uppercase when spoken
const KEEP_ACRONYMS = new Set([
  "AI",
  "API",
  "CEO",
  "CFO",
  "COO",
  "CTO",
  "CV",
  "DNA",
  "EQ",
  "EU",
  "FAQ",
  "GDP",
  "GPS",
  "HR",
  "ID",
  "IQ",
  "ISO",
  "IT",
  "KPI",
  "MBA",
  "NASA",
  "NATO",
  "NGO",
  "PDF",
  "PR",
  "ROI",
  "SMS",
  "TV",
  "UK",
  "UN",
  "UNESCO",
  "UNICEF",
  "URL",
  "US",
  "USA",
  "USB",
  "VAT",
  "VIP",
  "VN",
  "VND",
  "WHO",
  "WTO",
]);

// High-frequency English words that could otherwise look phonotactically similar to unaccented Vietnamese
const COMMON_ENGLISH_WORDS = new Set([
  "the",
  "and",
  "for",
  "that",
  "with",
  "this",
  "from",
  "have",
  "are",
  "was",
  "were",
  "been",
  "will",
  "would",
  "could",
  "should",
  "about",
  "into",
  "over",
  "after",
  "before",
  "between",
  "under",
  "your",
  "their",
  "there",
  "where",
  "when",
  "what",
  "which",
  "who",
  "how",
  "why",
  "all",
  "any",
  "some",
  "more",
  "most",
  "very",
  "just",
  "only",
  "also",
  "back",
  "even",
  "still",
  "well",
  "good",
  "great",
  "best",
  "better",
  "new",
  "first",
  "last",
  "next",
  "own",
  "same",
  "other",
  "many",
  "much",
  "each",
  "every",
  "both",
  "few",
  "share",
  "shared",
  "by",
  "of",
  "to",
  "in",
  "on",
  "at",
  "is",
  "it",
  "as",
  "be",
  "or",
  "an",
  "we",
  "us",
  "he",
  "she",
  "you",
  "they",
  "our",
  "his",
  "her",
  "its",
  "my",
  "not",
  "no",
  "but",
  "if",
  "so",
  "up",
  "out",
  "off",
  "down",
  "book",
  "books",
  "chapter",
  "part",
  "page",
  "pages",
  "edition",
  "press",
  "news",
  "publishing",
  "publisher",
  "copyright",
  "rights",
  "reserved",
  "author",
  "introduction",
  "preface",
  "contents",
  "table",
  "index",
  "appendix",
  "summary",
  "review",
  "world",
  "life",
  "time",
  "people",
  "person",
  "human",
  "mind",
  "power",
  "think",
  "thinking",
  "work",
  "working",
  "way",
  "ways",
  "make",
  "making",
  "made",
  "take",
  "give",
  "find",
  "know",
  "learn",
  "read",
  "reading",
  "write",
  "writing",
  "story",
  "guide",
  "art",
  "key",
  "universal",
  "secret",
  "success",
  "habit",
  "habits",
  "atomic",
  "friends",
  "influence",
  "win",
  "winning",
  "dale",
  "carnegie",
  "harvard",
  "business",
  "marketing",
  "management",
  "leadership",
  "psychology",
  "philosophy",
  "science",
  "history",
  "digital",
  "online",
  "website",
  "email",
  "internet",
  "free",
  "download",
  "ebook",
  "audio",
  "audiobook",
  "podcast",
  "video",
  "channel",
  "youtube",
  "facebook",
  "google",
  "apple",
  "microsoft",
  "amazon",
  "english",
  "american",
  "london",
  "york",
  "dot",
  "com",
  "org",
  "net",
  "edu",
  "gov",
  "info",
  "site",
  "blog",
  "web",
  "app",
]);

const VN_VOWEL_CHARS =
  "aàáảãạăằắẳẵặâầấẩẫậeèéẻẽẹêềếểễệiìíỉĩịoòóỏõọôồốổỗộơờớởỡợuùúủũụưừứửữựyỳýỷỹỵAÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬEÈÉẺẼẸÊỀẾỂỄỆIÌÍỈĨỊOÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢUÙÚỦŨỤƯỪỨỬỮỰYỲÝỶỸỴ";

function isVnVowel(ch: string): boolean {
  return ch.length === 1 && VN_VOWEL_CHARS.includes(ch);
}

/**
 * Splits a joined Vietnamese string (e.g. "ĐẮCNHÂNTÂM") into natural Vietnamese syllables ("ĐẮC NHÂN TÂM")
 * using Vietnamese onset + vowel nucleus + coda phonotactics.
 */
function splitJoinedVietnameseSyllables(joined: string): string {
  const s = joined;
  const len = s.length;
  const syllables: string[] = [];
  let i = 0;

  const onsets3 = ["ngh"];
  const onsets2 = ["ng", "nh", "ch", "gh", "gi", "kh", "ph", "qu", "th", "tr"];
  const codas2 = ["ch", "ng", "nh"];
  const codas1 = new Set(["c", "m", "n", "p", "t"]);

  while (i < len) {
    const start = i;
    const lowerRest = s.slice(i).toLowerCase();

    // 1. Optional initial consonant onset
    if (!isVnVowel(s[i])) {
      if (onsets3.some((o) => lowerRest.startsWith(o))) {
        i += 3;
      } else if (onsets2.some((o) => lowerRest.startsWith(o))) {
        // Special case: "gi" followed by consonant or end means "i" is actually the vowel nucleus (e.g., "gìn", "gỉ")
        if (lowerRest.startsWith("gi") && (i + 2 >= len || !isVnVowel(s[i + 2]))) {
          i += 1;
        } else {
          i += 2;
        }
      } else {
        i += 1;
      }
    }

    // 2. Vowel nucleus (1 to 3 vowels)
    const vowelStart = i;
    while (i < len && isVnVowel(s[i]) && i - vowelStart < 3) {
      i++;
    }

    // If no vowel was consumed, avoid infinite loop
    if (i === start) {
      i++;
      syllables.push(s.slice(start, i));
      continue;
    }

    // 3. Optional final coda (only consume if NOT followed by a vowel that needs it as onset)
    if (i < len && !isVnVowel(s[i])) {
      const remLower = s.slice(i).toLowerCase();
      const matchedCoda2 = codas2.find((c) => remLower.startsWith(c));
      if (matchedCoda2) {
        const afterCoda2 = i + 2;
        // Consume 2-char coda if end of string OR next char is a consonant (starting the next syllable)
        if (afterCoda2 >= len || !isVnVowel(s[afterCoda2])) {
          i += 2;
        }
      } else if (codas1.has(remLower[0])) {
        const afterCoda1 = i + 1;
        // Consume 1-char coda if end of string OR next char is NOT a vowel
        // Special check: if this char + next char form a 2-char onset followed by vowel (e.g. "nh" + vowel), don't take it as coda!
        const nextTwo = remLower.slice(0, 2);
        const startsNextOnset2 =
          onsets2.includes(nextTwo) && afterCoda1 + 1 < len && isVnVowel(s[afterCoda1 + 1]);
        if (!startsNextOnset2 && (afterCoda1 >= len || !isVnVowel(s[afterCoda1]))) {
          i += 1;
        }
      }
    }

    syllables.push(s.slice(start, i));
  }

  return syllables.join(" ");
}

/**
 * Reconstructs spaced-out single-letter PDF headings like:
 * - "Đ Ắ C N H Â N T Â M" -> "ĐẮC NHÂN TÂM"
 * - "Đ Ắ C  N H Â N  T Â M" -> "ĐẮC NHÂN TÂM"
 * - "C H A P T E R  O N E" -> "CHAPTER ONE"
 * Leaves normal prose untouched by requiring >= 4 consecutive single-letter tokens.
 */
export function collapseSpacedLetters(input: string): string {
  // First handle runs that preserve double-space word boundaries (e.g. "Đ Ắ C  N H Â N")
  let text = input.replace(
    /(?<![A-Za-zÀ-ỹ])(?:[A-Za-zÀ-ỹ] ){2,}[A-Za-zÀ-ỹ](?![A-Za-zÀ-ỹ])/g,
    (match) => {
      const letters = match.split(" ");
      // Only collapse 4+ letters, OR 3+ all-uppercase letters (like "T Â M" in "Đ Ắ C  N H Â N  T Â M")
      const allUpper = letters.every((ch) => ch === ch.toUpperCase() && ch !== ch.toLowerCase());
      if (letters.length < 4 && !(letters.length >= 3 && allUpper)) {
        return match;
      }
      const joined = letters.join("");
      if (VIETNAMESE_DIACRITICS_RE.test(joined) && joined.length >= 6) {
        return splitJoinedVietnameseSyllables(joined);
      }
      return joined;
    },
  );

  // Clean up any leftover double spaces from reconstructed headings
  text = text.replace(/\s{2,}/g, " ");
  return text;
}

/**
 * Checks whether an ASCII token is clearly an English/foreign word rather than an unaccented Vietnamese word.
 */
export function isClearlyEnglishWord(rawWord: string): boolean {
  const cleaned = rawWord.replace(/^[^A-Za-zÀ-ỹ]+|[^A-Za-zÀ-ỹ]+$/g, "");
  if (!cleaned || cleaned.length < 2) return false;

  // Contains Vietnamese diacritics -> definitely Vietnamese
  if (VIETNAMESE_DIACRITICS_RE.test(cleaned)) return false;

  // Must be pure ASCII letters (optionally internal apostrophe/hyphen like "don't", "self-help")
  if (!/^[A-Za-z]+(?:['’-][A-Za-z]+)*$/.test(cleaned)) return false;

  const lower = cleaned.toLowerCase();

  if (COMMON_ENGLISH_WORDS.has(lower)) return true;

  // Contains letters absent from standard Vietnamese orthography
  if (/[fjwz]/.test(lower)) return true;

  // Apostrophe contractions ("don't", "it's", "world's")
  if (/['’]/.test(lower)) return true;

  // Vietnamese words NEVER end with these consonants
  if (/[bdfklqrsvwxz]$/.test(lower)) return true;
  if (/(?<!n)g$/.test(lower)) return true;
  if (/(?<![cnptkg])h$/.test(lower)) return true;

  // Double consonants never exist in Vietnamese syllables
  if (/([bcdfghjklmnpqrstvwxz])\1/.test(lower)) return true;

  // Impossible consonant clusters in Vietnamese
  if (/(sh|wh|ck|kn|wr|ght|st|sp|sc|sk|sl|sm|sn|sw|br|cr|dr|fr|gr|pr|bl|cl|fl|gl|pl|str|spr|scr|tch|dge|tion|sion|ment|ness|less|able|ible|ous|ive|ing)/.test(lower)) {
    return true;
  }

  // Double 'ee' or 'oo' vowels don't appear in standard Vietnamese (except rare loanwords)
  if (/(ee|oo|ea|ou|ow|ey|ay|oy|aw|ew|ie$)/.test(lower)) return true;

  // Multi-syllable ASCII word (> 7 letters without Vietnamese diacritics, e.g., "Carnegie", "Universal")
  if (lower.length >= 8) return true;

  return false;
}

/**
 * Determines whether a sentence or segment is predominantly English.
 */
export function isPredominantlyEnglish(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  // Any Vietnamese diacritic immediately marks the text as Vietnamese (or Vietnamese-dominant)
  if (VIETNAMESE_DIACRITICS_RE.test(trimmed)) return false;

  const words = trimmed
    .split(/[\s,.;:!?()[\]"'“”‘’—–-]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && LETTER_CHAR_RE.test(w));

  if (words.length === 0) return false;

  let englishCount = 0;
  for (const word of words) {
    if (isClearlyEnglishWord(word)) {
      englishCount++;
    }
  }

  // Single clearly English word (e.g. "Preface", "Introduction") or >= 50% English words
  if (words.length === 1) return englishCount === 1;
  return englishCount >= Math.ceil(words.length * 0.5);
}

function toTitleCaseWord(word: string): string {
  if (!word) return word;
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/**
 * Normalizes ALL-CAPS words (3+ letters, excluding real acronyms like CEO/PDF/AI)
 * to Title Case so TTS engines read them as natural words instead of spelling letter-by-letter.
 */
function normalizeAllCapsWords(text: string): string {
  return text.replace(
    /(?<![A-Za-zÀ-ỹ])([A-ZÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ]{3,})(?![A-Za-zÀ-ỹ])/g,
    (word) => {
      if (KEEP_ACRONYMS.has(word)) return word;
      return toTitleCaseWord(word);
    },
  );
}

/**
 * Cleans URLs, domains, emails, copyright symbols, spaced-out headings, and ALL-CAPS words
 * so both Neural TTS and Device TTS pronounce text smoothly without spelling out letters.
 */
export function normalizeTextForSpeech(raw: string): string {
  if (!raw) return "";

  let text = raw
    // Strip copyright/trademark/bullet noise
    .replace(/[©®™•▪◦●■□§†‡~|]/g, " ")
    // Collapse spaced-out single letters (e.g. "Đ Ắ C N H Â N T Â M")
    .replace(/\u00A0/g, " ");

  text = collapseSpacedLetters(text);

  const isEnglishContext = isPredominantlyEnglish(
    text.replace(/https?:\/\/\S+/gi, "").replace(/\bwww\.\S+/gi, ""),
  );
  const dotWord = isEnglishContext ? " dot " : " chấm ";
  const atWord = isEnglishContext ? " at " : " a còng ";

  // Clean emails (e.g., info@firstnews.com.vn -> info a còng firstnews chấm com chấm vn)
  text = text.replace(
    /\b([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+)\b/g,
    (_m, user: string, domain: string) =>
      `${user.replace(/[._-]+/g, " ")}${atWord}${domain.split(".").join(dotWord)}`,
  );

  // Clean full URLs (e.g., http://sachvui.com/abc -> sachvui chấm com)
  text = text.replace(
    /https?:\/\/(?:www\.)?([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+)(?:\/[^\s),;]*)?/gi,
    (_m, domain: string) => domain.split(".").join(dotWord),
  );

  // Clean bare www domains (e.g., www.firstnews.com.vn -> firstnews chấm com chấm vn)
  text = text.replace(
    /\bwww\.([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+)(?:\/[^\s),;]*)?/gi,
    (_m, domain: string) => domain.split(".").join(dotWord),
  );

  // Split CamelCase English tokens (e.g., "FirstNews" -> "First News"), keeping iPhone/iPad/YouTube intact
  text = text.replace(/\b([A-Z][a-z]{2,})([A-Z][a-z]{2,})\b/g, (match, a: string, b: string) => {
    if (match === "YouTube" || match === "LinkedIn" || match === "PowerPoint") return match;
    return `${a} ${b}`;
  });

  // Replace word-to-word slashes so TTS doesn't choke
  text = text.replace(/([A-Za-zÀ-ỹ])\/([A-Za-zÀ-ỹ])/g, "$1, $2");

  // Normalize ALL-CAPS words so TTS never spells them letter-by-letter
  text = normalizeAllCapsWords(text);

  return text
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export interface BilingualRun {
  text: string;
  lang: "vi" | "en";
}

/**
 * Splits a normalized sentence into contiguous Vietnamese and English phrase runs.
 * Used by Device TTS (instant zero-latency voice switching) to pronounce embedded English
 * phrases like "First News", "Dale Carnegie", or "Share by" in English rather than Vietnamese.
 */
export function splitSentenceIntoBilingualRuns(sentence: string): BilingualRun[] {
  const trimmed = sentence.trim();
  if (!trimmed) return [];

  if (isPredominantlyEnglish(trimmed)) {
    return [{ text: trimmed, lang: "en" }];
  }

  // Tokenize preserving whitespace and punctuation attached to words
  const tokens = trimmed.split(/\s+/);
  const tokenLangs: Array<"vi" | "en" | "neutral"> = tokens.map((tok) => {
    const bare = tok.replace(/^[^A-Za-zÀ-ỹ0-9]+|[^A-Za-zÀ-ỹ0-9]+$/g, "");
    if (!bare || /^\d+$/.test(bare)) return "neutral";
    if (VIETNAMESE_DIACRITICS_RE.test(bare)) return "vi";
    if (isClearlyEnglishWord(bare)) return "en";
    // Short connectors ("by", "of", "the", "and", "in", "to", "for", "on", "at", "a") stay neutral until neighbor check
    if (/^(a|an|of|to|in|on|at|by|or|for|the|and|dot|com|org|net|edu)$/i.test(bare)) {
      return "neutral";
    }
    return "vi";
  });

  // Propagate English to neutral connectors between English tokens (avoid stealing Vietnamese "a còng")
  for (let i = 0; i < tokenLangs.length; i++) {
    if (tokenLangs[i] === "neutral") {
      const bare = tokens[i].toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
      const nextBare = i + 1 < tokens.length ? tokens[i + 1].toLowerCase() : "";
      if (bare === "a" && nextBare.startsWith("còng")) {
        tokenLangs[i] = "vi";
        continue;
      }
      const prevEn = i > 0 && tokenLangs[i - 1] === "en";
      const nextEn = i + 1 < tokenLangs.length && tokenLangs[i + 1] === "en";
      if ((prevEn && nextEn) || (prevEn && /^(by|of|to|in|on|at|for|dot|com|org|net|edu)$/i.test(bare))) {
        tokenLangs[i] = "en";
      } else {
        tokenLangs[i] = "vi";
      }
    }
  }

  const runs: BilingualRun[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const lang: "vi" | "en" = tokenLangs[i] === "en" ? "en" : "vi";
    const last = runs[runs.length - 1];
    if (last && last.lang === lang) {
      last.text += ` ${tokens[i]}`;
    } else {
      runs.push({ text: tokens[i], lang });
    }
  }

  return runs;
}

/**
 * Splits a multi-sentence paragraph into language-homogeneous runs at sentence boundaries
 * (so a pure-English sentence inside a Vietnamese paragraph uses the English Neural voice,
 * while Vietnamese sentences stay smoothly in Nam Minh / Hoài My without mid-sentence jumps).
 */
export function splitParagraphBySentenceLanguage(text: string): BilingualRun[] {
  const normalized = normalizeTextForSpeech(text);
  if (!normalized) return [];

  if (isPredominantlyEnglish(normalized)) {
    return [{ text: normalized, lang: "en" }];
  }

  const sentences = normalized.match(/[^.!?…]+[.!?…]+(?:\s+|$)|[^.!?…]+$/g) || [normalized];
  const runs: BilingualRun[] = [];

  for (const rawSentence of sentences) {
    const s = rawSentence.trim();
    if (!s) continue;
    const lang: "vi" | "en" = isPredominantlyEnglish(s) ? "en" : "vi";
    const last = runs[runs.length - 1];
    if (last && last.lang === lang) {
      last.text += ` ${s}`;
    } else {
      runs.push({ text: s, lang });
    }
  }

  return runs.length > 0 ? runs : [{ text: normalized, lang: "vi" }];
}
