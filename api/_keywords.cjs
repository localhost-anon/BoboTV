// Family keyword filter (CommonJS; the client copy is js/keywords.js and a
// test keeps the two the same). A video is hidden when a keyword is a whole
// word, or a whole phrase, in its title, description or tags.
// "ghost" matches "Ghost", "ghosts" and "ghostly", not "ghostwriter".
// "witch" matches "witches" and "witchy", not "switch".
// Devanagari words match with common Hindi and Marathi endings (भूतों, भूते).

// A family with no saved list gets these. A saved empty list means "none".
const DEFAULT_KEYWORDS = [
  "ghost", "witch", "zombie", "monster", "horror", "scary", "vampire",
  "skeleton", "blood", "bhoot", "chudail", "भूत", "चुड़ैल"
];
const MAX_KEYWORDS = 50;
const MAX_KEYWORD_LEN = 40;

// Letters, marks and digits stay; everything else becomes one space.
const NOT_WORD = /[^\p{L}\p{M}\p{N}]+/gu;
const DEVANAGARI = /[\u0900-\u097F]/;

function normalize(text) {
  return String(text || "").normalize("NFC").toLowerCase().replace(NOT_WORD, " ").trim();
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

// Returns a cleaned list (lowercase, no duplicates), or null for a bad value.
function cleanKeywords(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  const seen = Object.create(null);
  for (let i = 0; i < list.length && out.length < MAX_KEYWORDS; i++) {
    const k = normalize(typeof list[i] === "string" ? list[i].slice(0, MAX_KEYWORD_LEN * 2) : "").slice(0, MAX_KEYWORD_LEN).trim();
    if (k && !seen[k]) { seen[k] = true; out.push(k); }
  }
  return out;
}

function familyKeywords(data) {
  return Array.isArray(data && data.keywords) ? data.keywords : DEFAULT_KEYWORDS.slice();
}

// One regular expression for the whole list. Text is normalized and padded
// with spaces, so " word " marks a whole word.
function compile(keywords) {
  const parts = (keywords || []).map(normalize).filter(Boolean).map(function (k) {
    const ending = DEVANAGARI.test(k) ? "(?:ों|ें|े|ो|ी|ां)?" : "(?:s|es|ly|y)?";
    return escapeRe(k) + ending;
  });
  if (!parts.length) return null;
  return new RegExp(" (?:" + parts.join("|") + ") ", "u");
}

function matches(re, text) {
  if (!re) return false;
  return re.test(" " + normalize(text) + " ");
}

// The text the crawl stores for one video: title, description and tags.
function matchText(snippet) {
  const s = snippet || {};
  const tags = Array.isArray(s.tags) ? s.tags.join(" ") : "";
  return normalize([s.title || "", s.description || "", tags].join(" ")).slice(0, 6000);
}

module.exports = { DEFAULT_KEYWORDS, MAX_KEYWORDS, MAX_KEYWORD_LEN, normalize, cleanKeywords, familyKeywords, compile, matches, matchText };
