// YouTube Data API crawl + search (CommonJS; server-side only). Pure mappers
// are exported for unit tests; network functions take injectable opts.
var PLAYLIST = "https://www.googleapis.com/youtube/v3/playlistItems";
var VIDEOS = "https://www.googleapis.com/youtube/v3/videos";
var SEARCH = "https://www.googleapis.com/youtube/v3/search";
var CHANNELS = "https://www.googleapis.com/youtube/v3/channels";
var kw = require("./_keywords.cjs");

// Kid check (user rule, 2026-12-23): a channel passes when YouTube marks the
// channel made for kids, or when at least KIDS_SHARE of its latest videos are
// marked made for kids. Age-restricted videos are always removed.
var KIDS_SHARE = 0.8;
function kidVerdict(channelMadeForKids, videoFlags) {
  var flags = videoFlags || [];
  var n = flags.length;
  var kids = flags.filter(function (f) { return f === true; }).length;
  var share = n ? kids / n : 0;
  return { ok: channelMadeForKids === true || (n > 0 && share >= KIDS_SHARE), madeForKids: channelMadeForKids === true, share: Math.round(share * 100) / 100, checked: n };
}
function ageRestricted(contentDetails) {
  var r = contentDetails && contentDetails.contentRating;
  return !!(r && r.ytRating === "ytAgeRestricted");
}

// A private video, or one whose owner turned off embedding, cannot play in
// the app. A private video in a playlist also makes the YouTube player refuse
// the whole playlist (error 150), so it must not stay in a channel's list.
function playable(status) {
  return !(status && (status.privacyStatus === "private" || status.embeddable === false));
}

function uploadsPlaylistId(channelId) {
  // A channel's uploads playlist is its id with the 2nd char C -> U (UC.. -> UU..).
  return channelId && channelId.length > 1 ? "UU" + channelId.slice(2) : channelId;
}

