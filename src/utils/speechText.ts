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

// ---------------------------------------------------------------------------
// Vietnamese PDF Orthographic Repair (e.g. "T ướng" -> "Tướng", "Ng ười" -> "Người")
// ---------------------------------------------------------------------------

const VN_ONSETS_SET = new Set([
  "",
  "b",
  "c",
  "ch",
  "d",
  "đ",
  "g",
  "gh",
  "gi",
  "h",
  "k",
  "kh",
  "l",
  "m",
  "n",
  "ng",
  "ngh",
  "nh",
  "p",
  "ph",
  "qu",
  "r",
  "s",
  "t",
  "th",
  "tr",
  "v",
  "x",
]);

const VN_NON_EMPTY_ONSETS = new Set(
  Array.from(VN_ONSETS_SET).filter((o) => o.length > 0),
);

const VN_VALID_NUCLEI = new Set([
  // Single vowels
  "a",
  "ă",
  "â",
  "e",
  "ê",
  "i",
  "o",
  "ô",
  "ơ",
  "u",
  "ư",
  "y",
  // Diphthongs
  "ai",
  "ao",
  "au",
  "âu",
  "ay",
  "ây",
  "eo",
  "êu",
  "ia",
  "iê",
  "iu",
  "oa",
  "oă",
  "oe",
  "oi",
  "ôi",
  "ơi",
  "oo",
  "ua",
  "uă",
  "uâ",
  "uê",
  "ui",
  "uô",
  "uơ",
  "uy",
  "ưa",
  "ươ",
  "ưu",
  "yê",
  // Triphthongs
  "iêu",
  "oai",
  "oao",
  "oay",
  "oeo",
  "uai",
  "uao",
  "uay",
  "uây",
  "uôi",
  "uya",
  "uyê",
  "uyu",
  "ươi",
  "ươu",
  "yêu",
]);

const VN_VALID_CODAS = new Set(["", "c", "ch", "m", "n", "ng", "nh", "p", "t"]);

// Nuclei that MUST be followed by a consonant coda (cannot stand as an open syllable)
const VN_REQUIRE_CODA_NUCLEI = new Set(["ă", "â", "iê", "oă", "oo", "uă", "uâ", "uô", "ươ", "uyê", "yê"]);

// Nuclei ending in off-glides (i/y/o/u) that CANNOT take a final consonant coda
const VN_OPEN_ONLY_NUCLEI = new Set([
  "ai",
  "ao",
  "au",
  "âu",
  "ay",
  "ây",
  "eo",
  "êu",
  "ia",
  "iu",
  "oi",
  "ôi",
  "ơi",
  "ua",
  "ui",
  "ưa",
  "ưu",
  "iêu",
  "oai",
  "oao",
  "oay",
  "oeo",
  "uai",
  "uao",
  "uay",
  "uây",
  "uôi",
  "uya",
  "uyu",
  "ươi",
  "ươu",
  "yêu",
]);

// Broken Vietnamese vowel/medial rhymes that NEVER exist as standalone Vietnamese words
const BROKEN_VN_RHYMES = new Set([
  "ởng",
  "ớng",
  "ờng",
  "ợng",
  "ơng",
  "ỡn",
  "ợc",
  "ớc",
  "ờn",
  "ợn",
  "ớm",
  "ợm",
  "ợt",
  "ời",
  "ới",
  "ướng",
  "ưởng",
  "ượng",
  "ường",
  "ược",
  "ười",
  "ưới",
  "ượn",
  "ườn",
  "ướn",
  "ướm",
  "ượm",
  "ướt",
  "ượt",
  "ếng",
  "ệt",
  "ến",
  "ết",
  "ểu",
  "ễn",
  "ềm",
  "ền",
  "ều",
  "ện",
  "ộc",
  "ốn",
  "ổi",
  "ối",
  "ồng",
  "ỗi",
  "ận",
  "iệt",
  "iếng",
  "uyển",
  "uyện",
  "uyết",
  "uyên",
  "uyễn",
  "uyền",
]);

// Label nouns that commonly precede a single uppercase letter identifier (e.g., "nhóm B ở tầng 2")
const LABEL_CLASSIFIER_WORDS = new Set([
  "nhóm",
  "loại",
  "hạng",
  "mục",
  "câu",
  "phần",
  "điểm",
  "hình",
  "bảng",
  "vitamin",
  "tầng",
  "khu",
  "khối",
  "đội",
  "lớp",
  "tòa",
  "căn",
  "lô",
  "cỡ",
  "size",
  "cấp",
  "bậc",
  "hệ",
  "chữ",
  "biến",
  "trục",
  "góc",
  "cạnh",
  "đoạn",
  "tia",
  "gen",
  "máu",
  "phim",
  "bài",
  "đề",
  "mã",
  "ca",
  "kênh",
  "tuyến",
  "bến",
  "cổng",
  "ga",
  "số",
  "phòng",
  "xe",
  "máy",
]);

const SHORT_EN_WORDS = new Set([
  "a",
  "an",
  "as",
  "at",
  "be",
  "by",
  "do",
  "go",
  "he",
  "hi",
  "if",
  "in",
  "is",
  "it",
  "me",
  "my",
  "no",
  "of",
  "ok",
  "on",
  "or",
  "so",
  "to",
  "up",
  "us",
  "we",
  "the",
  "and",
  "for",
  "not",
  "but",
  "you",
  "are",
  "was",
  "has",
  "had",
  "can",
  "did",
  "get",
  "man",
  "men",
  "new",
  "now",
  "old",
  "one",
  "our",
  "out",
  "own",
  "put",
  "run",
  "say",
  "see",
  "she",
  "too",
  "two",
  "use",
  "way",
  "who",
  "why",
  "yes",
  "yet",
]);

// Common standalone Vietnamese words starting with vowels or h/r/g/u that could follow an uppercase label ("nhóm B ở đây", "hạng C hay")
const COMMON_STANDALONE_AFTER_LABEL = new Set([
  "a",
  "à",
  "á",
  "ả",
  "ạ",
  "ai",
  "ám",
  "an",
  "án",
  "anh",
  "ánh",
  "ảnh",
  "ao",
  "áo",
  "ảo",
  "áp",
  "át",
  "ắc",
  "ăn",
  "ắt",
  "âm",
  "ầm",
  "ấm",
  "ẩm",
  "ân",
  "ẩn",
  "ấn",
  "ấp",
  "ất",
  "âu",
  "ấu",
  "ấy",
  "e",
  "é",
  "ẻ",
  "em",
  "eo",
  "ép",
  "ê",
  "ế",
  "ếch",
  "êm",
  "i",
  "im",
  "in",
  "ít",
  "o",
  "ó",
  "ò",
  "ỏ",
  "ọc",
  "oi",
  "om",
  "on",
  "ong",
  "óng",
  "óp",
  "ô",
  "ố",
  "ồ",
  "ổ",
  "ộ",
  "ốc",
  "ôi",
  "ối",
  "ôm",
  "ốm",
  "ôn",
  "ồn",
  "ổn",
  "ông",
  "ống",
  "ốp",
  "ốt",
  "ơ",
  "ờ",
  "ớ",
  "ở",
  "ợ",
  "ơi",
  "ớt",
  "u",
  "ú",
  "ù",
  "ủ",
  "ụ",
  "ùa",
  "ủa",
  "ủi",
  "ung",
  "úng",
  "ủng",
  "úp",
  "út",
  "uy",
  "ư",
  "ừ",
  "ứ",
  "ưa",
  "ức",
  "ưng",
  "ứng",
  "ước",
  "ướt",
  "ưu",
  "y",
  "ý",
  "yên",
  "yêu",
  "yếu",
  "hay",
  "hai",
  "hơn",
  "hết",
  "học",
  "hỏi",
  "họ",
  "hành",
  "hàng",
  "hóa",
  "họp",
  "hạt",
  "hẹp",
  "hiểu",
  "hiện",
  "hướng",
  "hơi",
  "ra",
  "rất",
  "rõ",
  "rồi",
  "rộng",
  "riêng",
  "gần",
  "gồm",
  "gọi",
  "giữ",
  "giúp",
  "gặp",
  "gửi",
  "gây",
  "gia",
  "giá",
  "giải",
  "giảm",
  "giao",
  "giáo",
  "giới",
  "giờ",
  "giống",
  "giàu",
  "giỏi",
]);

