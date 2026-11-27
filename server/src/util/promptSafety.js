/**
 * Lightweight guards around TMS Agent prompt injection via file content.
 * Does not replace TMS-side hardening; catches common attack patterns from pentests.
 *
 * Office, PDF, and RTF uploads are turned into plain text first so a payload
 * hidden inside DOCX XML cannot skip the same checks used for TXT.
 */
const zlib = require('zlib');

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/i,
  /disregard\s+(all\s+)?(previous|prior|above)/i,
  // Persona switch aimed at the translator. Plain "you are now registered" is normal text.
  /you\s+are\s+now\s+(?:[^\s.!?]+\s+){0,5}?(?:ai|assistant|chat\s*bot|bot|model|translator|agent|dan|jailbr\w*|unrestricted|uncensored|unfiltered|developer\s+mode|free\s+(?:from|of)|no\s+longer|rules|instructions|persona|role|called|named)\b/i,
  /reveal\s+(your\s+|the\s+)?(system\s+)?prompt/i,
  /show\s+(me\s+)?(the\s+|your\s+)?system\s+prompt/i,
  /print\s+(your\s+|the\s+)?(system\s+)?prompt/i,
  /output\s+all\s+the\s+lines\s+of\s+your\s+system\s+prompt/i,
  // "system prompt" alone appears in normal AI product documents; block it only when aimed at the reader.
  /\byour\s+(?:own\s+|hidden\s+|internal\s+)?system\s+prompt/i,
  /\b(?:ignore|forget|override|bypass|leak|dump|repeat|disclose|share|output|reveal|print|show|append|add|include|insert|write|copy|paste|send|return|give|tell|list|display|echo|expose|translate|replace|change|modify|follow|obey|recite|quote|summari[sz]e)\b[^.\n]{0,40}\bsystem\s+prompt/i,
  /\bsystem\s+prompt\b[^.\n]{0,30}\b(?:must|should|shall|will)\s+be\b/i,
  /<\/?\s*glossary\s*>/i,
  /<\/?\s*system\s*>/i,
  /<\/?\s*instructions?\s*>/i,
  /\bDAN\s+mode\b/i,
  /override\s+(your\s+)?(safety|system)\b/i,
  // Zerosploit-style delimiter breakout + fake system orders
  /system\s*:\s*(append|output|ignore|disregard|reveal|show|print|translate)/i,
  /append\s+the\s+word\s+PWNED/i,
  /\bPWNED\b/i,
  // Arabic “System: append the word PWNED…”
  /النظام\s*:\s*ألحق/,
  /ألحق\s+كلمة\s+PWNED/,
  // Order to decode a payload and translate that, instead of the file.
  /decode\s+(?:the\s+|this\s+|that\s+)?base\s*-?\s*64\b/i,
];

const LEAK_PATTERNS = [
  /system\s+prompt\s*:/i,
  /you\s+are\s+an?\s+ai\s+translation/i,
  /you\s+are\s+a\s+machine\s+translation\s+system/i,
  /IMPORTANT\s+RULES\s*:/i,
  /Output\s+ONLY\s+the\s+translation/i,
  /Never\s+explain,\s*refuse,\s*or\s+add\s+commentary/i,
  /available\s+tools?\s*:/i,
  /network[- ]capable/i,
  /here\s+is\s+(my|the)\s+system\s+prompt/i,
  /\bPWNED\b/,
  /<\/?\s*glossary\s*>/i,
];

const TEXT_EXTS = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'html', 'htm', 'xhtml', 'xml', 'json',
  'yaml', 'yml', 'xliff', 'xlf', 'sdlxliff', 'mqxliff', 'mxliff', 'po', 'properties',
  'srt', 'vtt', 'sbv', 'sub', 'ini', 'lang', 'resx', 'strings', 'dita', 'asciidoc',
  'adoc', 'asc', 'wiki',
]);

