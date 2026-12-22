# Contributing to Bobo TV

Thanks for helping. Bobo TV is a kids' video app, so two things come first:
children stay inside the approved channels, and the app stays fast on a 2021
Samsung TV (Tizen 6.0, Chromium 76).

## Before you start

- **Bugs:** open an issue with the bug form. Do not post family codes, device
  IDs or pictures of children.
- **Features and behavior changes:** open an issue first, so we agree on the
  idea before you write code.
- **Security problems:** do not open an issue. Read [SECURITY.md](SECURITY.md).
- Small fixes (typos, docs, an obvious bug) can go straight to a pull request.

By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Set up

You need Node.js 22 or newer and Python 3. There are no npm dependencies and
no build step.

```bash
git clone https://github.com/<you>/BoboTV.git
cd BoboTV
./bobo verify      # syntax check, Chromium 76 scan, unit tests
npm run serve      # http://localhost:8080
```

The static server has no `/api`. To see a feed, mock `/api/feed` or seed
`localStorage` (see [AGENTS.md](AGENTS.md)). For the Android wrapper, read
[android/README.md](android/README.md). You need no keys to contribute: the
YouTube key and signing keys stay with the people who deploy.

## Rules for code

Read [AGENTS.md](AGENTS.md). The short version:

- **Chromium 76:** no `?.`, `??`, `replaceAll()`, `Promise.allSettled()`,
  `clamp()`, `min()`, `max()`, `inset:`, `aspect-ratio` or flex `gap`. One of
  these blanks the whole app on the TV, with no error.
- **Speed on the TV:** animate only `transform` and `opacity`. Do not
  transition `transform` on cards. Keep the shared focus ring.
- **Kids' safety:** the kids' screens get no search, no links out, no comments
  and no related videos. Search stays behind the Parents gate.
- **Privacy:** no tracking, no new third-party requests from the browser. The
  client never calls YouTube directly.
- **Tests:** new logic gets a unit test in `test/` (Node built-in runner).
- **Style:** vanilla JS (ES modules in `js/`, CommonJS in `api/`), 2-space
  indent, plain words in UI text.

## Pull requests

1. Fork the repo and create a branch from `main`.
2. Keep one change per pull request.
3. Run `./bobo verify` and fill in the pull request checklist.
4. For UI changes, add screenshots at TV size (1920×1080) and phone size.

Every pull request runs these checks, and all must pass before merge:

| Check | What it runs |
|---|---|
| Web tests and Chromium 76 scan | `./bobo verify` and `./bobo secrets` |
| Android build and lint | `./gradlew assembleDebug lintDebug` |
| Secret scan (gitleaks) | gitleaks over the branch history |
| CodeQL | Code scanning for JavaScript and Java |

The maintainer reviews every pull request and merges it with a squash merge.
Checks for a first-time contributor start after the maintainer approves the
run.

## License

By contributing, you agree that your work is released under the
[MIT License](LICENSE).
