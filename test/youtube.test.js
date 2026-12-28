import { test } from "node:test";
import assert from "node:assert/strict";
import yt from "../api/_youtube.cjs"; // CommonJS default import

test("mapVideos merges playlist snippets with the stats map", () => {
  const items = [{ snippet: { title: "Counting", publishedAt: "2026-05-01T00:00:00Z",
    resourceId: { videoId: "v1" }, thumbnails: { medium: { url: "http://t/1.jpg" } } } }];
  const stats = { v1: { viewCount: 1000, likeCount: 50 } };
  const durs = { v1: 754 };
  assert.deepEqual(yt.mapVideos(items, stats, "Alphablocks", durs), [{
    id: "v1", title: "Counting", thumbnail: "http://t/1.jpg",
    viewCount: 1000, likeCount: 50, publishedAt: "2026-05-01T00:00:00Z",
    durationSeconds: 754
  }]);
});

test("mapVideos defaults durationSeconds to 0 when no duration map", () => {
  const items = [{ snippet: { title: "T", publishedAt: "", resourceId: { videoId: "v1" }, thumbnails: {} } }];
  assert.equal(yt.mapVideos(items, {}, "C")[0].durationSeconds, 0);
});

test("parseISODuration parses ISO-8601 durations to seconds", () => {
  assert.equal(yt.parseISODuration("PT1M15S"), 75);
  assert.equal(yt.parseISODuration("PT30S"), 30);
  assert.equal(yt.parseISODuration("PT1H2M3S"), 3723);
  assert.equal(yt.parseISODuration("P1DT2H"), 93600);
  assert.equal(yt.parseISODuration(""), 0);
  assert.equal(yt.parseISODuration(undefined), 0);
});

test("mapVideos drops items without a videoId and tolerates missing stats", () => {
  const items = [
    { snippet: { resourceId: {}, title: "x" } },
    { snippet: { resourceId: { videoId: "v2" }, title: "y", thumbnails: {} } }
  ];
  const out = yt.mapVideos(items, {}, "C");
  assert.equal(out.length, 1);
  assert.equal(out[0].id, "v2");
  assert.equal(out[0].viewCount, 0);
  assert.equal(out[0].likeCount, 0);
});

test("mapSearch maps channel results and drops id-less rows", () => {
  const json = { items: [
    { id: { channelId: "UC1" }, snippet: { title: "A", thumbnails: { default: { url: "u" } } } },
    { id: {}, snippet: { title: "B" } }
  ] };
  assert.deepEqual(yt.mapSearch(json), [{ id: "UC1", name: "A", thumbnail: "u" }]);
});

test("crawlChannel calls the uploads playlist (UC->UU) then videos.list, returns metadata", async () => {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    if (url.indexOf("/videos") !== -1) {
      return { ok: true, json: async () => ({ items: [{ id: "v1", statistics: { viewCount: "10", likeCount: "2" }, contentDetails: { duration: "PT1M15S" } }] }) };
    }
    return { ok: true, json: async () => ({ items: [
      { snippet: { title: "T", publishedAt: "2026-01-01T00:00:00Z", resourceId: { videoId: "v1" },
        thumbnails: { medium: { url: "th" } }, channelTitle: "Chan" } }
    ] }) };
  };
  const out = await yt.crawlChannel("UCabc", { fetchFn, apiKey: "k" });
  assert.ok(urls[0].indexOf("UUabc") !== -1, "uploads playlist UC->UU");
  assert.ok(urls.some(function (u) { return u.indexOf("contentDetails") !== -1; }), "videos.list requests contentDetails");
  assert.equal(out.channelName, "Chan");
  assert.deepEqual(out.videos, [{ id: "v1", title: "T", thumbnail: "th", viewCount: 10, likeCount: 2, publishedAt: "2026-01-01T00:00:00Z", durationSeconds: 75, madeForKids: false, text: "" }]);
});

test("searchChannelsYT builds the search URL and maps results", async () => {
  let url = "";
  const fetchFn = async (u) => { url = u; return { ok: true, json: async () => ({ items: [
    { id: { channelId: "UCx" }, snippet: { title: "Z", thumbnails: { default: { url: "u" } } } }
  ] }) }; };
  const out = await yt.searchChannelsYT("bluey", { fetchFn, apiKey: "k" });
  assert.ok(url.indexOf("type=channel") !== -1);
  assert.ok(url.indexOf("q=bluey") !== -1);
  assert.ok(url.indexOf("safeSearch=strict") !== -1, "search runs in strict safe mode");
  assert.deepEqual(out, [{ id: "UCx", name: "Z", thumbnail: "u" }]);
});

test("pickThumbnail prefers the 640x480 standard image", () => {
  const thumbs = {
    medium: { url: "https://i.ytimg.com/vi/v1/mqdefault.jpg" },
    high: { url: "https://i.ytimg.com/vi/v1/hqdefault.jpg" },
    standard: { url: "https://i.ytimg.com/vi/v1/sddefault.jpg" },
    maxres: { url: "https://i.ytimg.com/vi/v1/maxresdefault.jpg" }
  };
  assert.equal(yt.pickThumbnail(thumbs), "https://i.ytimg.com/vi_webp/v1/sddefault.webp");
});