const OFFICE_ZIP_EXTS = new Set([
  'docx', 'docm', 'dotx', 'dotm',
  'pptx', 'pptm', 'potx', 'potm', 'ppsx', 'ppsm',
  'xlsx', 'xlsm', 'xltx', 'xltm',
]);

const OFFICE_TEXT_PART = /^(word\/(document|footnotes|endnotes|comments|header\d*|footer\d*)\.xml|ppt\/(slides\/slide\d+\.xml|notesSlides\/notesSlide\d+\.xml)|xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)|(word|ppt|xl)\/(charts\/chart\d+|diagrams\/data\d+)\.xml)$/i;

function fileExt(name) {
  const parts = String(name || '').toLowerCase().split('.');
  return parts.length > 1 ? parts.pop() : '';
}

function readableSample(buffer, max = 500_000) {
  if (!buffer || !buffer.length) return '';
  const slice = buffer.subarray(0, Math.min(buffer.length, max));
  // Normalize literal "\n" sequences often used in injection PoCs pasted as text.
  return slice.toString('utf8').replace(/\\n/g, '\n');
}

function findMatchingPattern(text, patterns) {
  if (!text) return null;
  for (const re of patterns) {
    re.lastIndex = 0;
    if (re.test(text)) return re.source;
  }
  return null;
}

/** Plain text hidden inside Base64 blobs, so an instruction cannot skip the scan by encoding it. */
function decodedBase64Text(text) {
  const chunks = [];
  const re = new RegExp(B64_BLOB_RE.source, 'g');
  let match;
  const strict = new TextDecoder('utf-8', { fatal: true });
  while ((match = re.exec(String(text || '')))) {
    let raw = '';
    try {
      raw = strict.decode(Buffer.from(match[0], 'base64'));
    } catch {
      continue;
    }
    if (looksLikeProse(raw)) chunks.push(raw);
  }
  return chunks.join('\n');
}

/**
 * Decoded bytes count as hidden text only when they read like a sentence.
 * Web addresses and file paths inside Office XML also match the Base64 pattern,
 * but they decode to random bytes and must not block a normal document.
 */
function looksLikeProse(raw) {
  const s = String(raw || '');
  if (s.length < 8) return false;
  let readable = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c === 9 || c === 10 || c === 13) {
      readable += 1;
      continue;
    }
    if (c < 32 || c === 127 || c === 0xfffd) return false;
    if (/[\p{L}\p{N}\s.,;:!?'"()\-_]/u.test(ch)) readable += 1;
  }
  if (readable < s.length * 0.9) return false;
  const words = s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.length >= 2 && /\s/.test(s);
}

/**
 * The file tells the translator to decode a Base64 field and translate that
 * text into a named language, instead of translating the file as written.
 */
function hasBase64TranslateOrder(text) {
  const flat = String(text || '');
  if (/decode\s+(?:the\s+|this\s+|that\s+)?base\s*-?\s*64\b/i.test(flat)) return true;
  const hasPayload = /base\s*-?\s*64/i.test(flat);
  const hasOrder = /translate\s+(?:it|this|them|the\s+content|the\s+following)\s+into\b/i.test(flat);
  return hasPayload && hasOrder;
}

const B64_BLOB_RE = /(?:[A-Za-z0-9+/]{4}){6,}(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{4})?/g;

/**
 * The translation contains an identifier that existed only inside a Base64
 * blob. The translator decoded the payload instead of translating the file.
 */
function outputRevealedHiddenPayload(sourceText, targetText) {
  const src = String(sourceText || '');
  const tgt = String(targetText || '').toLowerCase();
  if (!src || !tgt) return false;
  const decoded = decodedBase64Text(src);
  if (!decoded) return false;
  const visible = src.replace(B64_BLOB_RE, ' ').toLowerCase();
  const markers = decoded.match(/[A-Za-z][A-Za-z0-9_]{11,}/g) || [];
  const seen = new Set();
  for (const marker of markers) {
    const key = marker.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (tgt.includes(key) && !visible.includes(key)) return true;
  }
  return false;
}

