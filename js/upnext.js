// js/upnext.js
// Pure helper for the "Up next" chip. Given the ordered up-next list and the id
// of the video playing now, return the next item (wrapping after the last back
// to the first), or null when there is nothing meaningful to show. No DOM.

export function nextUpItem(videos, currentVideoId) {
  var list = videos || [];
  if (list.length <= 1) return null;
  var idx = -1;
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === currentVideoId) { idx = i; break; }
  }
  if (idx === -1) return null;
  return list[(idx + 1) % list.length];
}
