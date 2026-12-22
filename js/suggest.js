// Pure helper for the parent manager's default "Suggested channels" view.
// Returns the suggestions not already in the user's effective channel list,
// deduped by id, original order preserved. No DOM.
export function filterSuggestions(suggested, excludeIds) {
  const exclude = {};
  (excludeIds || []).forEach(function (id) { exclude[id] = true; });
  const out = [];
  const seen = {};
  (suggested || []).forEach(function (s) {
    if (!s || !s.id) return;
    if (exclude[s.id]) return;
    if (seen[s.id]) return;
    seen[s.id] = true;
    out.push(s);
  });
  return out;
}