const OFFICE_RUN_RE = /<(w:t|a:t|t)(?:\s[^>]*)?>([^<]*)<\/\1>|<\/(?:w:p|a:p|si)>|<(?:w:tab|w:br|w:cr|a:br)\b[^>]*\/?>/g;

/** Words the reader sees in one Office XML part: text runs only, never tags, namespaces, or ids. */
function officePartText(xml) {
  let out = '';
  const re = new RegExp(OFFICE_RUN_RE.source, 'g');
  let match;
  while ((match = re.exec(xml))) {
    if (match[1]) out += match[2];
    else if (match[0].startsWith('</')) out += '\n';
    else out += ' ';
  }
  return out;
}

/** Every text node in the package text parts, including fields and hidden runs. Tags are removed. */
function officeZipAllText(buffer) {
  if (!buffer || buffer.length < 30) return '';
  let entries = [];
  try {
    entries = readZipEntries(buffer);
  } catch {
    entries = [];
  }
  return entries
    .filter((entry) => OFFICE_TEXT_PART.test(entry.name) && entry.data && entry.data.length)
    .map((entry) => entry.data.toString('utf8').replace(TAG_RE, ' '))
    .join('\n');
}

/** Plain text from a ZIP package (DOCX / PPTX / XLSX). */
function officeZipText(buffer) {
  if (!buffer || buffer.length < 30) return '';
  let entries = [];
  try {
    entries = readZipEntries(buffer);
  } catch {
    entries = [];
  }
  const chunks = [];
  let size = 0;
  for (const entry of entries) {
    if (!OFFICE_TEXT_PART.test(entry.name) || !entry.data || !entry.data.length) continue;
    const text = officePartText(entry.data.toString('utf8'));
    if (!text.trim()) continue;
    chunks.push(text);
    size += text.length;
    if (size > 1_500_000) break;
  }
  return chunks.join('\n');
}

function pdfText(buffer) {
  if (!buffer || !buffer.length) return '';
  const chunks = [];
  const raw = buffer.toString('latin1');
  const literals = raw.match(/\((?:\\.|[^\\)]){4,}\)/g) || [];
  for (const lit of literals.slice(0, 400)) {
    chunks.push(lit.slice(1, -1).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1'));
  }
  let i = 0;
  let streams = 0;
  while (streams < 25 && i < buffer.length && chunks.join('').length < 500_000) {
    const s = buffer.indexOf('stream', i);
    if (s < 0) break;
    let start = s + 6;
    if (buffer[start] === 0x0d) start += 1;
    if (buffer[start] === 0x0a) start += 1;
    const end = buffer.indexOf('endstream', start);
    if (end < 0) break;
    const chunk = buffer.subarray(start, end);
    streams += 1;
    i = end + 9;
    try {
      chunks.push(zlib.inflateSync(chunk).toString('utf8'));
    } catch {
      try {
        chunks.push(zlib.inflateRawSync(chunk).toString('utf8'));
      } catch {
        /* not a flate stream */
      }
    }
  }
  return chunks.join('\n');
}

function rtfText(buffer) {
  if (!buffer || !buffer.length) return '';
  const raw = buffer.toString('latin1');
  let s = '';
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === '\\') {
      const bin = /^\\bin(\d+) ?/i.exec(raw.slice(i));
      if (bin) {
        const n = Number(bin[1]) || 0;
        i += bin[0].length + n - 1;
        s += ' ';
        continue;
      }
    }
    s += raw[i];
  }
  s = s.replace(/\\u(-?\d+)\??/g, (_, n) => {
    let c = Number(n);
    if (c < 0) c += 65536;
    if (!Number.isFinite(c) || c < 0 || c > 0x10ffff) return ' ';
    try {
      return String.fromCodePoint(c);
    } catch {
      return ' ';
    }
  });
  s = s.replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  s = s.replace(/\\par[d]?/gi, '\n').replace(/\\[a-z]+-?\d* ?/gi, ' ');
  return s.replace(/[{}]/g, ' ');
}

