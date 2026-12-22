// First-run screen for a device that is not in a family yet: join a family
// with a 6-digit code from another device, or start a new family. Works with
// the TV remote (arrows + OK), touch and a keyboard. Resolves with the family
// state from the server once the device is in a family.
import { nextByDirection, arrowDirection } from "./spatial.js";

var BACK_KEYCODE = 10009; // TV remote Back

function el(tag, cls, text) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

var MESSAGES = {
  bad_code: "That code didn't work. Check it, or make a new one.",
  family_full: "This family already has 5 devices. Remove one in Parents → Devices first.",
  too_many_attempts: "Too many tries. Wait a few minutes and try again.",
  too_many_families: "Too many new families today. Try again tomorrow.",
  device_taken: "This device can't join with that ID. Reinstall Bobo TV and try again.",
  offline: "Can't reach Bobo TV. Check the internet connection."
};

export function setupMessage(result) {
  if (!result || result.status === 0) return MESSAGES.offline;
  var code = result.body && result.body.error;
  return MESSAGES[code] || "Something went wrong. Try again.";
}

// opts: { root, join(code) -> Promise<{ok,status,body}>, create() -> same, notice }
export function runSetup(opts) {
  var root = opts.root;
  return new Promise(function (resolve) {
    var view = "home";
    var code = "";

    function buttons() {
      return Array.prototype.filter.call(root.querySelectorAll("button"), function (b) {
        return !b.disabled && b.offsetParent !== null;
      });
    }

    function onKey(e) {
      if (root.classList.contains("hidden")) return;
      if (e.keyCode === BACK_KEYCODE || e.key === "Escape") {
        if (view === "join") { e.preventDefault(); showHome(); }
        return;
      }
      if (view === "join") {
        if (/^[0-9]$/.test(e.key || "")) { e.preventDefault(); type(e.key); return; }
        if (e.key === "Backspace") { e.preventDefault(); erase(); return; }
      }
      var dir = arrowDirection(e);
      if (!dir) return;
      e.preventDefault();
      var list = buttons();
      var cur = list.indexOf(document.activeElement);
      if (cur < 0) { if (list[0]) list[0].focus(); return; }
      var rects = list.map(function (b) {
        var r = b.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      });
      var next = nextByDirection(rects, cur, dir);
      if (list[next]) list[next].focus();
    }
    document.addEventListener("keydown", onKey, true);

    function finish(state) {
      document.removeEventListener("keydown", onKey, true);
      root.classList.add("hidden");
      root.innerHTML = "";
      resolve(state);
    }

    function panel(title, sub) {
      root.innerHTML = "";
      var p = el("div", "parent__panel parent__gate setup__panel");
      var badge = el("div", "parent__gate-badge");
      badge.innerHTML = '<svg viewBox="0 0 24 24" class="bt-icon"><rect x="3" y="5" width="18" height="12" rx="2"></rect><path d="M8 21h8M12 17v4"></path></svg>';
      p.appendChild(badge);
      p.appendChild(el("h2", "parent__title", title));
      if (sub) p.appendChild(el("p", "parent__gate-sub", sub));
      root.appendChild(p);
      return p;
    }

    function showHome(message) {
      view = "home";
      var p = panel("Set up Bobo TV", "Join the devices in your family, or start a new family.");
      if (opts.notice) p.appendChild(el("p", "parent__gate-sub setup__notice", opts.notice));
      var join = el("button", "bt-btn setup__btn setup__btn--primary", "Join a family");
      join.type = "button";
      join.addEventListener("click", function () { showJoin(""); });
      var create = el("button", "bt-btn setup__btn", "Start a new family");
      create.type = "button";
      create.addEventListener("click", function () {
        create.disabled = true;
        join.disabled = true;
        status.textContent = "Setting up…";
        opts.create().then(function (r) {
          if (r.ok) { finish(r.body); return; }
          create.disabled = false;
          join.disabled = false;
          status.textContent = setupMessage(r);
          create.focus();
        });
      });
      var status = el("p", "parent__status setup__status", message || "");
      p.appendChild(join);
      p.appendChild(create);
      p.appendChild(status);
      root.classList.remove("hidden");
      join.focus();
    }

    var display = null;
    var status2 = null;
    function render() {
      if (!display) return;
      var shown = "";
      for (var i = 0; i < 6; i++) shown += (i < code.length ? code.charAt(i) : "•") + (i < 5 ? " " : "");
      display.textContent = shown;
    }
    function type(d) { if (code.length < 6) { code += d; render(); } if (code.length === 6) submit(); }
    function erase() { code = code.slice(0, -1); render(); }

    var busy = false;
    function submit() {
      if (busy || code.length !== 6) return;
      busy = true;
      status2.textContent = "Joining…";
      opts.join(code).then(function (r) {
        busy = false;
        if (r.ok) { finish(r.body); return; }
        status2.textContent = setupMessage(r);
        code = "";
        render();
        var first = root.querySelector(".parent__key");
        if (first) first.focus();
      });
    }

    function showJoin() {
      view = "join";
      code = "";
      var p = panel("Enter the join code", "On a device already in your family: Parents → Devices → Add a device.");
      display = el("p", "parent__challenge setup__code");
      display.setAttribute("aria-live", "polite");
      p.appendChild(display);
      render();
      var pad = el("div", "parent__pad");
      ["1", "2", "3", "4", "5", "6", "7", "8", "9", "del", "0", "OK"].forEach(function (label) {
        var b = el("button", "parent__key" + (label === "OK" ? " parent__key--ok" : label === "del" ? " parent__key--del" : ""), label === "del" ? "⌫" : label);
        b.type = "button";
        if (label === "del") b.setAttribute("aria-label", "Delete");
        b.addEventListener("click", function () {
          b.focus();
          if (label === "del") erase();
          else if (label === "OK") submit();
          else type(label);
        });
        pad.appendChild(b);
      });
      p.appendChild(pad);
      status2 = el("p", "parent__status setup__status", "");
      p.appendChild(status2);
      var back = el("button", "bt-btn setup__btn setup__btn--quiet", "Back");
      back.type = "button";
      back.addEventListener("click", function () { showHome(); });
      p.appendChild(back);
      root.classList.remove("hidden");
      pad.querySelector(".parent__key").focus();
    }

    showHome();
  });
}
