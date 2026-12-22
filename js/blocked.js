// "This device is blocked" screen. The server answers 403 {error: "blocked",
// review: "none"|"sent"} when the admin blocked this device (or the network it
// last used). The screen explains it and lets a grown-up ask for a review,
// with an optional short note. Works with the TV remote, touch and a keyboard.
var BACK_KEYCODE = 10009;

export var REVIEW_MAX = 300;

// True when a reply is the server's "blocked" answer.
export function isBlockedReply(status, body) {
  return status === 403 && !!body && body.error === "blocked";
}

function el(doc, tag, cls, text) {
  var e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

// opts: { root, review: "none"|"sent", sendReview(message) -> Promise<{ok, status, body}>, doc }
// Builds the screen into root and returns {root, button, note, status}.
export function showBlocked(opts) {
  var doc = opts.doc || document;
  var root = opts.root;
  root.innerHTML = "";
  root.classList.remove("hidden");

  var panel = el(doc, "div", "parent__panel parent__gate setup__panel blocked__panel");
  var badge = el(doc, "div", "parent__gate-badge blocked__badge");
  badge.innerHTML = '<svg viewBox="0 0 24 24" class="bt-icon" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M5.6 5.6l12.8 12.8"></path></svg>';
  panel.appendChild(badge);
  panel.appendChild(el(doc, "h2", "parent__title", "This device is blocked"));
  panel.appendChild(el(doc, "p", "parent__gate-sub",
    "Bobo TV stopped this device because of unusual activity. If you think this is a mistake, a grown-up can ask us to review it."));

  var note = el(doc, "textarea", "blocked__note");
  note.setAttribute("maxlength", String(REVIEW_MAX));
  note.setAttribute("rows", "3");
  note.setAttribute("placeholder", "Optional: tell us anything that helps (no personal details).");
  note.setAttribute("aria-label", "Note for the review (optional)");
  panel.appendChild(note);

  var button = el(doc, "button", "bt-btn setup__btn setup__btn--primary", "Ask for a review");
  button.type = "button";
  panel.appendChild(button);
  var status = el(doc, "p", "setup__status blocked__status", "");
  status.setAttribute("role", "status");
  panel.appendChild(status);
  root.appendChild(panel);

  function sent(already) {
    button.disabled = true;
    button.textContent = "Review requested";
    note.disabled = true;
    note.classList.add("hidden");
    status.className = "setup__status blocked__status blocked__status--ok";
    status.textContent = already
      ? "We already have your review request. We will look at it soon."
      : "Thanks. We will look at it soon. Open Bobo TV again later to check.";
  }

  if (opts.review === "sent") sent(true);

  button.addEventListener("click", function () {
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = "Sending…";
    var text = String(note.value || "").slice(0, REVIEW_MAX);
    Promise.resolve().then(function () { return opts.sendReview(text); }).then(function (r) {
      if (r && r.ok) { sent(!!(r.body && r.body.alreadySent)); return; }
      button.disabled = false;
      status.className = "setup__status blocked__status";
      status.textContent = r && r.status === 429
        ? "Too many requests today. Try again tomorrow."
        : r && r.status === 0 ? "Can't reach Bobo TV. Check your internet connection." : "Something went wrong. Try again.";
    }, function () {
      button.disabled = false;
      status.textContent = "Something went wrong. Try again.";
    });
  });

  // Keep the remote inside the screen: Up/Down move between the note and the
  // button; Back does nothing (there is nowhere to go back to).
  if (doc.addEventListener) {
    doc.addEventListener("keydown", function (e) {
      if (root.classList.contains("hidden")) return;
      if (e.keyCode === BACK_KEYCODE) { e.preventDefault(); return; }
      if (e.key === "ArrowDown" && doc.activeElement === note) { e.preventDefault(); button.focus(); }
      else if (e.key === "ArrowUp" && doc.activeElement === button && !note.disabled) { e.preventDefault(); note.focus(); }
    }, true);
  }
  if (button.focus) { if (button.disabled) { if (root.focus) root.focus(); } else button.focus(); }
  return { root: root, button: button, note: note, status: status };
}