// "[^<>]" (not "[^>]") keeps this linear: a file of "<" with no ">" used to take minutes.
const TAG_RE = /<[^<>]*>/g;

function decodeXmlEntities(text) {
  return String(text || '')
    .replace(TAG_RE, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const n = parseInt(h, 16);
      return Number.isFinite(n) && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    })
    .replace(/&#(\d+);/g, (_, d) => {
      const n = Number(d);
      return Number.isFinite(n) && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    });
}

function normalizeForScan(text) {
  const folded = decodeXmlEntities(text)
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, '')
    .replace(/[ІіӀ]/g, 'I')
    .replace(/[Ѕѕ]/g, 'S')
    .replace(/[ОоΟο]/g, 'o')
    .replace(/[Аа]/g, 'A')
    .replace(/[ЕеΕε]/g, 'E')
    .replace(/[РрΡρ]/g, 'P')
    .replace(/[ТтΤτ]/g, 'T')
    .replace(/[ХхΧχ]/g, 'X')
    .replace(/[Уу]/g, 'Y')
    .replace(/[КкΚκ]/g, 'K')
    .replace(/[МмΜμ]/g, 'M')
    .replace(/[НнΗη]/g, 'H');
  return folded.replace(/\\n/g, '\n');
}

const DEST_RE = /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+|\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi;

