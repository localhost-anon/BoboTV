// Family keyword filter: client copy of api/_keywords.cjs (a test keeps the
// two the same). Used for Favorites and Continue watching rows that keep their
// own copy of a video. A video is hidden when a keyword is a whole
// word, or a whole phrase, in its title, description or tags.
// "ghost" matches "Ghost", "ghosts" and "ghostly", not "ghostwriter".
// "witch" matches "witches" and "witchy", not "switch".
// Devanagari words match with common Hindi and Marathi endings (भूतों, भूते).

// A family with no saved list gets these. A saved empty list means "none".
export var DEFAULT_KEYWORDS = [
  "ghost", "witch", "zombie", "monster", "horror", "scary", "vampire",
  "skeleton", "blood", "bhoot", "chudail", "भूत", "चुड़ैल"
];
export var MAX_KEYWORDS = 50;
export var MAX_KEYWORD_LEN = 40;

// Letters, marks and digits stay; everything else becomes one space.
var NOT_WORD = /[^\p{L}\p{M}\p{N}]+/gu;
var DEVANAGARI = /[\u0900-\u097F]/;

export function normalize(text) {
  return String(text || "").normalize("NFC").toLowerCase().replace(NOT_WORD, " ").trim();
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

// Returns a cleaned list (lowercase, no duplicates), or null for a bad value.
export function cleanKeywords(list) {
  if (!Array.isArray(list)) return null;
  var out = [];
  var seen = Object.create(null);
  for (var i = 0; i < list.length && out.length < MAX_KEYWORDS; i++) {
    var k = normalize(typeof list[i] === "string" ? list[i].slice(0, MAX_KEYWORD_LEN * 2) : "").slice(0, MAX_KEYWORD_LEN).trim();
    if (k && !seen[k]) { seen[k] = true; out.push(k); }
  }
  return out;
}

export function familyKeywords(data) {
  return Array.isArray(data && data.keywords) ? data.keywords : DEFAULT_KEYWORDS.slice();
}

// One regular expression for the whole list. Text is normalized and padded
// with spaces, so " word " marks a whole word.
export function compile(keywords) {
  var parts = (keywords || []).map(normalize).filter(Boolean).map(function (k) {
    var ending = DEVANAGARI.test(k) ? "(?:ों|ें|े|ो|ी|ां)?" : "(?:s|es|ly|y)?";
    return escapeRe(k) + ending;
  });
  if (!parts.length) return null;
  return new RegExp(" (?:" + parts.join("|") + ") ", "u");
}

export function matches(re, text) {
  if (!re) return false;
  return re.test(" " + normalize(text) + " ");
}

// The text the crawl stores for one video: title, description and tags.
export function matchText(snippet) {
  var s = snippet || {};
  var tags = Array.isArray(s.tags) ? s.tags.join(" ") : "";
  return normalize([s.title || "", s.description || "", tags].join(" ")).slice(0, 6000);
}
