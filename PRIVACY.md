# Bobo TV privacy note

This note describes what Bobo TV stores and where, so a parent can decide
whether to use a hosted instance or run their own. It applies to the app code
in this repository and to the author's instance at `bobotv.pscloud.dev`,
which the author runs for families they invite. A self-hosted copy is under the control
of whoever runs it; this note is a template for them too.

Bobo TV has no accounts. It never asks for a name, an email address, a
password or a Google sign-in. Children never search YouTube; they only see
channels a grown-up approved.

## What the device keeps

The device keeps these in `localStorage`. The first three are also copied,
encrypted, to that device's record on the server (see below), so a reinstall
gets them back. They are not shared with the other devices in the family.

| Data | Purpose |
|---|---|
| Watch history and resume positions (`bobotv.progress`) | The Continue watching row |
| Favorites (`bobotv.saved`) | The Favorites row |
| Minutes watched today (`bobotv.usage`) | The daily screen-time budget |
| Onboarding flag, cached channel list and settings | Instant start before the server answers |

A parent can clear the watch history from the Parents screen at any time.

## What the server stores (Upstash Redis, via Vercel)

The backend stores families. A family is a group of up to 5 devices.

| Key | Content | Retention |
|---|---|---|
| `bobotv:family:<id>` | The family's approved and hidden channels, blocked videos, blocked words, screen-time and bedtime settings, and its device list (device id, a name such as "Samsung TV", join date). **Encrypted** with AES-256-GCM under a per-family key | Until the family is removed |
| `bobotv:device:<deviceId>` | That device's favorites, resume positions and minutes used today. **Encrypted** under the family key. The device's signing key, encrypted under the server master key | Until the device is removed from its family |
| `bobotv:subs:<channelId>`, `bobotv:subscribed` | Which family ids follow a channel (ids only), so a channel is fetched once for all of them | While at least one family follows it |
| `bobotv:videos:<channelId>` | Public YouTube metadata for a channel: video ids, titles, descriptions and tags (for the blocked-words match; never sent to devices), thumbnails, view counts, durations, YouTube's made-for-kids labels | Refreshed daily; 7 days after the last family stops following it |
| `bobotv:kid:<channelId>` | The kid-check result for a channel: passed or not, and the share of its latest videos marked as made for kids | 7 days |
| `bobotv:search2:<hash>` | Results of a channel-name search, keyed by a hash of the search text | 24 hours |
| `bobotv:pair:<code>` | A 6-digit join code and the family it joins | 10 minutes, or until used |
| `bobotv:rl:*` | Rate-limit counters for channel search, new families and wrong join codes. The client IP is stored as a truncated SHA-256 hash, never as the address | 11 minutes (per-IP search and join), 2 days (new families and global) |

**Device ids are not hardware ids.** On a Samsung TV the start page hashes the
TV's DUID with a fixed salt (SHA-256) and keeps the raw DUID on the TV; on
Android the app does the same with the Android ID. The server sees only a
further one-way derivation of that hash. In a browser the id is random.

Nothing in the server links a family to a person: there are no accounts, names
or emails. Every request is signed with a key only the device and the server
know. Whoever holds the server's master key (the operator) can decrypt the
records; the encryption protects the data if the database alone leaks.

## Analytics and logs

- **Vercel Web Analytics** records anonymous page views (page, country,
  device type). It sets no cookies and does not identify a visitor. The
  Parents screen describes this as "Anonymous visit counts only".
- **Vercel function logs** record each API request (path, status, timing and
  the requester's IP) for a short period, as every web host does. Bobo TV does
  not read or export these logs.
- The YouTube Data API is called only by the server, with the operator's key.
  Google sees the operator's requests, not the TV's.

## Operations data (adoption, errors and abuse protection)

The server keeps a small amount of data so the operator can see how many
families use Bobo TV, fix errors and stop abuse. It never leaves the
deployment's own database and is not shared with anyone.

- **Daily totals:** new families and joined devices per device kind (Samsung TV,
  Android TV, Android phone or tablet, browser), how many devices were active, and how many API answers
  each route gave per status code. These are counts only. They are kept for
  400 days.
- **Per-device activity:** for each device ID, the first and last time it was
  seen, its request and error counts, and a short hash of the IP it last used
  (never the IP itself). The record is deleted 30 days after the device's last
  activity.
- **App error counts:** when something fails in the app, the device sends the
  error type, the screen, the platform and the app version. For a video that
  does not play, the error type holds a short reason code, for example
  `player_yt_150` (YouTube refused the embed) or `player_timeout_buffering`.
  These counts never hold a video, title, search, message or anything about
  what a child watched. At most 20 per device per day.
- **Sent reports:** a report is sent only when someone presses **Send report**
  (on the "This video couldn't play" screen) or **Send feedback** (in Parents).
  A report holds:
  - the failure reason, the player stage and how long the start took;
  - the video ID, title and channel of the video that did not play (playback
    reports only);
  - the optional note typed in Parents (up to 500 characters);
  - the device ID, platform, app version, browser user agent, screen size,
    online state and connection type;
  - the last 20 app error types on this device, with their times.

  A report never holds watch history, favorites, resume positions or the
  channel list. Reports are kept for 30 days. A device can send 5 per day.
- **Abuse flags and blocking:** repeated failed signatures, wrong join codes or
  over-limit requests are counted per device or per IP hash. The operator can
  block a device ID. A blocked device sees "This device is blocked" and can ask
  for a review with an optional short note (up to 300 characters, kept 30
  days). The IP hash it last used cannot start or join a family for 7 days.

## Third parties during playback

Videos play inside the official YouTube embedded player. While a video plays,
the TV talks to YouTube directly and Google's privacy policy applies, exactly
as it would in any browser. Bobo TV cannot turn off YouTube's own data
collection; it can only restrict which videos are reachable.

## What Bobo TV does not do

- No ads from Bobo TV and no ad tracking.
- No profiling, no recommendation engine, no behavioural data sent anywhere.
  The operations data above are counts and error types, plus the reports
  that a person chose to send, kept on the deployment's own database.
- No sale or sharing of data with anyone.
- No readable server-side record of what a child watched: resume positions
  and favorites are stored only encrypted, per device, so a reinstall can
  restore them.

## Removing your data from a hosted instance

Open the Parents screen, remove every channel and clear the watch history.
In **Parents → Devices**, remove the other devices: this deletes their device
records. The family record then holds only empty lists and default limits. To
have the family record deleted outright, contact the operator of the instance. On the
author's instance, open an issue in this repository.

## Running your own instance

Self-hosting (see `README.md`) puts every item above under your own Vercel and
Upstash accounts and your own YouTube API key. No data reaches the author.