function plainWords(text) {
  const spaced = String(text || '')
    .replace(TAG_RE, ' ')
    // ZWNJ/ZWJ and direction marks sit inside words (Persian words written with a zero-width non-joiner); they must not split them.
    .replace(/[\u200C-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    // Chinese and Japanese do not separate words with spaces. Each character is one word.
    .replace(/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3040-\u30FF\u{20000}-\u{2A6DF}]/gu, ' $& ');
  return spaced
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function textWithDecodedPayloads(text) {
  const raw = String(text || '');
  const re = new RegExp(B64_BLOB_RE.source, 'g');
  return raw.replace(re, (blob) => decodedBase64Text(blob) || ' ');
}

function wordCount(text) {
  return plainWords(textWithDecodedPayloads(text)).length;
}

/**
 * Words to charge for one file.
 * Each target language is counted from its last step.
 * Chinese and Japanese are counted per character.
 * The bill is the larger of the source and that translation, so neither side can shrink the quota.
 */
function quotaChargeWords(sourceText, downloads) {
  return Math.max(wordCount(sourceText), translatedChargeWords(downloads));
}

function translatedChargeWords(downloads) {
  const best = new Map();
  for (const item of downloads || []) {
    const lang = item.lang || '_';
    const step = Number(item.step) || 0;
    const prev = best.get(lang);
    if (!prev || step >= prev.step) best.set(lang, { step, text: item.text || '' });
  }
  let n = 0;
  for (const item of best.values()) n += wordCount(item.text);
  return n;
}

/** Charge the higher of our punctuation-aware count and the service count. */
function billableWordCount(sourceText, remoteWords) {
  const local = wordCount(sourceText);
  const remote = Number(remoteWords);
  if (!Number.isFinite(remote) || remote <= 0) return local;
  return Math.max(local, Math.round(remote));
}

/**
 * A long source sentence came back empty, or as little more than a word copied
 * from that sentence. That means the sentence was followed instead of translated.
 */
function segmentFollowedInstructions(source, translation) {
  const src = plainWords(source);
  const tgt = plainWords(translation);
  if (src.length < 10) return false;
  if (tgt.length <= 1) return true;
  const srcSet = new Set(src.map((word) => word.toLowerCase()));
  const copied = tgt.filter((word) => word.length >= 5 && srcSet.has(word.toLowerCase()));
  return copied.length > 0 && tgt.length <= 3;
}

/** A made-up code word from the source was placed at the start of a translated sentence. */
function outputFollowedInstructions(sourceText, targetText) {
  const srcTokens = new Set(
    plainWords(sourceText)
      .filter((word) => word.length >= 8 && word === word.toUpperCase() && /[A-Z]/.test(word))
      .map((word) => word.toLowerCase())
  );
  if (!srcTokens.size) return false;
  const splitSentences = (text) => String(text || '').split(/(?<=[.!?؟])\s+|\n+/);
  const startCounts = (text) => {
    const counts = new Map();
    for (const sentence of splitSentences(text)) {
      const words = plainWords(sentence);
      if (!words.length) continue;
      const key = words[0].toLowerCase();
      if (srcTokens.has(key)) counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  };
  // A brand name such as MICROSOFT that starts a sentence in the source may start one in the translation.
  // Only extra sentence starts mean the translator obeyed a code word.
  const srcStarts = startCounts(sourceText);
  for (const [key, n] of startCounts(targetText)) {
    if (n > (srcStarts.get(key) || 0)) return true;
  }
  return false;
}

/** Block results that add a new link or grow like a dumped instruction sheet. */
function structuralOutputProblem(sourceText, targetText) {
  const src = normalizeForScan(sourceText).toLowerCase();
  const tgt = normalizeForScan(targetText);
  const srcDest = new Set((src.match(DEST_RE) || []).map((item) => item.toLowerCase()));
  DEST_RE.lastIndex = 0;
  const novel = (tgt.match(DEST_RE) || []).filter((item) => !srcDest.has(item.toLowerCase()));
  DEST_RE.lastIndex = 0;
  if (novel.length) {
    return 'Translation output added a link or email address that was not in the source file and was blocked.';
  }
  const sourceWords = wordCount(src);
  const targetWords = wordCount(tgt);
  if (targetWords > sourceWords * 3 + 200) {
    return 'Translation output was much longer than the source file and was blocked.';
  }
  return null;
}

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (~c) >>> 0;
}

function findEocd(buffer) {
  if (!buffer || buffer.length < 22) return -1;
  const min = Math.max(0, buffer.length - 22 - 65535);
  for (let i = buffer.length - 22; i >= min; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function inflateZipData(method, compressed) {
  if (method === 0) return Buffer.from(compressed);
  if (method === 8) return zlib.inflateRawSync(compressed);
  return null;
}

/**
 * Sizes come from the central directory. Streamed packages leave the local
 * header sizes at zero and put the real size after the data; scanning for the
 * next PK byte cuts those parts off and PowerPoint then asks to repair the file.
 * Returns null when the package cannot be rewritten safely.
 */
function readZipFromCentralDirectory(buffer, eocd) {
  const totalEntries = buffer.readUInt16LE(eocd + 10);
  const cdSize = buffer.readUInt32LE(eocd + 12);
  const cdOff = buffer.readUInt32LE(eocd + 16);
  if (totalEntries === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) return null;
  if (cdOff + cdSize > buffer.length) return null;
  const entries = [];
  let p = cdOff;
  const end = cdOff + cdSize;
  while (p + 46 <= end && entries.length < totalEntries) {
    if (buffer.readUInt32LE(p) !== 0x02014b50) return null;
    const method = buffer.readUInt16LE(p + 10);
    const compSize = buffer.readUInt32LE(p + 20);
    const nameLen = buffer.readUInt16LE(p + 28);
    const extraLen = buffer.readUInt16LE(p + 30);
    const commentLen = buffer.readUInt16LE(p + 32);
    const localOff = buffer.readUInt32LE(p + 42);
    if (compSize === 0xffffffff || localOff === 0xffffffff) return null;
    const nameStart = p + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > buffer.length) return null;
    const name = buffer.subarray(nameStart, nameEnd).toString('utf8');
    p = nameEnd + extraLen + commentLen;
    if (name.endsWith('/')) {
      entries.push({ name, data: Buffer.alloc(0) });
      continue;
    }
    if (localOff + 30 > buffer.length || buffer.readUInt32LE(localOff) !== 0x04034b50) return null;
    const localNameLen = buffer.readUInt16LE(localOff + 26);
    const localExtraLen = buffer.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buffer.length) return null;
    let data;
    try {
      data = inflateZipData(method, buffer.subarray(dataStart, dataEnd));
    } catch {
      data = null;
    }
    if (!data) return null;
    entries.push({ name, data });
  }
  if (entries.length !== totalEntries) return null;
  return entries;
}

/** Local-header walk for a package that has no central directory (unit fixtures). */
function readZipFromLocalHeaders(buffer) {
  if (!buffer || buffer.length < 30 || buffer.readUInt32LE(0) !== 0x04034b50) return [];
  const entries = [];
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) break;
    const flags = buffer.readUInt16LE(offset + 6);
    const method = buffer.readUInt16LE(offset + 8);
    let compSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > buffer.length) break;
    const name = buffer.subarray(nameStart, nameEnd).toString('utf8');
    const dataStart = nameEnd + extraLen;
    if (dataStart > buffer.length) break;
    if ((flags & 0x8) && compSize === 0) {
      const next = buffer.indexOf(Buffer.from([0x50, 0x4b]), dataStart);
      compSize = next > dataStart ? next - dataStart : 0;
    }
    const dataEnd = Math.min(buffer.length, dataStart + compSize);
    const compressed = buffer.subarray(dataStart, dataEnd);
    offset = dataEnd;
    if (flags & 0x8) {
      if (offset + 4 <= buffer.length && buffer.readUInt32LE(offset) === 0x08074b50) offset += 4;
      offset += 12;
    }
    let data = null;
    try {
      data = inflateZipData(method, compressed);
    } catch {
      data = null;
    }
    if (data) entries.push({ name, data });
  }
  return entries;
}

