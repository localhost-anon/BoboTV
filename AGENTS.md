# Bobo TV — notes for coding agents

Bobo TV is a kids' video app for Samsung Tizen TVs and browsers. It shows only
the YouTube channels a grown-up approves. Read `README.md` first.

## Stack
- Vanilla HTML, CSS and ES modules. **No build step, no runtime dependencies.**
  Entry: `index.html` → `config/runtime.js` (deploy-time settings) →
  `js/boot.js` (one-time storage migration) → `js/app.js`.
- CSS loads in this order: `css/app.css` → `css/orbit.css` → `css/motion.css`.
  Colors, sizes and motion come from tokens on `:root`. Class prefix: `bt-`.
- Backend: Vercel functions in `api/` (CommonJS) and Upstash Redis through
  `api/_kv.cjs`. Redis keys start with `bobotv:`. Browser keys start with
  `bobotv.`.
- The client never calls YouTube. Only `api/` uses `YOUTUBE_API_KEY`.

## Commands
- `./bobo verify` — `node --check`, the Chromium-76 scan and the unit tests.
  Run it before every change you hand back.
- `npm test` — unit tests (Node built-in runner).
- `npm run test:tv` — browser regression suite. It needs `agent-browser` on
  PATH and serves the app on a loopback port with local fixtures.
- `npm run serve` — static server on :8080. There is no `/api` locally: mock
  `/api/feed` or seed `localStorage` (`bobotv.added`, `bobotv.config`,
  `bobotv.usage`) to see a feed.

## Chromium 76 rules (the TV engine)
A single unsupported token disables a whole script or stylesheet, with no
error on screen. Check every UI change against this list:
- JS: no `?.`, no `??`, no `replaceAll()`, no `Promise.allSettled()`.
- CSS: no `clamp()`, `min()`, `max()`, `inset:`, `aspect-ratio`, `:has()`.
- No `gap` on flex containers. Use `> * + *` margins. Grid `gap` is fine.
- Focus `outline` ignores `border-radius`. Kid screens use one shared focus
  ring (`js/focusring.js`); do not add per-element focus outlines there.
- Tizen fonts lack some symbols (for example ⌫ and ⊞). Use inline SVG.
- The TV Back key arrives as `keyCode 10009`. Match the number.

## TV performance
- Animate only `transform` and `opacity`. Do not transition `transform` on a
  card or anything inside a card: it was measured to triple key-to-frame time.
- Keep `contain: layout style paint` on `.tile` and `.browse__card`.
- No `filter: blur()`, `backdrop-filter`, animated `box-shadow`, or web fonts
  from a CDN. Fonts are self-hosted in `fonts/`.
- Near-white fills disappear on TV panels. Give cards a border and a shadow.

## Secrets and safety
- Never commit `config/runtime.js`, `.env`, `.vercel/`, `dist-web/`, API
  keys or signing files. `./bobo secrets` scans the tree.
- No secret ships to the browser. Each device signs its requests with a key
  derived from its seed (`js/identity.js`); the server checks the signature
  (`api/_family.cjs authenticate`). `BOBOTV_MASTER_KEY` (encrypts family keys)
  and `BOBOTV_ADMIN_TOKEN` live only in Vercel env and the git-ignored `.env`.
- Send request bodies as `text/plain` JSON (`createSigner` does this) so Vercel
  does not re-serialize them and the body hash still matches.
- Kids' screens must not gain search, links out or related videos.