// Parse an ISO-8601 duration ("PT1H2M3S", "PT4M5S", "PT30S", "P1DT2H") into
// whole seconds. Returns 0 for missing/unparseable input.
function parseISODuration(iso) {
  if (typeof iso !== "string") return 0;
  var m = iso.match(/P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  var days = Number(m[1]) || 0;
  var hours = Number(m[2]) || 0;
  var mins = Number(m[3]) || 0;
  var secs = Number(m[4]) || 0;
  return ((days * 24 + hours) * 60 + mins) * 60 + secs;
}

// Pick the card thumbnail. "standard" (sddefault, 640x480) is sharp on a TV
// card; it is 4:3 with black bars, which the client crops. Not every video has
// it, so fall back to "medium" (mqdefault, 320x180, 16:9). Use YouTube's WebP
// copy of the same image: about half the bytes (27 KB against 53 KB), and the
// TV (Chromium 76) showed it at the same navigation speed.
function pickThumbnail(thumbs) {
  var t = thumbs || {};
  var sd = t.standard && t.standard.url;
  var m = sd && /^https:\/\/i\.ytimg\.com\/vi\/([\w-]+)\/sddefault\.jpg$/.exec(sd);
  if (m) return "https://i.ytimg.com/vi_webp/" + m[1] + "/sddefault.webp";
  return (t.medium && t.medium.url) || (t.high && t.high.url) || (t.default && t.default.url) || "";
}

// Languages a video may have (user rule, 2026-12-21): English, Hindi, Marathi.
var ALLOWED_LANGUAGES = ["en", "hi", "mr"];

// True when YouTube's language tag for the video is an allowed language.
// defaultAudioLanguage is the spoken language; defaultLanguage (title and
// description) is the fallback. A video with neither tag is kept, because
// nothing says it is in another language.
function languageAllowed(snippet) {
  var s = snippet || {};
  var code = s.defaultAudioLanguage || s.defaultLanguage || "";
  if (!code) return true;
  return ALLOWED_LANGUAGES.indexOf(String(code).toLowerCase().split("-")[0]) !== -1;
}

function mapVideos(items, statsMap, channelName, durMap, extra) {
  return (items || [])
    .filter(function (it) { return it.snippet && it.snippet.resourceId && it.snippet.resourceId.videoId; })
    .map(function (it) {
      var s = it.snippet;
      var thumb = pickThumbnail(s.thumbnails);
      var id = s.resourceId.videoId;
      var st = (statsMap && statsMap[id]) || {};
      var dur = (durMap && durMap[id]) || 0;
      var x = (extra && extra[id]) || {};
      var v = { id: id, title: s.title, thumbnail: thumb,
        viewCount: Number(st.viewCount) || 0, likeCount: Number(st.likeCount) || 0,
        publishedAt: s.publishedAt, durationSeconds: dur };
      // Server only: /api/feed reads these and never sends them to a device.
      if (x.madeForKids !== undefined) v.madeForKids = x.madeForKids;
      if (x.text !== undefined) v.text = x.text;
      return v;
    });
}

function mapSearch(json) {
  return ((json && json.items) || []).map(function (it) {
    var idObj = it.id || {}; var s = it.snippet || {};
    var thumbs = s.thumbnails || {};
    return { id: idObj.channelId || "", name: s.title || "",
      thumbnail: (thumbs.default && thumbs.default.url) || (thumbs.medium && thumbs.medium.url) || "" };
  }).filter(function (c) { return c.id; });
}

async function getJSON(fetchFn, url) {
  var r = await fetchFn(url);
  if (!r.ok) throw new Error("yt " + r.status);
  return r.json();
}

async function crawlChannel(channelId, opts) {
  opts = opts || {};
  var fetchFn = opts.fetchFn || fetch;
  var key = opts.apiKey || process.env.YOUTUBE_API_KEY;
  var plUrl = PLAYLIST + "?part=snippet&maxResults=50&playlistId=" + encodeURIComponent(uploadsPlaylistId(channelId)) + "&key=" + encodeURIComponent(key);
  var pl = await getJSON(fetchFn, plUrl);
  var items = pl.items || [];
  var channelName = items.length && items[0].snippet ? (items[0].snippet.channelTitle || "") : "";
  var ids = items.filter(function (it) { return it.snippet && it.snippet.resourceId && it.snippet.resourceId.videoId; })
    .map(function (it) { return it.snippet.resourceId.videoId; });
  var statsMap = {};
  var durMap = {};
  var allowedLang = {};
  var extra = {};
  var flags = [];
  for (var i = 0; i < ids.length; i += 50) {
    var batch = ids.slice(i, i + 50);
    var vUrl = VIDEOS + "?part=snippet,statistics,contentDetails,status&id=" + batch.join(",") + "&key=" + encodeURIComponent(key);
    // No try/catch: without this answer there is no language data. The crawl
    // then fails, the old cache stays, and no unchecked video gets in.
    var vj = await getJSON(fetchFn, vUrl);
    (vj.items || []).forEach(function (it) {
      statsMap[it.id] = it.statistics || {};
      durMap[it.id] = parseISODuration(it.contentDetails && it.contentDetails.duration);
      extra[it.id] = { madeForKids: !!(it.status && it.status.madeForKids), text: kw.matchText(it.snippet) };
      flags.push(extra[it.id].madeForKids);
      if (languageAllowed(it.snippet) && !ageRestricted(it.contentDetails) && playable(it.status)) allowedLang[it.id] = true;
    });
  }
  // The channel flag only feeds the "Not marked for kids" badge, so a failed
  // call does not fail the crawl: the video share decides alone.
  var cs = null;
  try {
    var cj = await getJSON(fetchFn, CHANNELS + "?part=status&id=" + encodeURIComponent(channelId) + "&key=" + encodeURIComponent(key));
    cs = cj.items && cj.items[0] && cj.items[0].status;
  } catch (e) { cs = null; }
  var kid = kidVerdict(!!(cs && cs.madeForKids), flags);
  // Allowlist: keep a video only when YouTube returned it and it passed the
  // language check. A video missing from the answer was not checked, so it goes.
  var allowedItems = items.filter(function (it) {
    return !!(it.snippet && it.snippet.resourceId && allowedLang[it.snippet.resourceId.videoId]);
  });
  // languageBlocked lets the client hide these ids in Favorites and Continue
  // watching, which keep their own copy of a video. It holds every id the
  // crawl removed: wrong language, age-restricted, private or not embeddable.
  var languageBlocked = ids.filter(function (id) { return !allowedLang[id]; });
  return { channelName: channelName, crawledAt: new Date().toISOString(),
    videos: mapVideos(allowedItems, statsMap, channelName, durMap, extra), languageBlocked: languageBlocked,
    kid: kid };
}

// Kid check for channels not yet crawled (search results, a new add).
// Cost: 1 unit for all channels, plus 2 units for each channel that is not
// marked made for kids (its latest 50 uploads and their status).
async function checkChannelsKid(channelIds, opts) {
  opts = opts || {};
  var fetchFn = opts.fetchFn || fetch;
  var key = opts.apiKey || process.env.YOUTUBE_API_KEY;
  var ids = (channelIds || []).slice(0, 50);
  var out = {};
  if (!ids.length) return out;
  var cj = await getJSON(fetchFn, CHANNELS + "?part=status&id=" + ids.map(encodeURIComponent).join(",") + "&key=" + encodeURIComponent(key));
  var mfk = {};
  (cj.items || []).forEach(function (it) { mfk[it.id] = !!(it.status && it.status.madeForKids); });
  for (var i = 0; i < ids.length; i++) {
    var id = ids[i];
    if (mfk[id]) { out[id] = kidVerdict(true, []); continue; }
    var pl = await getJSON(fetchFn, PLAYLIST + "?part=snippet&maxResults=50&playlistId=" + encodeURIComponent(uploadsPlaylistId(id)) + "&key=" + encodeURIComponent(key));
    var vids = (pl.items || []).map(function (it) { return it.snippet && it.snippet.resourceId && it.snippet.resourceId.videoId; }).filter(Boolean);
    var flags = [];
    if (vids.length) {
      var vj = await getJSON(fetchFn, VIDEOS + "?part=status&id=" + vids.join(",") + "&key=" + encodeURIComponent(key));
      (vj.items || []).forEach(function (it) { flags.push(!!(it.status && it.status.madeForKids)); });
    }
    out[id] = kidVerdict(false, flags);
  }
  return out;
}

async function searchChannelsYT(q, opts) {
  opts = opts || {};
  var fetchFn = opts.fetchFn || fetch;
  var key = opts.apiKey || process.env.YOUTUBE_API_KEY;
  var url = SEARCH + "?part=snippet&type=channel&safeSearch=strict&maxResults=8&q=" + encodeURIComponent(q) + "&key=" + encodeURIComponent(key);
  return mapSearch(await getJSON(fetchFn, url));
}

module.exports = {
  KIDS_SHARE, kidVerdict, ageRestricted, checkChannelsKid, uploadsPlaylistId, parseISODuration, pickThumbnail, languageAllowed, ALLOWED_LANGUAGES, mapVideos, mapSearch, crawlChannel, searchChannelsYT };
