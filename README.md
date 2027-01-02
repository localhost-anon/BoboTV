<p align="center">
  <img src="icon.png" width="112" alt="Bobo TV app icon">
</p>

<h1 align="center">Bobo TV</h1>

<p align="center">
  <strong>Grown-ups pick the channels. Kids pick what’s on.</strong><br>
  A family video player for Samsung TVs, Android TVs, Android phones and tablets, iPhones, iPads and web browsers, built for the remote in a child’s hand.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <a href="https://github.com/localhost-anon/BoboTV/stargazers"><img src="https://img.shields.io/github/stars/localhost-anon/BoboTV?style=flat&logo=github" alt="GitHub stars"></a>
  <a href="https://github.com/localhost-anon/BoboTV/network/members"><img src="https://img.shields.io/github/forks/localhost-anon/BoboTV?style=flat&logo=github" alt="GitHub forks"></a>
  <a href="https://github.com/localhost-anon/BoboTV/releases/latest"><img src="https://img.shields.io/github/v/release/localhost-anon/BoboTV?logo=github" alt="Latest release"></a>
  <a href="https://github.com/localhost-anon/BoboTV/commits/main"><img src="https://img.shields.io/github/last-commit/localhost-anon/BoboTV?logo=github" alt="Last commit"></a>
  <br>
  <a href="https://github.com/localhost-anon/BoboTV/actions/workflows/ci.yml"><img src="https://github.com/localhost-anon/BoboTV/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/localhost-anon/BoboTV/actions/workflows/github-code-scanning/codeql"><img src="https://github.com/localhost-anon/BoboTV/actions/workflows/github-code-scanning/codeql/badge.svg" alt="CodeQL"></a>
  <a href="https://github.com/localhost-anon/BoboTV/releases/latest"><img src="https://img.shields.io/github/downloads/localhost-anon/BoboTV/total?logo=android&label=APK%20downloads" alt="APK downloads"></a>
  <a href="#samsung-tv"><img src="https://img.shields.io/badge/platform-Samsung%20TV%20%7C%20Android%20TV%20%7C%20Android%20%7C%20iOS%20%7C%20Web-4F46E5" alt="Platforms: Samsung TV, Android TV, Android, iOS, Web"></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg" alt="PRs welcome"></a>
</p>

<p align="center">
  <a href="#screen-tour">Screen tour</a> ·
  <a href="#safe-by-default">Kid safety</a> ·
  <a href="#family-guide">Family guide</a> ·
  <a href="#samsung-tv">Samsung TV</a> ·
  <a href="#android-tv">Android TV</a> ·
  <a href="#android">Android</a> ·
  <a href="#iphone-and-ipad">iPhone &amp; iPad</a> ·
  <a href="#self-hosting">Self-hosting</a> ·
  <a href="#development">Development</a> ·
  <a href="PRIVACY.md">Privacy</a>
</p>

<p align="center">
  <a href="docs/media/bobo-tv.mp4"><img src="docs/media/preview.gif" width="800" alt="Bobo TV tour covering privacy, channel approval, playback, Favorites, blocking, daily limits and bedtime"></a>
  <br>
  <a href="docs/media/bobo-tv.mp4"><strong>▶ Watch Bobo TV in action · 1 min 40 sec</strong></a> · MP4 · 720p · English voiceover and optional captions
</p>

**Quick install**