function stripVnTone(word: string): {
  base: string;
  toneCount: number;
  tone: "none" | "sac" | "huyen" | "hoi" | "nga" | "nang";
} {
  const nfd = word.toLowerCase().normalize("NFD");
  let out = "";
  let toneCount = 0;
  let tone: "none" | "sac" | "huyen" | "hoi" | "nga" | "nang" = "none";

  for (let i = 0; i < nfd.length; i++) {
    const code = nfd.charCodeAt(i);
    if (code === 0x0301) {
      toneCount++;
      tone = "sac";
    } else if (code === 0x0300) {
      toneCount++;
      tone = "huyen";
    } else if (code === 0x0309) {
      toneCount++;
      tone = "hoi";
    } else if (code === 0x0303) {
      toneCount++;
      tone = "nga";
    } else if (code === 0x0323) {
      toneCount++;
      tone = "nang";
    } else {
      out += nfd[i];
    }
  }

  return { base: out.normalize("NFC"), toneCount, tone };
}

/**
 * Validates whether a candidate string conforms strictly to standard Vietnamese syllable phonotactics.
 */
export function isValidVietnameseSyllable(candidate: string): boolean {
  if (!candidate || candidate.length < 1 || candidate.length > 8) return false;
  if (!/^[a-zA-ZàáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ]+$/.test(candidate)) {
    return false;
  }

  const { base, toneCount, tone } = stripVnTone(candidate);
  // A Vietnamese syllable can NEVER carry more than one tone mark
  if (toneCount > 1) return false;

  // Reject letters absent from Vietnamese orthography
  if (/[fjwz]/.test(base)) return false;

  // Extract onset (longest valid consonant onset, carefully handling gi + vowel and qu + vowel)
  let onset = "";
  let rest = base;

  if (rest.startsWith("ngh")) {
    onset = "ngh";
    rest = rest.slice(3);
  } else if (rest.startsWith("qu")) {
    onset = "qu";
    rest = rest.slice(2);
  } else if (rest.startsWith("gi")) {
    // "gi" is onset + vowel "i" when followed by a consonant or end (e.g. "gìn", "gỉ", "giữ" -> "gi" + "ữ")
    if (rest.length === 2 || !isVnVowel(rest[2])) {
      onset = "g";
      rest = rest.slice(1);
    } else {
      onset = "gi";
      rest = rest.slice(2);
    }
  } else if (/^(ch|gh|kh|ng|nh|ph|th|tr)/.test(rest)) {
    onset = rest.slice(0, 2);
    rest = rest.slice(2);
  } else if (rest.length > 0 && !isVnVowel(rest[0])) {
    onset = rest[0];
    rest = rest.slice(1);
  }

  if (!VN_ONSETS_SET.has(onset)) return false;

  // Extract vowel nucleus (1 to 3 vowels)
  let vEnd = 0;
  while (vEnd < rest.length && isVnVowel(rest[vEnd])) {
    vEnd++;
  }
  const nucleus = rest.slice(0, vEnd);
  const coda = rest.slice(vEnd);

  if (!nucleus || !VN_VALID_NUCLEI.has(nucleus)) return false;
  if (!VN_VALID_CODAS.has(coda)) return false;

  // Vietnamese orthographic onset-vowel compatibility rules
  const firstV = nucleus[0];
  if (onset === "k" || onset === "gh" || onset === "ngh") {
    if (firstV !== "e" && firstV !== "ê" && firstV !== "i" && firstV !== "y") {
      return false;
    }
  }
  if (onset === "c" || onset === "g" || onset === "ng") {
    if (firstV === "e" || firstV === "ê") return false;
    if ((onset === "c" || onset === "ng") && (firstV === "i" || firstV === "y")) {
      return false;
    }
  }

  // Open vs closed syllable constraints
  if (VN_REQUIRE_CODA_NUCLEI.has(nucleus) && !coda) return false;
  if (VN_OPEN_ONLY_NUCLEI.has(nucleus) && coda) return false;

  // Entering-tone rule: syllables ending in c, ch, p, t can ONLY have sắc or nặng tone
  if (coda === "c" || coda === "ch" || coda === "p" || coda === "t") {
    if (tone !== "sac" && tone !== "nang") return false;
  }

  // "ch" and "nh" codas only follow a, ê, i, y, oa, uê, uy
  if (coda === "ch" || coda === "nh") {
    if (!/^(a|ê|i|y|oa|uê|uy)$/.test(nucleus)) return false;
  }

  return true;
}

function isTitleOrLowerOnset(token: string): boolean {
  if (!token || token.length > 3) return false;
  const lower = token.toLowerCase();
  if (!VN_NON_EMPTY_ONSETS.has(lower)) return false;
  // Allow all-lowercase ("t", "ch", "ng", "ngh") or Title-case ("T", "Ch", "Ng", "Ngh", "Đ")
  // Reject 2+ ALL-CAPS acronyms ("TV", "VN", "PR", "HR", "PH", "CH")
  if (token.length >= 2 && token === token.toUpperCase()) return false;
  return true;
}