test("pickThumbnail falls back to the 16:9 medium image", () => {
  const thumbs = {
    medium: { url: "https://i.ytimg.com/vi/v1/mqdefault.jpg" },
    high: { url: "https://i.ytimg.com/vi/v1/hqdefault.jpg" }
  };
  assert.equal(yt.pickThumbnail(thumbs), "https://i.ytimg.com/vi/v1/mqdefault.jpg");
  assert.equal(yt.pickThumbnail({}), "");
  assert.equal(yt.pickThumbnail(undefined), "");
});

test("mapVideos stores the standard thumbnail when YouTube lists it", () => {
  const items = [{ snippet: { title: "T", publishedAt: "", resourceId: { videoId: "v1" }, thumbnails: {
    medium: { url: "https://i.ytimg.com/vi/v1/mqdefault.jpg" },
    standard: { url: "https://i.ytimg.com/vi/v1/sddefault.jpg" } } } }];
  assert.equal(yt.mapVideos(items, {}, "C")[0].thumbnail, "https://i.ytimg.com/vi_webp/v1/sddefault.webp");
});

test("languageAllowed keeps English, Hindi and Marathi, with or without a region", () => {
  ["en", "en-GB", "en-US", "EN", "hi", "hi-IN", "mr"].forEach(function (code) {
    assert.equal(yt.languageAllowed({ defaultAudioLanguage: code }), true, code);
  });
  ["ru", "it", "de", "es-419", "fr", "ta"].forEach(function (code) {
    assert.equal(yt.languageAllowed({ defaultAudioLanguage: code }), false, code);
  });
});

test("languageAllowed trusts the audio tag, then the title tag, and keeps an untagged video", () => {
  assert.equal(yt.languageAllowed({ defaultAudioLanguage: "it", defaultLanguage: "en" }), false);
  assert.equal(yt.languageAllowed({ defaultAudioLanguage: "en", defaultLanguage: "es" }), true);
  assert.equal(yt.languageAllowed({ defaultLanguage: "es" }), false);
  assert.equal(yt.languageAllowed({ defaultLanguage: "mr" }), true);
  assert.equal(yt.languageAllowed({}), true);
  assert.equal(yt.languageAllowed(undefined), true);
});

function crawlFetch(videoItems, videosOk) {
  return async (url) => {
    if (url.indexOf("/videos") !== -1) {
      return { ok: videosOk !== false, status: 500, json: async () => ({ items: videoItems }) };
    }
    return { ok: true, json: async () => ({ items: ["v1", "v2", "v3"].map(function (id) {
      return { snippet: { title: id, publishedAt: "2026-01-01T00:00:00Z", resourceId: { videoId: id },
        thumbnails: { medium: { url: "th" } }, channelTitle: "Chan" } };
    }) }) };
  };
}

test("crawlChannel drops videos in other languages and lists their ids", async () => {
  const out = await yt.crawlChannel("UCabc", { apiKey: "k", fetchFn: crawlFetch([
    { id: "v1", snippet: { defaultAudioLanguage: "en" } },
    { id: "v2", snippet: { defaultAudioLanguage: "ru", defaultLanguage: "en" } },
    { id: "v3", snippet: {} }
  ]) });
  assert.deepEqual(out.videos.map(function (v) { return v.id; }), ["v1", "v3"]);
  assert.deepEqual(out.languageBlocked, ["v2"]);
});

test("crawlChannel fails when the language data is not available", async () => {
  await assert.rejects(yt.crawlChannel("UCabc", { apiKey: "k", fetchFn: crawlFetch([], false) }));
});

test("crawlChannel drops a video that videos.list did not return (not checked)", async () => {
  const out = await yt.crawlChannel("UCabc", { apiKey: "k", fetchFn: crawlFetch([
    { id: "v1", snippet: { defaultAudioLanguage: "en" } },
    { id: "v3", snippet: { defaultAudioLanguage: "fr" } }
  ]) });
  assert.deepEqual(out.videos.map(function (v) { return v.id; }), ["v1"]);
  assert.deepEqual(out.languageBlocked, ["v2", "v3"]);
});

test("kidVerdict passes a made-for-kids channel or one with 80% kids videos", () => {
  assert.equal(yt.kidVerdict(true, []).ok, true);
  const eight = [true, true, true, true, true, true, true, true, false, false];
  assert.equal(yt.kidVerdict(false, eight).ok, true, "8 of 10 passes");
  const seven = [true, true, true, true, true, true, true, false, false, false];
  const v = yt.kidVerdict(false, seven);
  assert.equal(v.ok, false, "7 of 10 fails");
  assert.equal(v.share, 0.7);
  assert.equal(yt.kidVerdict(false, []).ok, false, "a channel with no videos fails");
});