- **Android phone, tablet or TV:** download the APK from the [latest release](https://github.com/localhost-anon/BoboTV/releases/latest) and open it.
- **iPhone, iPad or browser:** open [bobotv.pscloud.dev](https://bobotv.pscloud.dev).
- **Samsung TV:** follow the [Samsung TV steps](#samsung-tv).
- **Your own server:** follow [Self-hosting](#self-hosting).

**In the video**

| Time | What you’ll see |
| --- | --- |
| 0:00 | How Bobo TV handles privacy and gives parents control |
| 0:16 | Open Parents, add The Fable Cottage and set daily minutes and bedtime |
| 0:30 | Play a story on a phone, tablet and TV |
| 0:56 | Save a favorite, block one video or hide a whole channel |
| 1:14 | See what happens when time runs out and how bedtime differs |
| 1:26 | One more story together |

The walkthrough uses the live app and a local copy of its feed and settings.
Channel and limit changes stay in the recording session. A simulated clock and usage counter trigger the two limit screens. The embedded player
shows three animated stories from The Fable Cottage on YouTube — *The Fox and the Crow*,
*The Frightened Lion* and *The Little Red Hen*. Loading pauses are trimmed.

Bobo TV turns a handful of favorite YouTube channels into a shared family video library.
A child can finish yesterday’s dinosaur story, save a song for later, or browse a
whole channel with the arrow keys. YouTube search stays behind the Parents screen,
and Bobo TV chooses the next video from the approved feed.

Bobo TV runs as a hosted web app with a
small Samsung TV launcher. The repository also includes an [Android WebView wrapper](android/)
for Android TVs, phones and tablets;
get the signed APK from [Releases](https://github.com/localhost-anon/BoboTV/releases/latest).

> **One deployment serves many families.** Each family is a group of up to
> 5 devices that share channels, limits and blocks. The instance at
> `bobotv.pscloud.dev` is run by the author. For your own server and API quota,
> [deploy your own copy](#self-hosting).

## Safe by default

Grown-ups approve every channel, and Bobo TV adds its own checks on top:

- 🧒 **Only channels made for kids.** Bobo TV adds a channel only when YouTube
  marks it made for kids, or marks at least 80% of its 50 latest videos made for kids.
- 🔍 **Strict search.** Channel search uses YouTube's strict SafeSearch and hides
  channels that fail the kid check.
- 🚫 **Block videos by word.** Add words like *ghost* or *witch*. Bobo TV hides
  every video with that word in its title, description or tags, on every device
  in the family. Starter words in English and Hindi are ready on day one.
- 🔞 **No age-restricted videos.** Bobo TV removes them before they reach the feed.
- ⚠️ **A flag on older channels.** A channel you followed before the kid check keeps playing.
  If it fails the check, Parents marks it "Not marked for kids", and you decide.

| Search hides grown-up channels | Older channels get a flag | Block videos by word |
| --- | --- | --- |
| [![Channel search results with the note "2 channels hidden: not made for kids"](docs/media/kid-search.png)](docs/media/kid-search.png) | [![Channel list where one channel shows "Not marked for kids"](docs/media/kid-badge.png)](docs/media/kid-badge.png) | [![Blocked tab showing the Block videos by word card with word chips such as ghost, witch and भूत](docs/media/block-words.png)](docs/media/block-words.png) |
| Results that fail the kid check never show. | You choose to keep or remove the channel. | One list for the whole family, with plurals included. |

[How the checks work, and their limits →](#kid-safety-checks)

## Screen tour

<table>
  <tr><th width="27%">Mobile</th><th width="73%">Tablet</th></tr>
  <tr>
    <td align="center"><a href="docs/media/mobile.png"><img src="docs/media/mobile.png" width="195" alt="Phone showing Popular videos in two columns above the navigation bar"></a></td>
    <td align="center"><a href="docs/media/tablet.png"><img src="docs/media/tablet.png" width="576" alt="Landscape tablet showing three videos per row, with titles, durations and channel names"></a></td>
  </tr>
  <tr><td>Tap a video in Popular to play it.</td><td>Compare titles and running times across three columns.</td></tr>
</table>

**Samsung TV** · Follow the yellow ring with the arrow keys. Press OK to play.

[![TV Home screen with the first video highlighted and time remaining at the top](docs/media/tv.png)](docs/media/tv.png)

<details>
<summary><strong>Behind the Parents button</strong> · See the math gate, channel library and screen-time settings</summary>

| Solve the puzzle | Approve channels | Set limits |
| --- | --- | --- |
| [![Parent Gate keypad](docs/media/gate.png)](docs/media/gate.png) | [![Channel Management showing the approved channels](docs/media/library.png)](docs/media/library.png) | [![Controls Overview showing daily minutes, bedtime and active channels](docs/media/parents.png)](docs/media/parents.png) |

</details>

### Favorites and blocking

Hold **OK** on a video or press and hold its thumbnail. Choose **Save to favorites**
to keep it on this device, or choose what to hide for the whole family.

| Favorites | Block Video | Block Channel |
| --- | --- | --- |
| [![Home showing the saved video and the Saved to favorites message](docs/media/favorites.jpg)](docs/media/favorites.jpg) | [![Confirmation asking whether to block one named video](docs/media/block-video.jpg)](docs/media/block-video.jpg) | [![Confirmation asking whether to block all videos from a channel](docs/media/block-channel.jpg)](docs/media/block-channel.jpg) |
| Find the video again on Home. | Hide one episode and keep the rest of the channel. | Hide every video from that channel. |

### Time’s Up and Bedtime

| Time’s Up | Bedtime |
| --- | --- |
| [![All done for now screen with a smiling sun and an Add 15 minutes button](docs/media/times-up.jpg)](docs/media/times-up.jpg) | [![Time for bed screen with a sleeping owl on a crescent moon](docs/media/bedtime.jpg)](docs/media/bedtime.jpg) |
| When daily minutes run out, a grown-up can solve the math puzzle to add 15 minutes. | Playback stops for the night, even if extra minutes remain. |

*Screenshots captured in the Bobo TV web app at phone, tablet and TV sizes.
The titles and thumbnails come from the approved YouTube channels and change as the feed refreshes.
Select any screenshot to open it full size.*

## Family guide

### From an empty screen to the first show

1. Open **Parents** and solve the math question.
2. Choose a suggested channel, search by name, or paste a YouTube channel URL or `UC…` ID.
3. Approve the channel. Bobo TV fetches its recent uploads in the background.
4. Return **Home** and pick a video. As you watch, **Continue watching** and **Favorites** give you shortcuts back.

**Approval applies to the whole channel.** New uploads can appear automatically.
If a particular episode is unsuitable, block that video. To remove the entire
channel from view, block the channel. Parents can review and undo blocks.

### The remote at a glance

| Button | What happens |
| --- | --- |
| ← → | Move along a row |
| ↑ ↓ | Move between rows, keeping your place across the screen |
| OK | Open the selection or play a video |
| Hold OK on a video | Open actions to save a favorite, block the video or block its channel |
| Back | Close the player or the current overlay |
| Back twice on Home | Exit the TV app |

**Home** includes Popular and a row for each channel. **Channels** opens a grid
for a single channel. **Refresh** reshuffles the videos already on the device.
The server checks for new uploads separately.

### When it’s time to stop

| Setting | What the family sees |
| --- | --- |
| Daily minutes | Playback stops when the device uses its allowance. A grown-up can grant 15 more minutes through the math gate. |
| Bedtime | Playback stops at the cutoff, even during extra time. There’s no bedtime extension. |
| Up next | After three automatic advances without a manual pick, playback pauses to ask whether anyone is still watching. |

The feed checks YouTube’s language tags for **English, Hindi and Marathi**.
It uses the audio language first, then the title language. Untagged videos can
still appear. The filter cannot verify what someone actually says in a video.

### Kid safety checks

**Only channels made for kids can be added.** A channel passes when YouTube
marks the channel as made for kids, or when at least 80% of its 50 latest
videos are marked as made for kids. Channel search uses YouTube's strict
SafeSearch, and it hides results that fail the check ("2 channels hidden: not
made for kids"). The server checks again when a family saves a new channel.
A channel the family followed before this check keeps playing. If it fails,
**Parents → Channels** shows "Not marked for kids", and you decide whether to
remove it. Age-restricted videos never appear.

**Block videos by word hides videos from the channels you follow.** Open
**Parents → Blocked → Block videos by word**. The list starts with words such as
ghost, witch, zombie, monster, horror and scary, plus bhoot, chudail, भूत and
चुड़ैल. Add or remove words; the list is shared by every device in the family.
A word matches whole words and simple plurals in the **title, description and
tags** ("ghost" hides "Ghosts", not "ghostwriter"). Bobo TV does not read
spoken words or captions: the YouTube Data API does not give captions of other
people's videos. A video that only says a word out loud can still appear;
block it with a long press on OK.

These checks are YouTube's labels and simple word matches. They make the feed
safer; they do not replace a grown-up's look at a new channel.

## Families and devices

**A family is up to 5 devices that share one set of rules.** On first start a
device asks you to **Join a family** with a 6-digit code or to **Start a new
family**. To add a device, open **Parents → Devices → Get a code** on a device
already in the family. A code works once, for 10 minutes. Remove a device in the
same place; it must join again with a new code.

**Each device keeps its own clock.** If you set a 30-minute allowance, watching
20 minutes on the living-room TV leaves 10 on that TV. A tablet that hasn’t been
used today still has its full 30 minutes.

| Where | What lives there |
| --- | --- |
| Each device | A local copy of everything below, for fast start and offline use |
| Family record (server, encrypted) | Approved and hidden channels, blocked videos, daily allowance, bedtime and the device list |
| Device record (server, encrypted) | That device’s favorites, resume positions and minutes used today |
| Shared cache (server) | Public video metadata per channel, shared by every family that follows it, and channel search results for 24 hours |

**A reinstall gets everything back.** The TV start page and the Android app
derive a fixed seed from the device (a one-way hash of the Samsung DUID or the
Android ID), so a reinstalled device has the same device ID and stays in its
family. A browser makes a random seed once and keeps it in local storage;
clearing site data makes it a new device.

**How requests are protected.** From the seed, each device derives a device ID
and a secret device key. The key goes to the server once, when the device
joins. After that, every request carries an HMAC-SHA256 signature over the
method, path, time and body, and the server refuses unsigned, altered or
replayed (older than 5 minutes) requests. Family and device records are
encrypted with AES-256-GCM; each family has its own key, which is itself
encrypted with the server’s `BOBOTV_MASTER_KEY`.

Bobo TV has no user accounts. Playback uses the official YouTube embed, so
Google receives playback requests. See the [privacy note](PRIVACY.md) for
analytics, logs, retention and deletion.

> **The math question is not a lock.** It stops a child from changing settings
> by accident. Anyone who holds a device in the family can change the family’s
> settings, so add only devices you trust.

## Self-hosting

Start with a browser. Once the feed works there, the Samsung TV launcher can
open the same site.

**You’ll need** Node.js 22+, Bash, the Vercel CLI, a Vercel project, an Upstash
Redis database and a Google Cloud key restricted to YouTube Data API v3.
The app uses vanilla HTML, CSS and ES modules with no frontend build step or
runtime packages to install.

### 1. Link the deployment directory

Run these commands from the project root. Choose your own Vercel project when prompted.

```bash
mkdir -p dist-web
(cd dist-web && vercel link)
```

The deploy script rebuilds `dist-web/` on each run and preserves its `.vercel/`
project link. Keep your source files outside that directory.

### 2. Configure the server

Attach Upstash Redis through the project’s Storage settings. Check these
**production environment variables** in Vercel.

| Variable | Value |
| --- | --- |
| `YOUTUBE_API_KEY` | Your restricted YouTube Data API v3 key |
| `CRON_SECRET` | A random secret for the scheduled full refresh |
| `BOBOTV_MASTER_KEY` | 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts every family’s key. **Keep a copy in a password manager**: without it the stored family data cannot be read. |
| `BOBOTV_ADMIN_TOKEN` | A random value for `./bobo family` admin commands. Also set it locally in step 3. |
| `KV_REST_API_URL` | Redis REST endpoint supplied by the integration |
| `KV_REST_API_TOKEN` | Redis REST token supplied by the integration |
| `KV_ENV_PREFIX` | Optional. For variables named like `myapp_KV_REST_API_URL`, use `myapp_`. |

Run `openssl rand -hex 32` for the cron secret and the admin token. None of
these values goes into the browser: each device signs its own requests.

### 3. Point the app at your site

Set `APP_URL` in the TV start page [tv/index.html](tv/index.html) to your
production HTTPS address.

```js
var APP_URL = "https://YOUR-DOMAIN/index.html";
```

If you build the Android wrapper, update `HOME` in
[MainActivity.java](android/src/main/java/dev/pscloud/bobotv/MainActivity.java) too.

Create a git-ignored `.env` in the project root. The command-line tool reads it
as Bash, so use shell-compatible values.

```bash
BOBOTV_ADMIN_TOKEN='replace-with-the-same-value-as-in-vercel'
BOBOTV_APP_URL='https://YOUR-DOMAIN'
```

Use the site origin without a trailing slash or `/index.html` for
`BOBOTV_APP_URL`. This explicitly selects the site for the command-line tools.

### 4. Deploy and check the first channel

```bash
./bobo deploy
./bobo health
```

Deploy runs verification, stages the web files, generates `dist-web/config/runtime.js`
and publishes to Vercel production. Open your site, choose **Start a new family**,
then approve a channel in **Parents** and wait for its first fetch.

The [daily job](vercel.json) is scheduled for **06:00 UTC**. To refresh all
channels manually, set `CRON_SECRET` in your local environment to match Vercel
and run `./bobo crawl`. For one channel, run `./bobo crawl CHANNEL_ID`.

## Samsung TV

The TV installs a small `.wgt` with the launcher configuration, the icon and a
start page ([tv/index.html](tv/index.html)). The start page reads the TV’s fixed
DUID, hashes it into the device seed, then opens the app over HTTPS so the
YouTube player has a web origin. Sign it with a Samsung certificate profile:
the DUID needs the `productinfo` privilege.
**For ordinary app updates, deploy and relaunch.** Rebuild the launcher when
its URL, icon, signing certificate or other package settings change.

1. Install Tizen Studio with the TV Extension and Samsung Certificate Extension.
   The packaging tools use the bundled Java 8 runtime. For custom installation
   paths, set `TIZEN_HOME` and `TIZEN_JAVA_HOME`.
2. On the TV, open **Apps** and enter `12345`. Enable **Developer Mode**, enter
   your computer’s LAN IP as the host and reboot the TV. The SmartThings keypad
   works if your remote has no number keys.
3. Add `TV_IP='YOUR_TV_LAN_IP'` to `.env`. Run `./bobo tv connect`, then
   `./bobo tv status` to find the device name. The default port is `26101`.
4. In Certificate Manager, create a Samsung TV profile with the connected TV’s
   device ID. Add `TV_NAME='YOUR_DEVICE_NAME'` and `SIGN_PROFILE='YOUR_PROFILE'`
   to `.env`.
5. Run `./bobo tv reinstall` to connect, build, sign, install and launch.

> **A reinstall clears the app’s local data, then the server brings it back.**
> The TV keeps its device ID, so it rejoins its family on its own with its
> channels, favorites, progress and today’s minutes. To start an existing
> installation, use `./bobo tv launch`.

<details>
<summary>Manual packaging and installation</summary>

With the Tizen CLI and SDB on your PATH and the variables loaded in your shell,
run the following for a fresh installation.

```bash
./build-wgt.sh
sdb connect "$TV_IP:26101"
tizen package -t wgt -s "$SIGN_PROFILE" -- BoboTV.wgt
tizen install -n BoboTV.wgt -t "$TV_NAME"
tizen run -p BoboTV0001.BoboTV -t "$TV_NAME"
```

Keep the package ID at exactly ten characters (`BoboTV0001`) and the profile
set to `tv`. A mismatch can cause a Tizen parsing error.

</details>

## Android TV

The same APK installs on Android TV and Google TV (Android 8.0 or newer), for
example a Chromecast with Google TV, a Sony or TCL TV, or an NVIDIA Shield. On a
TV it shows a banner in the app row, uses the TV layout and works with the
remote: arrow keys move the yellow ring, OK plays, hold OK for the quick menu,
and Back goes back one level (press it twice at Home to exit).

Bobo TV is not in the Play Store, so install the APK by hand:

1. On the TV, install a file manager or the **Downloader** app from the Play
   Store.
2. In **Settings → Apps → Security & restrictions → Unknown sources** (the name
   differs by TV), allow that app to install apps.
3. Download `BoboTV-<version>.apk` from the
   [latest release](https://github.com/localhost-anon/BoboTV/releases/latest)
   and open it. Or, from a computer with Developer options and network
   debugging on, run `adb connect <tv-ip>` and `adb install BoboTV-<version>.apk`.
4. Open Bobo TV from the app row. Choose **Join a family** and type the code
   with the remote, or **Start a new family**.

An Android TV joins its family as its own device kind, **Android TV**, with its
own clock, favorites and progress, like any other device.

## Android

The Android app is for phones and tablets with Android 8.0 or newer (for TVs,
see [Android TV](#android-tv)). It opens
the same app as the TV, with touch controls.

1. On the phone or tablet, open the
   [latest release](https://github.com/localhost-anon/BoboTV/releases/latest)
   and download `BoboTV-<version>.apk`.
2. Open the file. When Android asks, allow installs from your browser or file
   manager.
3. Open Bobo TV. Choose **Start a new family**, or **Join a family** with a
   code from Parents → Devices on a device that is already in the family.

**Updates:** install the new APK over the old one. The app keeps its device ID,
so it stays in its family with its favorites and progress. Every release is
signed with the same key; the release notes list the certificate fingerprint,
so you can check a download with `apksigner verify --print-certs`.

Full-screen video hides the system bars and follows the phone's rotation. To
build the APK yourself, see [android/README.md](android/README.md).

## iPhone and iPad

There is no App Store app. Bobo TV runs in Safari, with the same features as on
the TV.

1. Open [bobotv.pscloud.dev](https://bobotv.pscloud.dev) (or your own
   deployment) in Safari.
2. Optional: tap **Share** → **Add to Home Screen** for a shortcut.
3. Start a new family, or join one with a code from Parents → Devices.

> **Open it at least once a week.** Safari can clear the data of a website you
> have not opened for 7 days. Then the device shows the setup screen again and
> must join its family with a new code. Channels and limits stay safe on the
> server.

## How the feed works

```mermaid
flowchart LR
    TV["Device (signed requests)"] -->|Family, devices, favorites| Family["/api/family"]
    TV -->|Browse| Feed["/api/feed"]
    TV -->|Parents only in the UI| Search["/api/search"]
    Family <-->|Encrypted records| Redis[("Upstash Redis")]
    Search -->|24 h cache| Redis
    Feed --> Redis
    Search --> Data["YouTube Data API"]
    Job["Channel added or daily job"] --> Crawl["/api/crawl"]
    Crawl --> Data
    Crawl -->|Cache metadata| Redis
    TV -->|Play| Embed["YouTube embedded player"]
```

Browsing uses cached metadata. Only the server calls the YouTube Data API.
The video cache is per channel and shared: when a second family adds a channel
that was fetched in the last 24 hours, the server reuses it with no API call,
and a lock stops two families fetching the same channel at once. A channel that
no family follows keeps its cache for 7 days, then it expires.
The [search limiter](api/_ratelimit.cjs) allows 20 searches per IP per
10 minutes and 60 across the deployment per UTC day, reserving capacity for
channel refreshes. Playback streams through YouTube’s player.
[Family enrollment](api/_family.cjs) has limits too. A family holds at most
5 devices, wherever they are. One IP can start 3 new families per UTC day, and
the deployment allows 200. One IP can enter 10 wrong join codes per 10 minutes,
and the deployment allows 20 per minute. If the counter store is down, the
per-IP checks let the request through and the deployment-wide caps still apply.
A family can show up to 50 channels and block up to 500 channels and
500 videos. Only visible channels are crawled, and a removed channel stops
being crawled.

## Troubleshooting

| Symptom | First check |
| --- | --- |
| A channel is approved but has no row | A hidden channel, an unfinished fetch or an empty filtered result can leave a row out. Run `./bobo crawl CHANNEL_ID` to fetch it now. |
| A device shows the setup screen again | It was removed from its family, or (in a browser) its site data was cleared. Join again with a code. |
| Every request fails with 401 | Check the device clock. The app corrects an offset once per request; a wrong time zone is fine. |
| The site opens but health checks show zeros | Set `BOBOTV_APP_URL` explicitly in `.env`. Check the origin with `curl -I https://YOUR-DOMAIN/index.html`. |
| Search asks you to wait | Allow the per-IP window to expire. The shared daily cap resets at midnight UTC. |
| YouTube shows error 153 | Check that the launcher opens the hosted HTTPS page. A local `file://` page lacks the expected web origin. |
| The TV is blank but desktop works | Run `./bobo verify` and review the [Chromium 76 rules](AGENTS.md). |

<details>
<summary>Maintenance commands</summary>

| Command | Effect |
| --- | --- |
| `./bobo doctor` | Check local tools and connectivity |
| `./bobo family migrate` | Move a pre-family single household into a family once and print a 1-hour join code |
| `./bobo family summary` | Show the migrated family’s counts, limits and devices |
| `./bobo crawl [CHANNEL_ID]` | Refresh followed channels now (needs `CRON_SECRET`) |
| `./bobo help` | List all commands |

`family` commands need `BOBOTV_ADMIN_TOKEN` in `.env`.

</details>

## Development

```bash
npm run serve      # Python 3 static server on http://localhost:8080
npm test           # Node unit tests
./bobo verify      # Syntax checks, Chromium 76 scan and unit tests
npm run test:tv    # Browser regression suite with a simulated remote and clock
./bobo secrets     # Scan for accidentally included credentials
```

The static server has no API. Use the browser suite with `agent-browser` on
your PATH for a populated fixture feed, or mock `/api/feed` locally. To rebuild
the channel suggestions, provide `YOUTUBE_API_KEY` locally and run `./bobo suggest`.

| Start here | What you’ll find |
| --- | --- |
| [index.html](index.html) → [boot.js](js/boot.js) → [app.js](js/app.js) | Runtime configuration, storage migration and app startup |
| [js/](js/) | Remote navigation, focus, playback, parental controls and local data |
| [css/](css/) · [fonts/](fonts/) | TV layouts, motion and self-hosted Poppins |
| [api/](api/) · [config/](config/) | Vercel functions, Redis helpers and channel suggestions |
| [test/](test/) · [scripts/](scripts/) | Unit tests, TV regressions and maintenance scripts |
| [bobo](bobo) · [deploy-web.sh](deploy-web.sh) · [build-wgt.sh](build-wgt.sh) | Operations, production deployment and Tizen packaging |

### Operations: adoption, errors and blocking

The server counts adoption and errors in its own Redis database: no
third-party analytics. Set `BOBOTV_ADMIN_TOKEN` (the same value as the Vercel
environment variable) in `.env`, then:

```bash
./bobo stats 30      # families, devices, active devices and new families per day
./bobo errors        # failed API answers per route and status, app error types
./bobo flagged       # devices and IP hashes over an abuse threshold (hints only)
./bobo devices       # every device seen in the last 30 days
./bobo device tv-1a2b         # one device, by ID or a unique prefix
./bobo block tv-1a2b "reason" # refuse every call; its last IP cannot create or join for 7 days
./bobo reviews       # review requests that blocked devices sent from the app
./bobo reports       # sent reports: failure reason, video, versions, recent errors, note
./bobo unblock tv-1a2b
```

When YouTube refuses a video (player errors 100, 101 and 150), the app does
not stop. One private video in a channel's playlist makes YouTube refuse the
whole playlist, so the app first opens the same video again without a playlist.
A video that is refused alone is hidden on that device for 24 hours and the
next video plays. After 3 refused videos in a row the app shows the error
panel. The crawl also drops private videos and videos that do not allow
embedding.

For other failures the app shows **Retry**, **Send report** and
**Back**. One press of **Send report** sends the failure reason (for example
`yt_150` or `timeout_buffering`), the video, the device details and the last 20
app errors. Parents also has **Send feedback** with an optional note. Read them
with `./bobo reports`; `./bobo stats` shows the count.

Every API call except create and join is signed with the device's own key and
names its device ID in `x-bobo-device`, so a block cannot be dodged by sending
another device's ID. Create and join carry the device ID in the body. A block
reaches every server within 60 seconds. See [PRIVACY.md](PRIVACY.md) for what
is kept and for how long.

### Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately, as
[SECURITY.md](SECURITY.md) describes. Every pull request runs the web tests,
the Android build, a secret scan and CodeQL.

### Roadmap

- Skip to the next approved video from the remote.
- Remove orphaned video caches when a channel is removed.
- Let individual devices have their own channel lists inside a family.

## License

Bobo TV is released under the [MIT License](LICENSE). The bundled Poppins
fonts use the [SIL Open Font License 1.1](fonts/OFL.txt).