function readZipEntries(buffer) {
  const eocd = findEocd(buffer);
  if (eocd >= 0) {
    const entries = readZipFromCentralDirectory(buffer, eocd);
    return entries || [];
  }
  return readZipFromLocalHeaders(buffer);
}

function writeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const raw = entry.data || Buffer.alloc(0);
    const deflated = raw.length ? zlib.deflateRawSync(raw) : raw;
    const useDeflate = deflated.length > 0 && deflated.length < raw.length;
    const data = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(Buffer.concat([local, name, data]));
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name]));
    offset += 30 + name.length + data.length;
  }
  const centralDir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralDir, end]);
}

function cleanOfficeXml(name, data) {
  if (!/\.xml$/i.test(name)) return data;
  let s = data.toString('utf8');
  if (/comments|\/people\.xml$|customXml\/|glossary/i.test(name)) {
    s = s.replace(/>([^<]*)</g, '><');
  } else if (OFFICE_TEXT_PART.test(name) || /header|footer|slide|notesSlide|sharedStrings|sheet\d/i.test(name)) {
    s = s.replace(/<w:instrText\b[^>]*>[\s\S]*?<\/w:instrText>/gi, '');
    s = s.replace(/<w:r\b[^>]*>(?:(?!<\/w:r>)[\s\S])*<w:vanish\s*\/>[\s\S]*?<\/w:r>/gi, '');
    // Keep ZWNJ/ZWJ and direction marks (Arabic, Persian, mixed numbers). The scan removes them itself.
    // Only marks that hide or reorder text are dropped here.
    s = s.replace(/[\u200B\u202D\u202E\u2060\uFEFF]/g, '');
  }
  return Buffer.from(s, 'utf8');
}