test("crawlChannel drops age-restricted videos and keeps kid flags and match text", async () => {
  const fetchFn = async (url) => {
    if (url.indexOf("/videos") !== -1) {
      return { ok: true, json: async () => ({ items: [
        { id: "a", snippet: { title: "Ghost Song", description: "Spooky fun", tags: ["Halloween"] }, status: { madeForKids: true }, contentDetails: { duration: "PT1M" } },
        { id: "b", snippet: { title: "Grown-up clip" }, status: { madeForKids: false }, contentDetails: { duration: "PT1M", contentRating: { ytRating: "ytAgeRestricted" } } }
      ] }) };
    }
    if (url.indexOf("/channels") !== -1) return { ok: true, json: async () => ({ items: [{ id: "UCabc", status: { madeForKids: true } }] }) };
    return { ok: true, json: async () => ({ items: [
      { snippet: { title: "Ghost Song", resourceId: { videoId: "a" }, channelTitle: "C" } },
      { snippet: { title: "Grown-up clip", resourceId: { videoId: "b" }, channelTitle: "C" } }
    ] }) };
  };
  const out = await yt.crawlChannel("UCabc", { fetchFn, apiKey: "k" });
  assert.deepEqual(out.videos.map((v) => v.id), ["a"], "the age-restricted video is removed");
  assert.deepEqual(out.languageBlocked, ["b"]);
  assert.equal(out.videos[0].madeForKids, true);
  assert.equal(out.videos[0].text, "ghost song spooky fun halloween");
  assert.equal(out.kid.ok, true);
});

test("checkChannelsKid checks the channel flag first, then the video share", async () => {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.indexOf("/channels") !== -1) return { ok: true, json: async () => ({ items: [{ id: "UCkids", status: { madeForKids: true } }, { id: "UCmix", status: { madeForKids: false } }] }) };
    if (url.indexOf("/playlistItems") !== -1) return { ok: true, json: async () => ({ items: [1, 2, 3, 4, 5].map((n) => ({ snippet: { resourceId: { videoId: "v" + n } } })) }) };
    return { ok: true, json: async () => ({ items: [true, true, false, false, true].map((m, n) => ({ id: "v" + n, status: { madeForKids: m } })) }) };
  };
  const out = await yt.checkChannelsKid(["UCkids", "UCmix"], { fetchFn, apiKey: "k" });
  assert.equal(out.UCkids.ok, true);
  assert.equal(out.UCmix.ok, false);
  assert.equal(out.UCmix.share, 0.6);
  assert.equal(calls.filter((u) => u.indexOf("/playlistItems") !== -1).length, 1, "the made-for-kids channel needs no video check");
});

test("kidVerdicts checks in batches of 50 and never caches an id the check did not answer", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const kid = require("../api/_kid.cjs");
  const { memStore } = require("./helpers/memstore.cjs");
  const store = memStore();
  const ids = Array.from({ length: 60 }, (_, i) => "UC" + String(i).padStart(22, "0"));
  const batches = [];
  const out = await kid.kidVerdicts(store, ids, async (part) => {
    batches.push(part.length);
    return Object.fromEntries(part.filter((id) => id !== ids[5]).map((id) => [id, { ok: true }]));
  }, Date.now());
  assert.deepEqual(batches, [50, 10]);
  assert.equal(out[ids[59]].ok, true);
  assert.equal(out[ids[5]].ok, false);
  assert.equal(store.map.has("bobotv:kid:" + ids[5]), false, "no sticky fail");
  assert.equal(store.map.has("bobotv:kid:" + ids[59]), true);
});

test("crawlChannel drops private videos and videos that do not allow embedding", async () => {
  const fetchFn = async (url) => {
    if (url.indexOf("/videos") !== -1) {
      return { ok: true, json: async () => ({ items: [
        { id: "ok", snippet: { title: "Plays" }, status: { madeForKids: true, privacyStatus: "public", embeddable: true }, contentDetails: { duration: "PT1M" } },
        { id: "priv", snippet: { title: "Private" }, status: { madeForKids: true, privacyStatus: "private", embeddable: true }, contentDetails: { duration: "PT1M" } },
        { id: "noembed", snippet: { title: "No embed" }, status: { madeForKids: true, privacyStatus: "public", embeddable: false }, contentDetails: { duration: "PT1M" } },
        { id: "plain", snippet: { title: "No status fields" }, status: { madeForKids: true }, contentDetails: { duration: "PT1M" } }
      ] }) };
    }
    if (url.indexOf("/channels") !== -1) return { ok: true, json: async () => ({ items: [{ id: "UCabc", status: { madeForKids: true } }] }) };
    return { ok: true, json: async () => ({ items: ["ok", "priv", "noembed", "plain", "gone"].map((id) => (
      { snippet: { title: id, resourceId: { videoId: id }, channelTitle: "C" } })) }) };
  };
  const out = await yt.crawlChannel("UCabc", { fetchFn, apiKey: "k" });
  assert.deepEqual(out.videos.map((v) => v.id), ["ok", "plain"]);
  // "gone" is a video that YouTube did not return (deleted, or private for others).
  assert.deepEqual(out.languageBlocked, ["priv", "noembed", "gone"]);
});
