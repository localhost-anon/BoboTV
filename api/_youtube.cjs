// YouTube Data API crawl + search (CommonJS; server-side only). Pure mappers
// are exported for unit tests; network functions take injectable opts.
var PLAYLIST = "https://www.googleapis.com/youtube/v3/playlistItems";
var VIDEOS = "https://www.googleapis.com/youtube/v3/videos";
var SEARCH = "https://www.googleapis.com/youtube/v3/search";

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

function mapVideos(items, statsMap, channelName, durMap) {
  return (items || [])
    .filter(function (it) { return it.snippet && it.snippet.resourceId && it.snippet.resourceId.videoId; })
    .map(function (it) {
      var s = it.snippet;
      var thumb = pickThumbnail(s.thumbnails);
      var id = s.resourceId.videoId;
      var st = (statsMap && statsMap[id]) || {};
      var dur = (durMap && durMap[id]) || 0;
      return { id: id, title: s.title, thumbnail: thumb,
        viewCount: Number(st.viewCount) || 0, likeCount: Number(st.likeCount) || 0,
        publishedAt: s.publishedAt, durationSeconds: dur };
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
  for (var i = 0; i < ids.length; i += 50) {
    var batch = ids.slice(i, i + 50);
    var vUrl = VIDEOS + "?part=snippet,statistics,contentDetails&id=" + batch.join(",") + "&key=" + encodeURIComponent(key);
    // No try/catch: without this answer there is no language data. The crawl
    // then fails, the old cache stays, and no unchecked video gets in.
    var vj = await getJSON(fetchFn, vUrl);
    (vj.items || []).forEach(function (it) {
      statsMap[it.id] = it.statistics || {};
      durMap[it.id] = parseISODuration(it.contentDetails && it.contentDetails.duration);
      if (languageAllowed(it.snippet)) allowedLang[it.id] = true;
    });
  }
  // Allowlist: keep a video only when YouTube returned it and it passed the
  // language check. A video missing from the answer was not checked, so it goes.
  var allowedItems = items.filter(function (it) {
    return !!(it.snippet && it.snippet.resourceId && allowedLang[it.snippet.resourceId.videoId]);
  });
  // languageBlocked lets the client hide these ids in Favorites and Continue
  // watching, which keep their own copy of a video.
  var languageBlocked = ids.filter(function (id) { return !allowedLang[id]; });
  return { channelName: channelName, crawledAt: new Date().toISOString(),
    videos: mapVideos(allowedItems, statsMap, channelName, durMap), languageBlocked: languageBlocked };
}

async function searchChannelsYT(q, opts) {
  opts = opts || {};
  var fetchFn = opts.fetchFn || fetch;
  var key = opts.apiKey || process.env.YOUTUBE_API_KEY;
  var url = SEARCH + "?part=snippet&type=channel&maxResults=8&q=" + encodeURIComponent(q) + "&key=" + encodeURIComponent(key);
  return mapSearch(await getJSON(fetchFn, url));
}

module.exports = { uploadsPlaylistId, parseISODuration, pickThumbnail, languageAllowed, ALLOWED_LANGUAGES, mapVideos, mapSearch, crawlChannel, searchChannelsYT };