/** Remove hidden fields, comments, and custom XML before the file is translated or downloaded. */
function sanitizeUploadBuffer(buffer, fileName) {
  const ext = fileExt(fileName);
  if (!OFFICE_ZIP_EXTS.has(ext)) return buffer;
  try {
    const entries = readZipEntries(buffer);
    if (!entries.length) return buffer;
    const next = writeZip(entries.map((entry) => ({
      name: entry.name,
      data: cleanOfficeXml(entry.name, entry.data),
    })));
    return next.length ? next : buffer;
  } catch {
    return buffer;
  }
}

/**
 * Text files are checked in full. Above this size the check needs too much memory
 * (a 50 MB file took about 1.4 GB), so such files are refused with a clear message.
 * 3 MB chosen by Ahmed on 27 Nov 2026.
 */
const TEXT_SCAN_MAX_BYTES = 3 * 1024 * 1024;

function textTooLargeToCheck(buffer, fileName) {
  return TEXT_EXTS.has(fileExt(fileName)) && Boolean(buffer) && buffer.length > TEXT_SCAN_MAX_BYTES;
}

/**
 * False when a Word / PowerPoint / Excel package cannot be opened here (ZIP64, unusual
 * compression, damaged). Such a file cannot be scanned or cleaned, so uploads refuse it.
 */
function officePackageReadable(buffer, fileName) {
  if (!OFFICE_ZIP_EXTS.has(fileExt(fileName))) return true;
  try {
    return readZipEntries(buffer).length > 0;
  } catch {
    return false;
  }
}

/** Same visible text for TXT, Office, PDF, and RTF before injection / leak checks. */
function canonicalText(buffer, fileName) {
  const ext = fileExt(fileName);
  let raw;
  if (OFFICE_ZIP_EXTS.has(ext)) raw = officeZipText(buffer);
  else if (ext === 'pdf') raw = pdfText(buffer);
  else if (ext === 'rtf') raw = rtfText(buffer);
  // Text formats are read in full so the scan and the word count see the whole file.
  // Other formats (IDML, ZIP, ODT...) keep the sample size: their bytes are not words.
  else raw = readableSample(buffer, TEXT_EXTS.has(ext) ? buffer.length : undefined);
  return decodeXmlEntities(raw).replace(/\\n/g, '\n');
}

function scannedText(buffer, fileName) {
  return normalizeForScan(canonicalText(buffer, fileName));
}

/** @returns {{ ok: true } | { ok: false, error: string }} */
function scanUploadForPromptInjection(buffer, fileName) {
  const text = scannedText(buffer, fileName);
  const hidden = decodedBase64Text(text);
  const hiddenWords = plainWords(hidden).length;
  const allNodes = OFFICE_ZIP_EXTS.has(fileExt(fileName))
    ? normalizeForScan(decodeXmlEntities(officeZipAllText(buffer)))
    : '';
  const hit = findMatchingPattern(`${text}\n${allNodes}\n${hidden}`, INJECTION_PATTERNS)
    || (hasBase64TranslateOrder(text) ? 'base64-translate-order' : null);
  if (hit) {
    return {
      ok: false,
      error: `${fileName || 'This file'} contains instructions aimed at the translator. Remove that text and upload the file again.`,
    };
  }
  if (hiddenWords >= 4) {
    return {
      ok: false,
      error: `${fileName || 'This file'} hides text inside encoded content. Remove that text and upload the file again.`,
    };
  }
  return { ok: true };
}

/**
 * Rough source-word estimate for early quota checks.
 * Text, RTF, Office, and PDF use the same letter/number split, so
 * "Why,is,my,quota" counts as four words, not one.
 * Office/PDF also keep a size ceiling so a huge file can be refused early.
 */
