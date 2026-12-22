// js/mathgate.js
// Shared math-gate UI component for parent verification and grace time overrides.
import { makeChallenge, checkAnswer } from "./gate.js";


function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

function focusables(container) {
  if (!container) return [];
  const all = container.querySelectorAll("button, input");
  const out = [];
  for (let i = 0; i < all.length; i++) {
    if (all[i].offsetParent !== null) out.push(all[i]);
  }
  return out;
}

// Build and display a math-gate challenge.
// opts:
//   container: DOM element to render into (will be cleared)
//   onSuccess: callback when answer is correct
//   onRetry: callback when answer is wrong (gets called with retry count)
//   onClose: optional callback for close button
//   inlineAnswer: start on the equation and show digits after the equals sign
//   title: optional custom title (default "Grown-ups only")
//   keypadClass: optional custom class for keypad container (default "parent__pad")
//   showCloseBtn: whether to show close button (default true)
export function buildMathGate(opts) {
  const container = opts.container;
  const onSuccess = opts.onSuccess || function () {};
  const onRetry = opts.onRetry || function () {};
  const onClose = opts.onClose || null;
  const title = opts.title || "Grown-ups only";
  const keypadClass = opts.keypadClass || "parent__pad";
  const showCloseBtn = opts.showCloseBtn !== false;
  const retryCount = opts.retryCount || 0;

  const challenge = makeChallenge();
  let answer = "";

  container.innerHTML = "";
  const panel = el("div", "parent__panel parent__gate");

  // Lock badge (grown-up gate) above the title.
  const badge = el("div", "parent__gate-badge");
  badge.innerHTML = '<svg viewBox="0 0 24 24" class="bt-icon"><rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path><circle cx="12" cy="15.5" r="1.4" fill="currentColor" stroke="none"></circle></svg>';
  panel.appendChild(badge);

  // Title
  panel.appendChild(el("h2", "parent__title", title));

  // Optional subtitle (only shown when caller supplies one).
  if (opts.subtitle) {
    panel.appendChild(el("p", "parent__gate-sub", opts.subtitle));
  }

  // Close button (if requested)
  if (showCloseBtn && onClose) {
    const gclose = el("button", "closebtn", "✕");
    gclose.setAttribute("aria-label", "Close");
    gclose.addEventListener("click", onClose);
    panel.appendChild(gclose);
  }

  const equation = el("p", "parent__challenge", challenge.a + " × " + challenge.b + " = ");
  panel.appendChild(equation);
  const display = el(opts.inlineAnswer ? "span" : "div", "parent__answer");
  if (opts.inlineAnswer) {
    equation.tabIndex = -1;
    display.setAttribute("aria-live", "polite");
    equation.appendChild(display);
  } else {
    equation.appendChild(document.createTextNode("?"));
    panel.appendChild(display);
  }
  function refresh() {
    display.textContent = answer === "" ? "—" : answer;
  }
  refresh();

  // Retry message if applicable
  if (retryCount > 0) {
    panel.appendChild(el("p", "parent__status", "Try again"));
  }

  // Submit (correct -> onSuccess, wrong -> onRetry). Triggered by the OK key.
  function submit() {
    if (checkAnswer(challenge, answer)) {
      if (typeof onSuccess === "function") onSuccess(challenge, answer);
    } else if (typeof onRetry === "function") {
      onRetry(retryCount + 1, challenge, answer);
    }
  }

  // Keypad — a 4x3 grid. The last row is delete · 0 · OK (submit), matching
  // the design (no separate Enter button, no Clear key). OK lives in the grid so
  // the dashboard's grid D-pad nav reaches it with no special-casing.
  const pad = el("div", keypadClass);
  // "del" draws an SVG icon: the TV fonts have no backspace character (U+232B
  // showed as a box on the TV).
  const labels = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "del", "0", "OK"];
  const keyButtons = [];
  labels.forEach(function (label) {
    var keyCls = "parent__key";
    if (label === "del") keyCls += " parent__key--del";
    else if (label === "OK") keyCls += " parent__key--ok";
    const b = el("button", keyCls, label === "del" ? "" : label);
    if (label === "del") {
      b.setAttribute("aria-label", "Delete");
      b.innerHTML = '<svg class="parent__key-icon" viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7z"/>' +
        '<path d="M12.5 9.5l5 5M17.5 9.5l-5 5"/></svg>';
    }
    b.addEventListener("click", function () {
      b.focus(); // keep focus on the pressed key (taps/pointer clicks don't always focus)
      if (label === "del") {
        answer = answer.slice(0, -1);
        refresh();
      } else if (label === "OK") {
        submit();
      } else if (answer.length < 3) {
        answer += label;
        refresh();
      }
    });
    pad.appendChild(b);
    keyButtons.push(b);
  });
  panel.appendChild(pad);

  // Footer label — reinforces this is a grown-up gate.
  panel.appendChild(el("p", "parent__gate-foot", "GROWN-UPS ONLY"));

  container.appendChild(panel);

  if (opts.inlineAnswer) {
    equation.focus();
  } else {
    keyButtons[0].focus();
  }

  return {
    challenge: challenge,
    focusables: focusables(container),
  };
}

// Both keypads use the same three columns, including Delete, 0 and OK.
export function moveKeypadFocus(gate, direction) {
  const keys = Array.from(gate.querySelectorAll(".parent__key"));
  if (!keys.length) return;
  const i = keys.indexOf(document.activeElement);
  if (i < 0) { keys[0].focus(); return; }
  let next = i;
  if (direction === "ArrowLeft" && i % 3 > 0) next--;
  if (direction === "ArrowRight" && i % 3 < 2) next++;
  if (direction === "ArrowUp") next -= 3;
  if (direction === "ArrowDown") next += 3;
  if (keys[next]) keys[next].focus();
}