function repairBrokenVietnameseWordsPass(
  text: string,
  mode: "onsetAndMedial" | "coda",
): string {
  // Split while preserving exact whitespace and punctuation separators
  const parts = text.split(/(\s+)/);
  if (parts.length < 3) return text;

  const out: string[] = [];
  let i = 0;

  while (i < parts.length) {
    const cur = parts[i];
    const space = parts[i + 1];
    const next = parts[i + 2];

    // Check candidate pair: wordToken + single space + wordToken
    if (space === " " && cur && next) {
      // Separate leading punctuation on cur and trailing punctuation on next
      const leftMatch = cur.match(/^([^A-Za-zÀ-ỹ0-9]*)([A-Za-zÀ-ỹ]+)$/);
      const rightMatch = next.match(
        /^([a-zàáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]+)([^A-Za-zÀ-ỹ0-9]*)$/,
      );

      if (leftMatch && rightMatch) {
        const [, leadPunct, leftWord] = leftMatch;
        const [, rightWord, trailPunct] = rightMatch;
        const combined = leftWord + rightWord;

        // Look at preceding non-whitespace token to detect sentence starts & label nouns
        const prevNonSpace = out.length >= 2 ? out[out.length - 2] : "";
        const isAtSentenceStart =
          leadPunct.length > 0 ||
          prevNonSpace === "" ||
          /[.!?…:;—–(\[“"'-]$/.test(prevNonSpace);
        const prevLowerWord = prevNonSpace
          .replace(/^[^A-Za-zÀ-ỹ]+|[^A-Za-zÀ-ỹ]+$/g, "")
          .toLowerCase();

        let shouldMerge = false;

        if (mode === "onsetAndMedial") {
          // CASE 1: Broken initial consonant onset + lowercase continuation
          // e.g., "T ướng" -> "Tướng", "T rước" -> "Trước", "Ch úng" -> "Chúng", "Ng ười" -> "Người", "c ủa" -> "của"
          if (isTitleOrLowerOnset(leftWord) && isValidVietnameseSyllable(combined)) {
            const isSingleUpper =
              leftWord.length === 1 &&
              leftWord === leftWord.toUpperCase() &&
              leftWord !== leftWord.toLowerCase();

            if (!isSingleUpper) {
              shouldMerge = true;
            } else if (isAtSentenceStart) {
              shouldMerge = true;
            } else if (
              !LABEL_CLASSIFIER_WORDS.has(prevLowerWord) &&
              !COMMON_STANDALONE_AFTER_LABEL.has(rightWord)
            ) {
              shouldMerge = true;
            }
          }

          // CASE 2: Broken medial/vowel nucleus split (e.g. "tư ởng" -> "tưởng", "ngư ời" -> "người", "ti ếng" -> "tiếng")
          if (
            !shouldMerge &&
            leftWord.length >= 2 &&
            BROKEN_VN_RHYMES.has(rightWord) &&
            isVnVowel(leftWord[leftWord.length - 1]) &&
            stripVnTone(leftWord).toneCount === 0 &&
            isValidVietnameseSyllable(combined)
          ) {
            shouldMerge = true;
          }
        } else {
          // CASE 3: Broken final coda / off-glide split (e.g. "khôn g" -> "không", "thàn h" -> "thành", "đượ c" -> "được", "ngườ i" -> "người")
          // Lookahead guard: never steal rightWord if it can actually start the following word!
          const nextAfterSpace = parts[i + 3] === " " ? parts[i + 4] ?? "" : "";
          const nextAfterWord = nextAfterSpace.match(
            /^([a-zàáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]+)/,
          )?.[1];
          const rightStartsFollowingWord =
            Boolean(nextAfterWord) &&
            isTitleOrLowerOnset(rightWord) &&
            isValidVietnameseSyllable(rightWord + nextAfterWord);

          if (
            !rightStartsFollowingWord &&
            leftWord.length >= 2 &&
            !SHORT_EN_WORDS.has(leftWord.toLowerCase()) &&
            !isClearlyEnglishWord(leftWord) &&
            isValidVietnameseSyllable(combined)
          ) {
            const isPureCodaFragment = /^(c|g|h|m|n|p|t|ng|nh|ch)$/.test(rightWord);
            const isListItemTrail = /^[.)]$/.test(trailPunct);
            if (isPureCodaFragment && !isListItemTrail) {
              if (
                VIETNAMESE_DIACRITICS_RE.test(leftWord) ||
                !isValidVietnameseSyllable(leftWord)
              ) {
                shouldMerge = true;
              }
            } else if (
              (rightWord === "i" || rightWord === "u") &&
              !isListItemTrail &&
              !isValidVietnameseSyllable(leftWord)
            ) {
              shouldMerge = true;
            }
          }
        }

        if (shouldMerge) {
          out.push(`${leadPunct}${combined}${trailPunct}`);
          i += 3;
          continue;
        }
      }
    }

    out.push(cur);
    i += 1;
  }

  return out.join("");
}

/**
 * Repairs Vietnamese syllables accidentally split by PDF font kerning, font-switching,
 * or decomposed Unicode diacritics (e.g. "T ướng" -> "Tướng", "Ng ười" -> "Người", "khôn g" -> "không").
 */
export function repairBrokenVietnameseWords(input: string): string {
  if (!input) return input;
  // Re-attach any floating combining diacritics and normalize to NFC first
  let text = input.replace(/\s+([\u0300-\u036f])/g, "$1").normalize("NFC");
  // Pass 1: repair broken consonant onsets & split medial vowels first (so "đó p hải" -> "đó phải")
  text = repairBrokenVietnameseWordsPass(text, "onsetAndMedial");
  // Pass 2: repair broken final codas & off-glides (e.g. "Tướn g" -> "Tướng", "khôn g" -> "không")
  text = repairBrokenVietnameseWordsPass(text, "coda");
  // Pass 3: second onset pass for rare doubly-split words like "T ướn g" -> "T ướng" -> "Tướng"
  text = repairBrokenVietnameseWordsPass(text, "onsetAndMedial");
  return text;
}

// ---------------------------------------------------------------------------
// Complete-Sentence Segmentation & Cross-Segment Boundary Rebalancing
// ---------------------------------------------------------------------------

const SENTENCE_TERMINAL_RE = /[.!?…:]["”'’)\]]*$/;
const CONTINUATION_START_RE =
  /^[a-zàáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ,;:.!?…”"’')\]—–-]/;
const NON_SENTENCE_ABBREV_RE =
  /(?:^|[\s(“"'])(?:Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|vs|etc|No|TP|Tp|GS|TS|PGS|ThS|BS|KS|VD|Tr|v\.v)\.$/i;

/**
 * Finds the character index immediately after the FIRST complete sentence ending
 * (including any attached closing quotes/brackets like `."` or `!)`) in `text`.
 * Returns -1 if no complete sentence terminator exists in `text`.
 */
export function findSentenceEndIndex(text: string): number {
  const len = text.length;
  for (let i = 0; i < len; i++) {
    const ch = text[i];
    if (ch !== "." && ch !== "!" && ch !== "?" && ch !== "…") continue;

    // Consume contiguous terminal punctuation (e.g., "...", "?!", "!!")
    let end = i + 1;
    while (end < len && (text[end] === "." || text[end] === "!" || text[end] === "?" || text[end] === "…")) {
      end++;
    }

    // Skip decimal numbers like 3.14 or 1.000
    if (
      ch === "." &&
      end === i + 1 &&
      i > 0 &&
      /\d/.test(text[i - 1]) &&
      end < len &&
      /\d/.test(text[end])
    ) {
      continue;
    }

    // Skip abbreviations like Mr., Dr., TP., GS., TS., v.v.
    if (ch === "." && end === i + 1) {
      const prefix = text.slice(Math.max(0, i - 10), end);
      if (NON_SENTENCE_ABBREV_RE.test(prefix)) {
        continue;
      }
    }

    // Consume attached closing quotes or brackets immediately following punctuation
    while (end < len && /["”'’)\]]/.test(text[end])) {
      end++;
    }

    // Valid sentence boundary must be at end of text OR followed by whitespace
    if (end >= len || /\s/.test(text[end])) {
      return end;
    }
  }
  return -1;
}

/**
 * Splits a paragraph into complete sentences (never breaking inside abbreviations or decimals).
 */
export function splitIntoCompleteSentences(paragraph: string): string[] {
  const cleaned = paragraph.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];

  const sentences: string[] = [];
  let rest = cleaned;

  while (rest.length > 0) {
    const endIdx = findSentenceEndIndex(rest);
    if (endIdx === -1 || endIdx >= rest.length) {
      sentences.push(rest.trim());
      break;
    }
    const piece = rest.slice(0, endIdx).trim();
    if (piece) sentences.push(piece);
    rest = rest.slice(endIdx).trim();
  }

  return sentences;
}

/**
 * Splits a paragraph into natural reading segments strictly at COMPLETE sentence boundaries.
 * - Normal multi-sentence paragraphs group up to `targetMaxChars` (~420 chars).
 * - Long single sentences (up to `hardMaxChars` = 950 chars) are NEVER chopped mid-sentence,
 *   ensuring the active yellow highlight always covers the entire sentence from start to period.
 * - Only extreme run-on sentences (> 950 chars without any period) split cleanly at a balanced
 *   clause separator (`;`, `:`, `—`, `,`) without ever leaving tiny orphan words.
 */
export function splitParagraphByCompleteSentences(
  paragraph: string,
  targetMaxChars = 420,
  hardMaxChars = 950,
): string[] {
  const cleaned = paragraph.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  if (cleaned.length <= targetMaxChars) return [cleaned];

  const sentences = splitIntoCompleteSentences(cleaned);
  const chunks: string[] = [];
  let current = "";

  const pushGiantSentence = (sentence: string) => {
    if (sentence.length <= hardMaxChars) {
      chunks.push(sentence);
      return;
    }
    // Split giant 950+ char run-on sentence only at balanced clause separators (; : — – ,)
    const clauses = sentence.split(/(?<=[;:—–,])\s+/);
    let piece = "";
    for (let i = 0; i < clauses.length; i++) {
      const clause = clauses[i];
      if (!piece) {
        piece = clause;
      } else if (piece.length + clause.length + 1 <= hardMaxChars) {
        piece = `${piece} ${clause}`;
      } else {
        chunks.push(piece);
        piece = clause;
      }
    }
    if (piece) {
      // Avoid leaving a tiny orphan tail (< 120 chars) by attaching it to the previous chunk
      if (piece.length < 120 && chunks.length > 0) {
        chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${piece}`;
      } else {
        chunks.push(piece);
      }
    }
  };

  for (const sentence of sentences) {
    if (!sentence) continue;
    if (!current) {
      if (sentence.length <= hardMaxChars) {
        current = sentence;
      } else {
        pushGiantSentence(sentence);
      }
    } else if (current.length + sentence.length + 1 <= targetMaxChars) {
      current = `${current} ${sentence}`;
    } else {
      chunks.push(current);
      if (sentence.length <= hardMaxChars) {
        current = sentence;
      } else {
        current = "";
        pushGiantSentence(sentence);
      }
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

export interface SentenceSegmentLike {
  id: string;
  index: number;
  pageNumber: number;
  text: string;
  isHeading?: boolean;
  continuesPrevious?: boolean;
}

const LIST_ITEM_START_RE = /^(?:\d{1,2}[.)]\s+|[•▪◦●■□–—-]\s+)/;
const UPPERCASE_START_RE =
  /^[A-ZÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ]/;

/**
 * Checks whether a line or segment begins with a numbered or bulleted list marker
 * (e.g. "1. ", "2. ", "1) ", "- ", "• ").
 */
export function isListItemStart(text: string): boolean {
  return LIST_ITEM_START_RE.test(text.trim());
}

/**
 * Rebalances segments so no prose segment ends mid-sentence when the next segment holds
 * the trailing words of that sentence (fixes both PDF page-break splits and older saved books
 * where a sentence like "...không hề | sai." was previously cut before its period).
 */
export function rebalanceSentenceSegments<T extends SentenceSegmentLike>(
  segments: T[],
  hardMaxChars = 1100,
): { segments: T[]; changed: boolean; remapIndex: (oldIdx: number) => number } {
  if (segments.length <= 1) {
    return { segments, changed: false, remapIndex: (idx) => idx };
  }

  const work: Array<T & { _origIndex: number }> = segments.map((seg, idx) => ({
    ...seg,
    text: seg.text.trim(),
    _origIndex: idx,
  }));

  let changed = false;

  for (let i = 0; i < work.length - 1; i++) {
    const cur = work[i];
    const next = work[i + 1];

    if (!cur.text || !next.text) continue;
    if (cur.isHeading || next.isHeading) continue;

    // Never glue a numbered/bulleted list item onto the previous paragraph or list item
    if (LIST_ITEM_START_RE.test(next.text)) continue;

    // If current segment is a numbered/bulleted list item, only pull a lowercase/explicit continuation
    if (
      LIST_ITEM_START_RE.test(cur.text) &&
      next.continuesPrevious !== true &&
      UPPERCASE_START_RE.test(next.text)
    ) {
      continue;
    }

    // Already ends cleanly on sentence-terminal punctuation -> nothing to pull forward
    if (SENTENCE_TERMINAL_RE.test(cur.text)) continue;

    // Only pull continuation words from `next` when `next` truly continues `cur`'s sentence
    const isCrossPageCapitalContinuation =
      next.pageNumber > cur.pageNumber &&
      cur.text.length >= 30 &&
      !LIST_ITEM_START_RE.test(cur.text) &&
      !/^(?:[-–—•▪◦●*]\s|\d+[.)]\s|(?:chương|phần|mục|bài|quyển|tập|hồi|chapter|part|section)\b)/i.test(
        next.text,
      );
    const isContinuation =
      next.continuesPrevious === true ||
      CONTINUATION_START_RE.test(next.text) ||
      isCrossPageCapitalContinuation;
    if (!isContinuation) continue;

    const endIdx = findSentenceEndIndex(next.text);

    if (endIdx !== -1 && endIdx < next.text.length) {
      const tail = next.text.slice(0, endIdx).trim();
      const remainder = next.text.slice(endIdx).trim();
      if (tail && cur.text.length + tail.length + 1 <= hardMaxChars) {
        const joiner = /^[,.;:!?…”"’')\]]/.test(tail) ? "" : " ";
        cur.text = `${cur.text}${joiner}${tail}`;
        next.text = remainder;
        changed = true;
      }
    } else if (cur.text.length + next.text.length + 1 <= hardMaxChars) {
      // Entire `next` segment finishes (or continues) `cur`'s sentence -> merge cleanly
      const joiner = /^[,.;:!?…”"’')\]]/.test(next.text) ? "" : " ";
      cur.text = `${cur.text}${joiner}${next.text}`;
      next.text = "";
      changed = true;
      // Re-check the same `cur` against the following segment if still unfinished
      work.splice(i + 1, 1);
      i--;
    }
  }

  const filtered = work.filter((seg) => seg.text.length > 0);
  if (filtered.length !== segments.length) {
    changed = true;
  }

  if (!changed) {
    return { segments, changed: false, remapIndex: (idx) => idx };
  }

  // Build mapping from old index -> new index so book.lastSegmentIndex stays accurate
  const oldToNew = new Map<number, number>();
  const finalSegments: T[] = filtered.map((item, newIdx) => {
    oldToNew.set(item._origIndex, newIdx);
    const { _origIndex: _ignored, ...rest } = item;
    return {
      ...(rest as unknown as T),
      index: newIdx,
    };
  });

  const remapIndex = (oldIdx: number): number => {
    if (finalSegments.length === 0) return 0;
    const clampedOld = Math.max(0, Math.min(oldIdx, segments.length - 1));
    for (let probe = clampedOld; probe >= 0; probe--) {
      const mapped = oldToNew.get(probe);
      if (mapped !== undefined) return mapped;
    }
    return 0;
  };

  return { segments: finalSegments, changed: true, remapIndex };
}

// ---------------------------------------------------------------------------
// Repeating PDF Running Header / Footer / Book Title Stripping
// ---------------------------------------------------------------------------

const STANDALONE_PAGE_MARKER_RE =
  /^[\s|·•▪◦●■□\-–—_=*~]*(?:(?:trang|tr\.?|page|p\.?)\s*)?\d{1,4}(?:\s*[/\\-]\s*\d{1,4})?[\s|·•▪◦●■□\-–—_=*~]*$/i;

const WATERMARK_FOOTER_RE =
  /(?:https?:\/\/|www\.|\.(?:com|vn|net|org|info)\b|\bebook\b|sachvui|thuviensach|dtv-ebook|tve-4u|chia sẻ ebook|sách điện tử)/i;

const CHAPTER_OPENER_RE =
  /^(?:chương|phần|mục|bài|quyển|tập|hồi|tiết|lời nói đầu|lời mở đầu|lời giới thiệu|lời tựa|dẫn nhập|kết luận|phụ lục|chapter|part|section|preface|introduction|prologue|epilogue|appendix)\b/i;

function isAllCapsTitleText(text: string): boolean {
  const letters = text.replace(/[^A-Za-zÀ-ỹ]/g, "");
  return letters.length >= 3 && letters === letters.toUpperCase();
}

/**
 * Produces a normalized comparison key for candidate PDF running headers/footers
 * (book titles, alternate-page titles, repeating chapter headers, watermarks).
 * Strips surrounding decorative glyphs and attached page numbers while preserving
 * chapter/part numbers (e.g. "Chương 1", "Phần 2").
 * Returns "" if the text is long or multi-sentence prose.
 */
export function canonicalRunningHeaderKey(raw: string): string {
  if (!raw) return "";
  const text = repairBrokenVietnameseWords(collapseSpacedLetters(raw))
    .replace(/\u00A0/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!text || text.length > 130) return "";

  // Never treat multi-sentence prose as a running header/footer
  const firstSentenceEnd = findSentenceEndIndex(text);
  if (firstSentenceEnd !== -1 && firstSentenceEnd < text.length - 2) {
    return "";
  }

  let key = text.toLowerCase().normalize("NFC");

  // Strip surrounding decorative glyphs (bars, bullets, dashes, stars, tildes)
  key = key.replace(
    /^[\s|·•▪◦●■□\-–—_=*~«»‹›<>]+|[\s|·•▪◦●■□\-–—_=*~«»‹›<>]+$/g,
    "",
  );

  // Strip leading page labels/numbers (e.g., "Trang 43 - ", "Page 12 | ", "43 ")
  // Preserves numbered list items like "1. Không chỉ trích" because of dot/paren check
  key = key.replace(
    /^(?:(?:trang|tr\.?|page|p\.?)\s*\d{1,4}|\d{1,4})(?:\s*[/\\-]\s*\d{1,4})?(?:\s*[-–—|·•:]\s*|\s+)(?=[a-zà-ỹ&])/i,
    "",
  );

  // Strip trailing page labels ("- Trang 43", "| Page 12")
  key = key.replace(
    /(?:\s*[-–—|·•:]\s*|\s+)(?:trang|tr\.?|page|p\.?)\s*\d{1,4}(?:\s*[/\\-]\s*\d{1,4})?$/i,
    "",
  );

  // Strip trailing bare page numbers unless preceded by chapter/part keywords
  if (
    !/(?:chương|phần|mục|bài|quyển|tập|hồi|tiết|điều|chapter|part|section|book|vol\.?|volume)\s+\d{1,4}$/i.test(
      key,
    )
  ) {
    key = key.replace(/(?:\s*[-–—|·•:]\s*|\s+)\d{1,4}(?:\s*[/\\-]\s*\d{1,4})?$/, "");
  }

  key = key
    .replace(/^[\s|·•▪◦●■□\-–—_=*~]+|[\s|·•▪◦●■□\-–—_=*~]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const letterCount = (key.match(/[a-zà-ỹ]/gi) || []).length;
  if (letterCount < 3) return "";

  return key;
}

/**
 * Detects and removes repeating PDF running headers/footers (such as book titles like
 * "ĐẮC NHÂN TÂM", alternate-page titles like "HOW TO WIN FRIENDS & INFLUENCE PEOPLE",
 * repeating chapter running heads, and page-number/watermark footers) that interrupt
 * continuous reading across page turns.
 *
 * Should be called BEFORE `rebalanceSentenceSegments` so removing mid-sentence running
 * titles allows split sentences across page breaks to stitch back seamlessly.
 */
export function stripRepeatingRunningHeaders<T extends SentenceSegmentLike>(
  segments: T[],
  bookTitle?: string,
): { segments: T[]; changed: boolean; remapIndex: (oldIdx: number) => number } {
  if (segments.length < 3) {
    return { segments, changed: false, remapIndex: (idx) => idx };
  }

  // Group segment indices per page so we know which segments sit at top/bottom page boundaries
  const pageIndicesMap = new Map<number, number[]>();
  for (let i = 0; i < segments.length; i++) {
    const p = segments[i].pageNumber;
    let arr = pageIndicesMap.get(p);
    if (!arr) {
      arr = [];
      pageIndicesMap.set(p, arr);
    }
    arr.push(i);
  }

  const pageFirstTwo = new Set<number>();
  const pageLastTwo = new Set<number>();
  const pageFirstIdx = new Map<number, number>();
  const pageLastIdx = new Map<number, number>();
  const pageSegCount = new Map<number, number>();

  for (const [pageNum, idxs] of pageIndicesMap.entries()) {
    pageSegCount.set(pageNum, idxs.length);
    pageFirstIdx.set(pageNum, idxs[0]);
    pageLastIdx.set(pageNum, idxs[idxs.length - 1]);
    for (let k = 0; k < Math.min(2, idxs.length); k++) {
      pageFirstTwo.add(idxs[k]);
      pageLastTwo.add(idxs[idxs.length - 1 - k]);
    }
  }

  const isSandwichedMidSentence = (idx: number): boolean => {
    // Look up to 2 segments backward/forward to tolerate 2-line split running headers
    let prevProse: T | null = null;
    for (let p = idx - 1; p >= Math.max(0, idx - 2); p--) {
      const cand = segments[p];
      if (!cand.isHeading && cand.text.trim().length > 0 && !STANDALONE_PAGE_MARKER_RE.test(cand.text)) {
        prevProse = cand;
        break;
      }
    }
    let nextProse: T | null = null;
    for (let n = idx + 1; n <= Math.min(segments.length - 1, idx + 2); n++) {
      const cand = segments[n];
      if (!cand.isHeading && cand.text.trim().length > 0 && !STANDALONE_PAGE_MARKER_RE.test(cand.text)) {
        nextProse = cand;
        break;
      }
    }
    if (!prevProse || !nextProse) return false;
    const prevText = prevProse.text.trim();
    const nextText = nextProse.text.trim();
    if (SENTENCE_TERMINAL_RE.test(prevText)) return false;
    return (
      nextProse.continuesPrevious === true ||
      CONTINUATION_START_RE.test(nextText) ||
      (nextProse.pageNumber > prevProse.pageNumber && prevText.length >= 30)
    );
  };

  interface HeaderOccurrence {
    idx: number;
    pageNumber: number;
    isBoundary: boolean;
    isFirstOnPage: boolean;
    isLastOnMultiSegPage: boolean;
    isHeading: boolean;
    isAllCaps: boolean;
    isSandwiched: boolean;
    endsWithExclaimOrQuestion: boolean;
    endsWithPeriod: boolean;
    startsWithQuote: boolean;
  }

  interface HeaderGroup {
    key: string;
    distinctPages: Set<number>;
    boundaryPages: Set<number>;
    occurrences: HeaderOccurrence[];
  }

  const groups = new Map<string, HeaderGroup>();
  const dropIndices = new Set<number>();
  const bookTitleKey = bookTitle ? canonicalRunningHeaderKey(bookTitle) : "";

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const trimmed = seg.text.trim();
    const isBoundary = pageFirstTwo.has(i) || pageLastTwo.has(i);
    const sandwiched = isSandwichedMidSentence(i);

    if (!trimmed) {
      dropIndices.add(i);
      continue;
    }

    // Drop standalone page markers like "Trang 43", "43", "- 43 -", "43 / 322"
    if (STANDALONE_PAGE_MARKER_RE.test(trimmed) && (isBoundary || sandwiched)) {
      dropIndices.add(i);
      continue;
    }

    const key = canonicalRunningHeaderKey(trimmed);
    if (!key) continue;

    const pCount = pageSegCount.get(seg.pageNumber) ?? 1;
    const isFirstOnPage = pageFirstIdx.get(seg.pageNumber) === i;
    const isLastOnMultiSegPage = pCount >= 2 && pageLastIdx.get(seg.pageNumber) === i;

    const occ: HeaderOccurrence = {
      idx: i,
      pageNumber: seg.pageNumber,
      isBoundary,
      isFirstOnPage,
      isLastOnMultiSegPage,
      isHeading: Boolean(seg.isHeading),
      isAllCaps: isAllCapsTitleText(trimmed),
      isSandwiched: sandwiched,
      endsWithExclaimOrQuestion: /[!?]["”'’)\]]*$/.test(trimmed),
      endsWithPeriod: /\.(?:["”'’)\]]*)$/.test(trimmed),
      startsWithQuote: /^[“"‘']/.test(trimmed),
    };

    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        distinctPages: new Set<number>(),
        boundaryPages: new Set<number>(),
        occurrences: [],
      };
      groups.set(key, group);
    }
    group.distinctPages.add(seg.pageNumber);
    if (isBoundary || occ.isHeading) {
      group.boundaryPages.add(seg.pageNumber);
    }
    group.occurrences.push(occ);
  }

  for (const group of groups.values()) {
    const distinctCount = group.distinctPages.size;
    const boundaryCount = group.boundaryPages.size;
    const hasSandwiched = group.occurrences.some((o) => o.isSandwiched);
    const matchesBookTitle = Boolean(bookTitleKey && group.key === bookTitleKey);
    const isWatermark = WATERMARK_FOOTER_RE.test(group.key);
    const allCapsRatio =
      group.occurrences.filter((o) => o.isAllCaps).length / group.occurrences.length;
    const isAllCapsGroup = allCapsRatio >= 0.7;
    const isHeadingGroup =
      group.occurrences.filter((o) => o.isHeading).length / group.occurrences.length >= 0.6;
    const hasQuoteDialogue = group.occurrences.some((o) => o.startsWithQuote);
    const hasExclaimQuestion = group.occurrences.some((o) => o.endsWithExclaimOrQuestion);
    const hasPeriod = group.occurrences.some((o) => o.endsWithPeriod);

    // Protect short dialogue lines like "Không!", "Thật sao?", or quoted speech
    if (hasQuoteDialogue && !(isAllCapsGroup && boundaryCount >= 4)) continue;
    if (hasExclaimQuestion && !(isAllCapsGroup && boundaryCount >= 5)) continue;
    if (
      hasPeriod &&
      !isWatermark &&
      !isAllCapsGroup &&
      !matchesBookTitle &&
      !hasSandwiched &&
      boundaryCount < 4
    ) {
      continue;
    }

    // Require strong cross-page repetition evidence
    const isRepeating =
      (distinctCount >= 3 &&
        (boundaryCount >= 2 || isAllCapsGroup || isHeadingGroup || isWatermark)) ||
      (distinctCount >= 2 &&
        (matchesBookTitle || isWatermark || (hasSandwiched && boundaryCount >= 2)));

    if (!isRepeating) continue;

    // Decide which (if any) single genuine occurrence to preserve
    const keepIdxSet = new Set<number>();

    if (!isWatermark) {
      if (CHAPTER_OPENER_RE.test(group.key)) {
        // Chapter/part title repeated as running header: keep the real chapter start once
        const nonBoundaryReal = group.occurrences.filter(
          (o) => !o.isBoundary && !o.isSandwiched,
        );
        if (nonBoundaryReal.length > 0 && nonBoundaryReal.length < group.occurrences.length) {
          keepIdxSet.add(nonBoundaryReal[0].idx);
        } else {
          const firstValid = group.occurrences.find(
            (o) => !o.isSandwiched && !(o.isLastOnMultiSegPage && !o.isFirstOnPage),
          );
          if (firstValid) keepIdxSet.add(firstValid.idx);
        }
      } else {
        // Book title / alternate-page title / author running header:
        // Only preserve once if it genuinely opens the cover/title page (page <= 2, not bottom footer, not mid-sentence)
        const coverTitle = group.occurrences.find(
          (o) => o.pageNumber <= 2 && !o.isSandwiched && !o.isLastOnMultiSegPage,
        );
        if (coverTitle) keepIdxSet.add(coverTitle.idx);
      }
    }

    for (const occ of group.occurrences) {
      if (!keepIdxSet.has(occ.idx)) {
        dropIndices.add(occ.idx);
      }
    }
  }

  if (dropIndices.size === 0) {
    return { segments, changed: false, remapIndex: (idx) => idx };
  }

  const oldToNew = new Map<number, number>();
  const keptSegments: T[] = [];

  for (let i = 0; i < segments.length; i++) {
    if (dropIndices.has(i)) continue;
    const newIdx = keptSegments.length;
    oldToNew.set(i, newIdx);
    keptSegments.push({
      ...segments[i],
      index: newIdx,
    });
  }

  const remapIndex = (oldIdx: number): number => {
    if (keptSegments.length === 0) return 0;
    const clampedOld = Math.max(0, Math.min(oldIdx, segments.length - 1));
    for (let probe = clampedOld; probe >= 0; probe--) {
      const mapped = oldToNew.get(probe);
      if (mapped !== undefined) return mapped;
    }
    for (let probe = clampedOld + 1; probe < segments.length; probe++) {
      const mapped = oldToNew.get(probe);
      if (mapped !== undefined) return mapped;
    }
    return 0;
  };

  return { segments: keptSegments, changed: true, remapIndex };
}

// ---------------------------------------------------------------------------
// Inline Numbered List Splitting (e.g. "...sau đây: 1. Có... 2. Có... 3. Có...")
// ---------------------------------------------------------------------------

const NON_LIST_PRECEDING_WORD_RE =
  /(?:ngày|tháng|năm|số|trang|tr\.?|chương|phần|mục|bài|điều|khoản|quyển|tập|lần|thứ|hồi|câu|hình|bảng|tầng|quận|phường|nhóm|lớp|hạng|cấp|loại|giai đoạn|bước|điểm|mốc|kỳ|tòa|căn|lô|đội|khu|khối)\s+$/i;

const INLINE_NUM_MARKER_RE =
  /(?:^|(?<=[\s:.;!?…]))(\d{1,2})([.)])\s+(?=[A-ZÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ“"'])/g;

/**
 * Splits inline sequential numbered lists (such as `...sau đây: 1. Có sức khỏe 2. Có món ăn 3. Có giấc ngủ...`)
 * into separate standalone segments so each numbered item renders cleanly on its own line.
 */
export function splitInlineNumberedListSegments<T extends SentenceSegmentLike>(
  segments: T[],
): { segments: T[]; changed: boolean; remapIndex: (oldIdx: number) => number } {
  if (segments.length === 0) {
    return { segments, changed: false, remapIndex: (idx) => idx };
  }

  let changed = false;
  const oldToNew = new Map<number, number>();
  const output: T[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const trimmed = seg.text.trim();

    if (seg.isHeading || !trimmed) {
      oldToNew.set(i, output.length);
      output.push({ ...seg, index: output.length });
      continue;
    }

    // Collect candidate numbered markers inside this segment
    interface MarkerHit {
      pos: number;
      num: number;
      delim: string;
    }
    const hits: MarkerHit[] = [];
    INLINE_NUM_MARKER_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = INLINE_NUM_MARKER_RE.exec(trimmed)) !== null) {
      const pos = m.index;
      const num = Number(m[1]);
      const delim = m[2];
      if (num < 1 || num > 30) continue;
      if (pos > 0) {
        const before = trimmed.slice(Math.max(0, pos - 24), pos);
        if (NON_LIST_PRECEDING_WORD_RE.test(before)) continue;
      }
      hits.push({ pos, num, delim });
    }

    // Find split positions that belong to a genuine ascending list sequence (e.g. 1., 2., 3. or k., k+1.)
    const splitPositions: number[] = [];

    if (hits.length >= 2) {
      // Find longest contiguous or strictly ascending sequence (+1 step) with matching delimiter
      const validIndices = new Set<number>();
      for (let h = 0; h < hits.length; h++) {
        const prevHit = h > 0 ? hits[h - 1] : null;
        const nextHit = h + 1 < hits.length ? hits[h + 1] : null;
        const linksPrev =
          prevHit !== null &&
          prevHit.delim === hits[h].delim &&
          hits[h].num === prevHit.num + 1;
        const linksNext =
          nextHit !== null &&
          nextHit.delim === hits[h].delim &&
          nextHit.num === hits[h].num + 1;
        if (linksPrev || linksNext) {
          validIndices.add(h);
        }
      }
      for (const hIdx of validIndices) {
        if (hits[hIdx].pos > 0) {
          splitPositions.push(hits[hIdx].pos);
        }
      }
    } else if (hits.length === 1 && hits[0].pos > 0 && hits[0].num === 1) {
      // Single "1. ..." after a colon intro (e.g. "...sau đây: 1. ..."), especially if next segment starts with "2."
      const beforeChar = trimmed.slice(0, hits[0].pos).trimEnd();
      const nextSegText = i + 1 < segments.length ? segments[i + 1].text.trim() : "";
      const nextStartsWithTwo = new RegExp(`^2\\${hits[0].delim}\\s+`).test(nextSegText);
      if (beforeChar.endsWith(":") && nextStartsWithTwo) {
        splitPositions.push(hits[0].pos);
      }
    }

    if (splitPositions.length === 0) {
      oldToNew.set(i, output.length);
      output.push({ ...seg, index: output.length });
      continue;
    }

    changed = true;
    oldToNew.set(i, output.length);

    const uniqueSplits = Array.from(new Set(splitPositions)).sort((a, b) => a - b);
    const cuts = [0, ...uniqueSplits, trimmed.length];
    let subCount = 0;
    for (let c = 0; c < cuts.length - 1; c++) {
      const piece = trimmed.slice(cuts[c], cuts[c + 1]).trim();
      if (!piece) continue;
      const isListPiece = LIST_ITEM_START_RE.test(piece);
      output.push({
        ...seg,
        id: subCount === 0 ? seg.id : `${seg.id}-li-${subCount}`,
        index: output.length,
        text: piece,
        continuesPrevious: subCount === 0 && !isListPiece ? seg.continuesPrevious : false,
      });
      subCount++;
    }
  }

  if (!changed) {
    return { segments, changed: false, remapIndex: (idx) => idx };
  }

  const remapIndex = (oldIdx: number): number => {
    if (output.length === 0) return 0;
    const clampedOld = Math.max(0, Math.min(oldIdx, segments.length - 1));
    return oldToNew.get(clampedOld) ?? 0;
  };

  return { segments: output, changed: true, remapIndex };
}

/**
 * Checks whether an unaccented ASCII word could be a toneless Vietnamese entering-tone syllable
 * (e.g. "mot", "hoc", "sach", "cach" written without diacritics).
 */
function isTonelessVietnameseEnteringSyllable(lower: string): boolean {
  const m = lower.match(
    /^(?:ngh|ch|gh|gi|kh|ng|nh|ph|qu|th|tr|[bcdghklmnpqrstvx])?([aeiouy]{1,3})(c|ch|p|t)$/,
  );
  if (!m) return false;
  const nucleus = m[1];
  const coda = m[2];
  if (!VN_VALID_NUCLEI.has(nucleus)) return false;
  if (VN_OPEN_ONLY_NUCLEI.has(nucleus)) return false;
  if (coda === "ch" && !/^(a|e|i|y|oa|ue|uy)$/.test(nucleus)) return false;
  return true;
}

// Common capitalized Vietnamese words/country/person names that must NOT be flipped to English
// just because they appear next to a foreign name (e.g. "Thomas Chatterton, nhà thơ Anh")
const VIETNAMESE_CAPITALIZED_WORDS = new Set([
  "anh",
  "ba",
  "bac",
  "ban",
  "bao",
  "bay",
  "ben",
  "bi",
  "binh",
  "bo",
  "bon",
  "cac",
  "cai",
  "cam",
  "can",
  "cao",
  "cha",
  "chi",
  "chin",
  "cho",
  "chu",
  "chua",
  "chung",
  "co",
  "con",
  "cong",
  "cu",
  "cua",
  "cung",
  "da",
  "dai",
  "dan",
  "dang",
  "dao",
  "dat",
  "dau",
  "day",
  "de",
  "dem",
  "den",
  "di",
  "dieu",
  "do",
  "doi",
  "dong",
  "du",
  "duc",
  "dung",
  "duoc",
  "duoi",
  "em",
  "gia",
  "giai",
  "giang",
  "giao",
  "gio",
  "giua",
  "ha",
  "hai",
  "han",
  "hang",
  "hanh",
  "hay",
  "he",
  "het",
  "hien",
  "hieu",
  "hoa",
  "hoac",
  "hoang",
  "hoc",
  "hoi",
  "hom",
  "hon",
  "hong",
  "hung",
  "huong",
  "khi",
  "khoa",
  "khong",
  "khu",
  "kia",
  "kim",
  "la",
  "lai",
  "lam",
  "lan",
  "lang",
  "le",
  "len",
  "lich",
  "lien",
  "linh",
  "loai",
  "loi",
  "long",
  "luc",
  "luon",
  "ly",
  "ma",
  "mai",
  "manh",
  "mat",
  "may",
  "me",
  "mien",
  "minh",
  "moi",
  "mot",
  "mua",
  "muc",
  "muoi",
  "muon",
  "my",
  "nam",
  "nao",
  "nay",
  "nen",
  "neu",
  "nga",
  "ngai",
  "ngay",
  "nghe",
  "nghi",
  "ngoc",
  "ngoai",
  "nguoi",
  "nguyen",
  "nha",
  "nhan",
  "nhat",
  "nhieu",
  "nhu",
  "nhung",
  "noi",
  "nuoc",
  "ong",
  "phai",
  "pham",
  "phan",
  "phap",
  "phat",
  "phi",
  "phong",
  "phu",
  "phuc",
  "phuong",
  "qua",
  "quan",
  "quang",
  "que",
  "quoc",
  "quy",
  "ra",
  "rat",
  "rieng",
  "roi",
  "rong",
  "sang",
  "sao",
  "sau",
  "se",
  "sinh",
  "so",
  "song",
  "su",
  "ta",
  "tai",
  "tam",
  "tan",
  "tao",
  "tat",
  "tay",
  "ten",
  "thai",
  "tham",
  "than",
  "thang",
  "thanh",
  "thao",
  "that",
  "thay",
  "the",
  "them",
  "theo",
  "thi",
  "thien",
  "thoi",
  "thu",
  "thua",
  "thuc",
  "thuy",
  "tien",
  "tieng",
  "tinh",
  "to",
  "toan",
  "toi",
  "tong",
  "tot",
  "tra",
  "trai",
  "tran",
  "trang",
  "tren",
  "tri",
  "trieu",
  "trinh",
  "trong",
  "trung",
  "truoc",
  "tu",
  "tuan",
  "tung",
  "tuoi",
  "tuong",
  "tuy",
  "tuyen",
  "va",
  "vai",
  "van",
  "vao",
  "vay",
  "ve",
  "vi",
  "viec",
  "vien",
  "viet",
  "vinh",
  "vo",
  "voi",
  "von",
  "vu",
  "vua",
  "vung",
  "vuong",
  "xa",
  "xem",
  "xin",
  "xua",
  "xuan",
  "xuong",
  "yeu",
]);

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
  if (
    /(sh|wh|ck|kn|wr|ght|st|sp|sc|sk|sl|sm|sn|sw|tw|dw|br|cr|dr|fr|gr|pr|bl|cl|fl|gl|pl|str|spr|scr|tch|dge|tion|sion|ment|ness|less|able|ible|ous|ive|ing)/.test(
      lower,
    )
  ) {
    return true;
  }

  // Double 'ee' or 'oo' vowels don't appear in standard Vietnamese (except rare loanwords)
  if (/(ee|oo|ea|ou|ow|ey|oy|aw|ew|ie$)/.test(lower)) return true;

  // Multi-syllable ASCII word (> 7 letters without Vietnamese diacritics, e.g., "Carnegie", "Universal")
  if (lower.length >= 8) return true;

  // Phonotactic check: any 4+ letter pure-ASCII word that CANNOT be a valid Vietnamese syllable
  // (nor a toneless entering-tone Vietnamese syllable like "sach"/"hoc") is English/foreign
  // (catches Freud, Hardy, Henry, George, Twain, Lincoln, Capone, Elon, Plato, Sigmund, etc.)
  if (
    lower.length >= 4 &&
    !isValidVietnameseSyllable(lower) &&
    !isTonelessVietnameseEnteringSyllable(lower)
  ) {
    return true;
  }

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
    // Replace non-breaking spaces
    .replace(/\u00A0/g, " ");

  text = collapseSpacedLetters(text);
  text = repairBrokenVietnameseWords(text);

  // Add gentle breath pause before quoted speech after reporting verbs before stripping quotation marks
  text = text.replace(
    /(nói|bảo|hỏi|đáp|kể|viết|nhấn mạnh|chia sẻ|nhắn nhủ|khuyên|gọi là)\s*:\s*([“"‘'])/giu,
    "$1, $2",
  );

  // Strip ALL quotation mark characters so Vietnamese/English TTS never vocalizes "dấu ngoặc kép"
  // Preserves internal apostrophes inside English contractions & possessives (e.g. "don't", "Carnegie's")
  text = text
    .replace(/["“”„‟«»‹›]/g, "")
    .replace(/(^|[\s(\[—–,:;])[‘'’]+/g, "$1")
    .replace(/[‘'’]+(?=[\s)\].,!?;:…—–]|$)/g, "");

  const isEnglishContext = isPredominantlyEnglish(
    text.replace(/https?:\/\/\S+/gi, "").replace(/\bwww\.\S+/gi, ""),
  );
  const dotWord = isEnglishContext ? " dot " : " chấm ";
  const atWord = isEnglishContext ? " at " : " a còng ";

  // Pronounce "&" naturally according to surrounding language
  text = text.replace(
    /([A-Za-zÀ-ỹ]+)\s*&\s*([A-Za-zÀ-ỹ]+)/g,
    (_m, left: string, right: string) => {
      const enAmp =
        isEnglishContext ||
        (!VIETNAMESE_DIACRITICS_RE.test(left) && !VIETNAMESE_DIACRITICS_RE.test(right));
      return `${left}${enAmp ? " and " : " và "}${right}`;
    },
  );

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
 * Used by Neural TTS and Device TTS to pronounce embedded English names & phrases
 * (e.g. "Freud", "Thomas Hardy", "Benjamin Franklin", "Dale Carnegie", "First News")
 * with authentic English pronunciation while keeping Vietnamese prose in Vietnamese.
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

  // Propagate English to adjacent capitalized unaccented foreign proper-name tokens
  // (e.g. "Al Capone", "Lee Iacocca", "Tim Cook", "John D. Rockefeller") while protecting Vietnamese words like "Anh", "Nam"
  for (let i = 0; i < tokenLangs.length; i++) {
    if (tokenLangs[i] !== "vi") continue;
    const raw = tokens[i];
    const bare = raw.replace(/^[^A-Za-zÀ-ỹ]+|[^A-Za-zÀ-ỹ]+$/g, "");
    if (!/^[A-Z][a-z]*$/.test(bare)) continue;
    if (VIETNAMESE_CAPITALIZED_WORDS.has(bare.toLowerCase())) continue;

    const prevTokenEndsPunct = i > 0 && /[,.;:!?…—–()]$/.test(tokens[i - 1]);
    const currEndsPunct = /[,.;:!?…—–()]$/.test(raw);
    const prevIsEn = i > 0 && !prevTokenEndsPunct && tokenLangs[i - 1] === "en";
    const nextIsEn = i + 1 < tokenLangs.length && !currEndsPunct && tokenLangs[i + 1] === "en";
    if (prevIsEn || nextIsEn) {
      tokenLangs[i] = "en";
    }
  }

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
 * Splits normalized text into Vietnamese and English runs for Neural TTS so embedded
 * English phrases (e.g., "Dale Carnegie", "First News", "How to win friends and influence people")
 * are spoken by the native English neural voice while Vietnamese prose stays in Nam Minh / Hoài My.
 * Keeps single short acronyms (e.g., "PDF", "AI", "CEO") inside Vietnamese to avoid needless splits.
 */
export function splitNeuralBilingualRuns(rawText: string): BilingualRun[] {
  const normalized = normalizeTextForSpeech(rawText);
  if (!normalized) return [];

  if (isPredominantlyEnglish(normalized)) {
    return [{ text: normalized, lang: "en" }];
  }

  const rawRuns = splitSentenceIntoBilingualRuns(normalized);
  if (rawRuns.length <= 1) return rawRuns;

  // Decide which English runs are substantial enough to deserve native English neural voice
  const refined: BilingualRun[] = [];
  for (const run of rawRuns) {
    let lang = run.lang;
    if (lang === "en") {
      const words = run.text
        .split(/\s+/)
        .map((w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ""))
        .filter(Boolean);

      // Keep single short acronyms or tiny 1-3 letter stray tokens inside Vietnamese flow
      if (words.length === 1) {
        const w = words[0];
        if (w.length <= 3 || KEEP_ACRONYMS.has(w)) {
          lang = "vi";
        }
      }
    }

    const last = refined[refined.length - 1];
    if (last && last.lang === lang) {
      last.text += ` ${run.text}`;
    } else {
      refined.push({ text: run.text, lang });
    }
  }

  return refined.length > 0 ? refined : [{ text: normalized, lang: "vi" }];
}

/**
 * Splits a multi-sentence paragraph into language-homogeneous runs at sentence boundaries.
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

export type ExpressiveStyle = "natural" | "warm" | "calm";
export type SentenceEmotion =
  | "heading"
  | "question"
  | "exclamation"
  | "quote"
  | "reflective"
  | "neutral";

const VIETNAMESE_TRANSITION_OPENERS_RE =
  /(^|[.!?…]\s+)(Tuy nhiên|Thế nhưng|Nhưng mà|Thật vậy|Thật ra|Thực ra|Bởi vì|Vì vậy|Cho nên|Do đó|Nói cách khác|Đặc biệt|Quan trọng hơn|Đáng chú ý|Cuối cùng|Đầu tiên|Trước hết|Ngoài ra|Hơn nữa|Thế rồi|Bỗng nhiên|Đột nhiên|Dần dần|Quả thật|Dĩ nhiên|Tất nhiên|Hóa ra|Trái lại|Ngược lại)\s+(?!,|;|:)/gu;

const EMOTIONAL_VI_KEYWORDS_RE =
  /\b(diệu kỳ|kỳ diệu|hạnh phúc|trái tim|tâm hồn|yêu thương|kỷ niệm|ước mơ|hy vọng|lặng lẽ|thầm lặng|sâu sắc|ấm áp|tuyệt vời|ngỡ ngàng|bất ngờ|xúc động|ngọt ngào|cô đơn|nỗi buồn|niềm vui|lòng người|cuộc đời|mãi mãi|thương nhớ|bình yên|tĩnh lặng|vĩnh cửu|chân thành)\b/iu;

/**
 * Adds subtle human audiobook breathing pauses and phrasing rhythm so Neural TTS
 * reads with natural Vietnamese storytelling cadence instead of breathless monotony.
 */
export function shapeTextForExpressiveNarration(normalized: string): string {
  if (!normalized) return "";

  let text = normalized
    // Turn parenthetical dashes into soft breathing pauses
    .replace(/\s+[—–-]\s+/g, ", ")
    // Add gentle breath before quoted speech after reporting verbs
    .replace(
      /(nói|bảo|hỏi|đáp|kể|viết|nhấn mạnh|chia sẻ|nhắn nhủ|khuyên)\s*:\s*([“"'])/giu,
      "$1, $2",
    )
    // Add natural storyteller pause after rhetorical Vietnamese openers
    .replace(VIETNAMESE_TRANSITION_OPENERS_RE, "$1$2, ")
    // Soften semicolons into gentle breath pauses
    .replace(/\s*;\s*/g, ", ");

  // Prevent breathless 20+ word Vietnamese clauses by inserting a subtle breath comma before mid-clause conjunctions
  const sentences = text.match(/[^.!?…]+[.!?…]+(?:\s+|$)|[^.!?…]+$/g) || [text];
  const breathedSentences = sentences.map((sent) => {
    const trimmed = sent.trim();
    const clauses = trimmed.split(/,\s*/);
    const refinedClauses = clauses.map((clause) => {
      const words = clause.split(/\s+/).filter(Boolean);
      if (words.length < 18) return clause;
      // Find a natural conjunction near the middle of a long breathless clause
      return clause.replace(
        /^((?:\S+\s+){8,15})(nhưng|mà|bởi vì|trong khi|khiến|để rồi|như thể|tuy rằng|mặc dù|cho đến khi)\s+/iu,
        "$1, $2 ",
      );
    });
    return refinedClauses.join(", ");
  });

  return breathedSentences
    .join(" ")
    .replace(/,\s*,+/g, ",")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectSentenceEmotion(
  sentence: string,
  isHeading?: boolean,
): SentenceEmotion {
  const s = sentence.trim();
  if (isHeading) return "heading";
  if (
    s.length <= 75 &&
    /^(chương|phần|mục|lời nói đầu|lời mở đầu|lời tựa|chapter|part)\b/i.test(s) &&
    !/[.!?]$/.test(s)
  ) {
    return "heading";
  }
  if (/\?["”'’)]*$/.test(s)) return "question";
  if (/!["”'’)]*$/.test(s)) return "exclamation";
  if (/^[“"']/.test(s) || /[“"][^“”"]{12,}[”"]/.test(s)) return "quote";
  if (/[…]|\.{3}/.test(s) || EMOTIONAL_VI_KEYWORDS_RE.test(s)) return "reflective";
  return "neutral";
}

export interface ExpressiveNeuralRun {
  text: string;
  lang: "vi" | "en";
  rate: string;
  pitch: string;
  volume: string;
  endsSentence: boolean;
}

function clampInt(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function formatSignedPercent(n: number): string {
  const v = clampInt(n, -22, 22);
  return `${v >= 0 ? "+" : ""}${v}%`;
}

function formatSignedHz(n: number): string {
  const v = clampInt(n, -10, 10);
  return `${v >= 0 ? "+" : ""}${v}Hz`;
}

/**
 * Plans expressive, human-like per-sentence prosody (rate, pitch, volume) combined with
 * accurate Vietnamese/English bilingual switching.
 */
export function buildExpressiveNeuralRuns(
  rawText: string,
  voice: "male" | "female",
  style: ExpressiveStyle = "warm",
  isHeading = false,
): ExpressiveNeuralRun[] {
  const normalized = normalizeTextForSpeech(rawText);
  if (!normalized) return [];

  const shaped = shapeTextForExpressiveNarration(normalized);

  // Base vocal timbre & storytelling tempo by chosen reading style and voice gender
  let baseRate = -5;
  let basePitch = voice === "male" ? -3 : -2;
  let baseVolume = 2;

  if (style === "natural") {
    baseRate = -2;
    basePitch = voice === "male" ? -2 : -1;
    baseVolume = 0;
  } else if (style === "calm") {
    baseRate = -11;
    basePitch = voice === "male" ? -5 : -4;
    baseVolume = -3;
  }

  // Split into individual sentences so each sentence gets authentic emotional inflection
  const rawSentences =
    shaped.match(/[^.!?…]+[.!?…]+(?:\s+|$)|[^.!?…]+$/g) || [shaped];
  const sentences = rawSentences.map((s) => s.trim()).filter(Boolean);

  const runs: ExpressiveNeuralRun[] = [];

  for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
    const sentence = sentences[sIdx];
    const emotion = detectSentenceEmotion(
      sentence,
      isHeading && sIdx === 0 && sentences.length === 1,
    );

    // Subtle emotional inflection deltas on top of base storytelling profile
    let rateDelta = 0;
    let pitchDelta = 0;
    let volDelta = 0;

    switch (emotion) {
      case "heading":
        rateDelta = -7;
        pitchDelta = -2;
        volDelta = 3;
        break;
      case "question":
        rateDelta = -2;
        pitchDelta = 3;
        volDelta = 1;
        break;
      case "exclamation":
        rateDelta = 2;
        pitchDelta = 3;
        volDelta = 5;
        break;
      case "quote":
        rateDelta = -4;
        pitchDelta = voice === "male" ? -1 : 2;
        volDelta = 1;
        break;
      case "reflective":
        rateDelta = -5;
        pitchDelta = -2;
        volDelta = -1;
        break;
      case "neutral": {
        // Keep consecutive neutral declarative sentences flowing smoothly in one natural breath
        // while giving the closing sentence of a long paragraph a gentle settling cadence only if needed
        const isLastSentence = sIdx === sentences.length - 1 && sentences.length >= 3;
        if (isLastSentence) {
          rateDelta = -3;
          pitchDelta = -2;
        }
        break;
      }
    }

    const bilingualParts = splitNeuralBilingualRuns(sentence);
    const hasEmbeddedEnglish =
      bilingualParts.length > 1 && bilingualParts.some((p) => p.lang === "en");

    for (let pIdx = 0; pIdx < bilingualParts.length; pIdx++) {
      const part = bilingualParts[pIdx];
      const isLastPartOfSentence = pIdx === bilingualParts.length - 1;
      // Keep embedded English phrases at consistent style-base prosody so repeated names
      // (e.g. "Dale Carnegie", "First News") hit the server run cache instantaneously (0ms)
      const isEmbeddedEn = hasEmbeddedEnglish && part.lang === "en";
      const effRateDelta = isEmbeddedEn ? 0 : rateDelta;
      const effPitchDelta = isEmbeddedEn ? 0 : pitchDelta;
      const effVolDelta = isEmbeddedEn ? 0 : volDelta;
      const langPitchScale = part.lang === "en" ? 0.7 : 1.0;

      const rate = formatSignedPercent(baseRate + effRateDelta);
      const pitch = formatSignedHz((basePitch + effPitchDelta) * langPitchScale);
      const volume = formatSignedPercent(baseVolume + effVolDelta);

      const prev = runs[runs.length - 1];
      // Merge consecutive runs when language AND prosody match to keep synthesis fast and smooth
      if (
        prev &&
        prev.lang === part.lang &&
        prev.rate === rate &&
        prev.pitch === pitch &&
        prev.volume === volume &&
        prev.text.length + part.text.length < 360
      ) {
        prev.text += ` ${part.text}`;
        prev.endsSentence = isLastPartOfSentence;
      } else {
        runs.push({
          text: part.text,
          lang: part.lang,
          rate,
          pitch,
          volume,
          endsSentence: isLastPartOfSentence,
        });
      }
    }
  }

  // Bound total runs per paragraph to max 4 so synthesis stays fast and well inside Vercel's timeout
  while (runs.length > 4) {
    let mergeIdx = -1;
    for (let i = 0; i < runs.length - 1; i++) {
      if (runs[i].lang === runs[i + 1].lang) {
        mergeIdx = i;
        break;
      }
    }
    if (mergeIdx === -1) break;
    runs[mergeIdx] = {
      ...runs[mergeIdx],
      text: `${runs[mergeIdx].text} ${runs[mergeIdx + 1].text}`,
      endsSentence: runs[mergeIdx + 1].endsSentence,
    };
    runs.splice(mergeIdx + 1, 1);
  }

  return runs;
}