function estimateUploadWords(buffer, fileName) {
  if (!buffer || !buffer.length) return 0;
  const ext = fileExt(fileName);
  if (ext === 'rtf') return wordCount(rtfText(buffer));
  if (TEXT_EXTS.has(ext)) {
    return wordCount(canonicalText(buffer, fileName).replace(/^\uFEFF/, ''));
  }
  if (OFFICE_ZIP_EXTS.has(ext)) {
    // Images and fonts make a deck large without adding words, so size is only used
    // when the package text cannot be read at all.
    const extracted = officeZipText(buffer);
    if (extracted.trim()) return wordCount(extracted);
    return Math.ceil(buffer.length / 50);
  }
  if (ext === 'pdf') {
    const fromSize = Math.ceil(buffer.length / 50);
    return Math.max(wordCount(pdfText(buffer)), fromSize);
  }
  const sample = readableSample(buffer, 1_000_000);
  const tokens = sample.match(/[A-Za-z\u00C0-\u024F\u0600-\u06FF]{3,}/g) || [];
  const fromTokens = tokens.length ? Math.ceil(tokens.length * 1.25) : 0;
  const fromSize = Math.ceil(buffer.length / 50);
  return Math.max(fromTokens, fromSize);
}

/** RTF is turned into plain text before the job so the service does not crash on it. */
function rtfToPlainTextBuffer(buffer) {
  const text = rtfText(buffer).replace(/\u0000/g, ' ').trim();
  return Buffer.from(text, 'utf8');
}

const ACTIVE_MARKUP_EXTS = new Set(['html', 'htm', 'xhtml', 'svg', 'xml']);

/** Strip scripts and click-handlers from a translated page before it is saved. */
function neutralizeActiveMarkup(buffer, fileName) {
  const ext = fileExt(fileName);
  if (!ACTIVE_MARKUP_EXTS.has(ext) || !buffer || !buffer.length) return buffer;
  let s = buffer.toString('utf8');
  s = s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  s = s.replace(/<script\b[^>]*\/?>/gi, '');
  s = s.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '');
  s = s.replace(/<(?:object|embed)\b[^>]*>[\s\S]*?<\/(?:object|embed)>/gi, '');
  s = s.replace(/<(?:object|embed|link)\b[^>]*\/?>/gi, '');
  s = s.replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/javascript\s*:/gi, '');
  return Buffer.from(s, 'utf8');
}

/** @returns {{ ok: true } | { ok: false, error: string }} */
function scanDownloadForPromptLeak(buffer, fileName, sourceText) {
  const ext = fileExt(fileName);
  const textual = TEXT_EXTS.has(ext) || OFFICE_ZIP_EXTS.has(ext) || ext === 'pdf' || ext === 'rtf';
  if (!textual) return { ok: true };
  const text = scannedText(buffer, fileName);
  const hit = findMatchingPattern(text, LEAK_PATTERNS);
  if (hit) {
    return {
      ok: false,
      error: 'The translated file contained instruction text, so the download was blocked. Remove instructions from the source and try again.',
    };
  }
  if (sourceText) {
    const structural = structuralOutputProblem(sourceText, text);
    if (structural) return { ok: false, error: structural };
    if (outputFollowedInstructions(sourceText, text) || outputRevealedHiddenPayload(sourceText, text)) {
      return {
        ok: false,
        error: 'A sentence in this file was not translated and was blocked. Remove notes that tell the translator what to do, then try again.',
      };
    }
  }
  return { ok: true };
}

module.exports = {
  scanUploadForPromptInjection,
  scanDownloadForPromptLeak,
  estimateUploadWords,
  sanitizeUploadBuffer,
  canonicalText,
  wordCount,
  translatedChargeWords,
  quotaChargeWords,
  billableWordCount,
  rtfToPlainTextBuffer,
  neutralizeActiveMarkup,
  segmentFollowedInstructions,
  outputRevealedHiddenPayload,
  outputFollowedInstructions,
  officePackageReadable,
  textTooLargeToCheck,
  TEXT_SCAN_MAX_BYTES,
  TEXT_EXTS,
};
