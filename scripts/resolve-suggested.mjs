// One-time resolver: turns the curated channel handles/usernames into
// { id, name, thumbnail, handle } by querying the YouTube Data API, and writes
// config/suggested.json (committed). Re-run to refresh or extend the list.
//
// Usage: YOUTUBE_API_KEY=... node scripts/resolve-suggested.mjs
import { writeFileSync } from "node:fs";

const API_KEY = process.env.YOUTUBE_API_KEY;
if (!API_KEY) {
  console.error("Set YOUTUBE_API_KEY (a YouTube Data API v3 key) and run again.");
  process.exit(1);
}

const HANDLES = [
  "SheriffLabrador", "officialalphablocks", "PeppaPigOfficial", "BlueyOfficialChannel",
  "LittleSports", "OliversMelodyClub", "KidsExercise", "yogaguppy", "TabataKidsWorkouts",
  "DannyGo", "CosmicKidsYoga", "TheFableCottage", "Peekaboo_Kidz", "Numberblocks",
  "HomeschoolPop", "natgeokids", "LearnBright", "freeschool", "KidsAcademyCom"
];

const BASE = "https://www.googleapis.com/youtube/v3";

function mapChannelItem(item, handle) {
  const s = item.snippet || {};
  const thumbs = s.thumbnails || {};
  const thumb = (thumbs.default && thumbs.default.url) ||
    (thumbs.medium && thumbs.medium.url) || (thumbs.high && thumbs.high.url) || "";
  const id = typeof item.id === "string" ? item.id : (item.id && item.id.channelId);
  return { id: id, name: s.title || handle, thumbnail: thumb, handle: handle };
}

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("HTTP " + res.status + " for " + url);
  return res.json();
}

async function resolveHandle(handle) {
  const key = encodeURIComponent(API_KEY);
  const h = encodeURIComponent(handle);
  // 1) channels.list?forHandle
  let j = await getJSON(`${BASE}/channels?part=snippet&forHandle=${h}&key=${key}`);
  if (j.items && j.items.length) return mapChannelItem(j.items[0], handle);
  // 2) channels.list?forUsername (legacy)
  j = await getJSON(`${BASE}/channels?part=snippet&forUsername=${h}&key=${key}`);
  if (j.items && j.items.length) return mapChannelItem(j.items[0], handle);
  // 3) search.list?type=channel
  j = await getJSON(`${BASE}/search?part=snippet&type=channel&maxResults=1&q=${h}&key=${key}`);
  if (j.items && j.items.length) return mapChannelItem(j.items[0], handle);
  return null;
}

const out = [];
for (const handle of HANDLES) {
  try {
    const ch = await resolveHandle(handle);
    if (ch && ch.id) { out.push(ch); console.log("OK   " + handle + " -> " + ch.id + " (" + ch.name + ")"); }
    else { console.warn("MISS " + handle + " (unresolved, skipped)"); }
  } catch (e) {
    console.warn("ERR  " + handle + ": " + (e && e.message ? e.message : e));
  }
}

writeFileSync(new URL("../config/suggested.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.log("\nWrote config/suggested.json with " + out.length + "/" + HANDLES.length + " channels.");
