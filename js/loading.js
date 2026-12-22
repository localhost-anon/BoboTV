// Shared loading indicator. Inserts a spinner node into a container and removes
// it on completion. Idempotent; safe to call repeatedly.
export function showLoading(el) {
  if (!el || el.querySelector(".spinner")) return;
  var s = document.createElement("div");
  s.className = "spinner";
  s.setAttribute("aria-label", "Loading");
  el.appendChild(s);
  el.classList.add("is-loading");
}
export function hideLoading(el) {
  if (!el) return;
  var s = el.querySelector(".spinner");
  if (s) s.parentNode.removeChild(s);
  el.classList.remove("is-loading");
}

// Full-feed loader: one orbit spinner at the centre of the screen, at the same
// place as the splash spinner. The feed is a GPU-composited scroll box
// (transform), so a fixed child would centre on the feed, not the screen; the
// loader therefore mounts next to the feed and goes away as soon as the feed
// content replaces the anchor (innerHTML reset). Only the orbit rotates.
export function showFeedLoader(el) {
  if (!el) return;
  var old = document.querySelectorAll(".bt-loader");
  for (var i = 0; i < old.length; i++) old[i].parentNode.removeChild(old[i]);
  el.classList.add("feed--sections");
  el.innerHTML = '<div class="bt-loader-anchor" aria-hidden="true"></div>';
  var loader = document.createElement("div");
  loader.className = "bt-loader";
  loader.setAttribute("role", "status");
  loader.setAttribute("aria-label", "Loading videos");
  loader.innerHTML = '<div class="bt-loader__ring"><div class="bt-loader__orbit">' +
    '<span class="bt-loader__planet"></span></div></div>' +
    '<div class="bt-loader__text">Loading videos…</div>';
  var host = el.parentNode || document.body;
  host.insertBefore(loader, el.nextSibling);
  if (typeof MutationObserver !== "function") return;
  var watch = new MutationObserver(function () {
    if (el.querySelector(".bt-loader-anchor")) return;
    watch.disconnect();
    if (loader.parentNode) loader.parentNode.removeChild(loader);
  });
  watch.observe(el, { childList: true });
}
