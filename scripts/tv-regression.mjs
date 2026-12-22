// Run with npm run test:tv. Requires agent-browser on PATH.
// Serve only app assets on a random loopback port. All API and player calls
// are local fixtures. No production configuration is read by the runner.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { strict as assert } from "node:assert";
import { setTimeout as sleep } from "node:timers/promises";

function fixture() {
  const params = new URLSearchParams(location.search);
  if (params.has("samsung")) {
    Object.defineProperty(navigator, "userAgent", {value:"Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) Chrome/76.0 TV Safari/537.36"});
  }
  const Original = Date;
  window.clock = new Original(2026, 11, 20, 12).getTime();
  window.Date = class extends Original {
    constructor(...args) { super(...(args.length ? args : [window.clock])); }
    static now() { return window.clock; }
  };
  window.exits = 0;
  window.close = () => window.exits++;
  // Drive the real player callbacks without contacting YouTube.
  window.players = [];
  window.fakeYT = { Player: class {
    constructor(node, options) {
      this.events = options.events;
      this.vars = options.playerVars;
      this.id = options.videoId;
      this.time = 0;
      this.state = -1;
      window.players.push(this);
      window.video = this;
    }
    destroy() { this.destroyed = true; }
    getVideoData() { return { video_id:this.id }; }
    getCurrentTime() { return this.time; }
    getDuration() { return 200; }
    getPlayerState() { return this.state; }
    emit(data) { this.state = data; this.events.onStateChange({data,target:this}); }
    playVideo() { this.emit(1); }
    pauseVideo() { this.emit(2); }
    advance(id) { this.emit(0); this.id = id; this.time = 1; this.emit(1); }
  }};
  if (!params.has("script")) window.YT = window.fakeYT;
  // Capture API load requests before insertion, including on retries.
  const append = document.head.appendChild.bind(document.head);
  document.head.appendChild = node => {
    if (node.tagName === "SCRIPT" && node.src.includes("/iframe_api")) {
      window.apiTag = node;
      return node;
    }
    return append(node);
  };
  window.progress = id => JSON.parse(localStorage.getItem("bobotv.progress") || "[]").find(e => e.video.id === id);
  window.deadlines = new Map();
  const realTimeout = window.setTimeout;
  const realClear = window.clearTimeout;
  window.setTimeout = (cb, delay, ...args) => {
    const timer = realTimeout(cb, delay, ...args);
    if (delay === 15000 || delay === 90000) deadlines.set(timer, {cb,delay});
    return timer;
  };
  window.clearTimeout = id => { deadlines.delete(id); realClear(id); };
  window.expire = duration => {
    for (const [id, entry] of [...deadlines]) {
      if (entry.delay === duration && deadlines.has(id)) { clearTimeout(id); entry.cb(); }
    }
  };
  window.$ = s => document.querySelector(s);
  window.active = () => document.activeElement;
  window.legacyArrow = code => active().dispatchEvent(new KeyboardEvent("keydown", {
    key:"Unidentified", keyCode:code, bubbles:true, cancelable:true
  }));
  window.back = (repeat = false) => {
    const key = new KeyboardEvent("keydown", {key:"Unidentified", keyCode:10009, bubbles:true, cancelable:true, repeat});
    active().dispatchEvent(key);
    return key.defaultPrevented;
  };
  window.resume = hour => {
    window.clock = new Original(2026, 11, 20, hour).getTime();
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const added = ["A","B","C"].map(id => ({id, name:"Channel " + id}));
  const limits = {budgetMin:180, bedtime:"22:00", overrideMin:15, bedtimeEnabled:true};
  if (params.has("large")) {
    for (let i=0;i<20;i++) added.push({id:"extra"+i,name:"Extra "+i});
  }
  function episodeCount(id) {
    if (!params.has("batches")) return 3;
    return id === "C" ? 50 : 35;
  }
  const pools = added.map(({id,name}) => ({
    channelId:id, channelName:name, videos:Array.from({length:episodeCount(id)}, (_,i) => i+1).map(i => ({
      id:id+i, title:name+" episode "+i, thumbnail:"/css/signal.svg#"+id+i, durationSeconds:200
    }))
  }));
  if (params.has("batches")) pools[0].videos[14].durationSeconds = 30;
  if (!params.has("restart")) {
    localStorage.clear();
    if (!params.has("welcome")) localStorage.setItem("bobotv.onboarded","1");
    localStorage.setItem("bobotv.usage",JSON.stringify({date:"2026-12-20", usedMin:params.has("spent") ? 180 : 30, grantedMin:0}));
    localStorage.setItem("bobotv.config",JSON.stringify(limits));
    localStorage.setItem("bobotv.progress","[]");
  }
  if (params.has("late")) window.resume(23);
  window.remote = {added, hidden:[], blockedVideos:[{id:"A1", title:"Blocked one"},{id:"B2",title:"Blocked two"}], limits};
  if (params.has("noChannels")) window.remote.added = [];
  if (params.has("history")) {
    const entries = ["A1","A2","A3","B2","C1","D1"].map((id,i) => ({
      video:{id,channelId:id[0],channelName:id[0],thumbnail:"/css/signal.svg#"+id,title:id,durationSeconds:200},
      positionSeconds:73, updatedAt:100-i, finished:id==="A3"
    }));
    localStorage.setItem("bobotv.progress",JSON.stringify(entries));
    localStorage.setItem("bobotv.saved",JSON.stringify(entries));
    remote.hidden.push("C");
    remote.blockedVideos.push({id:"B1"},{id:"B3"});
    pools.push({channelId:"D",videos:[{id:"D1",title:"Unapproved",durationSeconds:200}]});
  }
  if (params.has("remoteCutoff")) window.remote.limits.bedtime = "11:30";
  window.failSave = params.has("fail");
  if (params.has("empty")) pools.length = 0;
  window.finishSearch = {};
  if (params.has("lateSync")) {
    // A fresh install on a slow network: empty cache, late channel list.
    const poll = setInterval(() => {
      if (document.body && document.body.innerText.includes("No videos yet")) window.sawEmpty = true;
      if (document.querySelector(".tile")) clearInterval(poll);
    }, 20);
  }
  if (params.has("hang")) {
    // A returning TV: the cache already holds the household's channels.
    localStorage.setItem("bobotv.added", JSON.stringify(added));
    const started = performance.now();
    const poll = setInterval(() => {
      if (!document.querySelector(".tile")) return;
      window.tileAt = performance.now() - started;
      clearInterval(poll);
    }, 20);
  }
  window.fetch = async (url, opts = {}) => {
    const response = data => ({ok:true, json:async () => JSON.parse(JSON.stringify(data))});
    if (url === "config/suggested.json" && params.has("mobileParents")) {
      return response(Array.from({length:10}, (_, i) => ({
        id:"suggestion"+i, name:"Suggested channel "+i, thumbnail:"/css/signal.svg"
      })));
    }
    if (url === "config/channels.json" || url === "config/suggested.json") return response([]);
    if (url === "/api/channels") {
      if (params.has("hang") && opts.method !== "POST") return new Promise(() => {});
      if (params.has("lateSync") && opts.method !== "POST") await new Promise(r => setTimeout(r, 2800));
      if (opts.method === "POST") {
        if (window.failSave) return {ok:false,status:503};
        window.remote = JSON.parse(opts.body);
      }
      return response(window.remote);
    }
    if (url === "/api/feed") {
      if (params.has("slow") && !window.releaseFeed) await new Promise(r => { window.releaseFeed = r; });
      return response({pools});
    }
    if (url.startsWith("/api/search?q=")) {
      const q = decodeURIComponent(url.slice("/api/search?q=".length));
      return new Promise(resolve => {
        finishSearch[q] = () => resolve(response({channels:[{id:q,name:q}]}));
      });
    }
    throw new Error("Unexpected request: "+url);
  };
}

const html = (await readFile("index.html","utf8")).replace("<head>", "<head><script>("+fixture.toString()+")()</script>");
const server = createServer(async (req,res) => {
  const file = req.url.split("?")[0].slice(1);
  if (!file) { res.setHeader("Content-Type","text/html; charset=utf-8"); res.end(html); return; }
  const mime = {js:"text/javascript",css:"text/css",svg:"image/svg+xml",woff2:"font/woff2"};
  if (/^(js|css|fonts)\/[\w-]+\.(js|css|svg|woff2)$/.test(file)) {
    try {
      const bytes = await readFile(file);
      res.setHeader("Content-Type",mime[file.split(".").pop()]);
      res.end(bytes); return;
    } catch { /* Return 404 below. */ }
  }
  res.writeHead(404).end();
});
server.listen(0,"127.0.0.1");
await once(server,"listening");
const url = "http://127.0.0.1:"+server.address().port+"/?";
const session = "bobotv-test-"+process.pid;
const child = spawn("agent-browser",["mcp","--tools","all"],{stdio:["pipe","pipe","inherit"],env:{...process.env,AGENT_BROWSER_SESSION:session}});
const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]();
let seq = 0;
async function rpc(method,params) {
  const id = ++seq;
  child.stdin.write(JSON.stringify({jsonrpc:"2.0",method,id,params})+"\n");
  for (;;) {
    const {value,done} = await lines.next();
    if (done) throw new Error("agent-browser MCP stopped");
    const data = JSON.parse(value);
    if (data.id !== id) continue;
    if (data.error) throw new Error(data.error.message);
    return data.result;
  }
}
async function call(tool,args={}) {
  const r = await rpc("tools/call",{name:"agent_browser_"+tool, arguments:{session,...args}});
  const text = r.content[0].text;
  if (r.isError) throw new Error(text);
  return text;
}
const js = script => call("eval",{script});
const press = key => call("press",{key});
let checks = 0;
async function check(label, expression) {
  const result = await js("Boolean("+expression+")");
  assert.equal(result,"true",label+" — "+result);
  console.log("PASS",label);
  checks++;
}
async function checkCue(selector, name, pseudo = "") {
  await check(selector+" has one short cue", `(()=>{
    const style = getComputedStyle($(${JSON.stringify(selector)}), ${JSON.stringify(pseudo)});
    const duration = parseFloat(style.animationDuration);
    return style.animationName === ${JSON.stringify(name)} && style.animationIterationCount === "1" &&
      duration > 0 && duration < 1;
  })()`);
}
async function open(query="") {
  await call("open",{url:url+query});
  await call("snapshot",{interactive:true});
  const selector = query.includes("slow") ? ".bt-loader" :
    /empty|noChannels/.test(query) ? "#message:not(.hidden)" : ".tile";
  await call("wait_for_selector",{selector,waitTimeoutMs:5000});
}
async function solve() {
  await js(`(()=>{
    const [a,b]=$(".parent__challenge").textContent.match(/\\d+/g);
    const keys=[...document.querySelectorAll(".parent__key")];
    for(const d of String(a*b)) keys.find(k=>k.textContent===d).click();
    keys.find(k=>k.textContent==="OK").click();
    return true;
  })()`);
}
async function screenshot(name) {
  if (process.env.BOBOTV_REVIEW_DIR) {
    await call("screenshot",{path:process.env.BOBOTV_REVIEW_DIR+"/"+name+".png"});
  }
}

async function playbackTests() {
  await open("history");
  await check("the app is named Bobo TV", "$('.brand__name').textContent.trim()==='Bobo TV' && document.title==='Bobo TV'");
  await check("blocked, hidden and removed channels stay out of all Home rows",
    "[...document.querySelectorAll('.tile')].every(t=>['A2','A3'].includes(t.dataset.videoId))");
  await check("only interrupted A2 is resumable", "document.querySelectorAll('[data-section=continue] .tile').length===1 && active().dataset.videoId==='A2'");
  await press("ArrowDown");
  await press("ArrowUp");
  await check("returning to the first row reveals the complete heading", "$('#feed').scrollTop===0 && active().closest('[data-section=continue]')");
  await js("window.grid=$('.home-grid');window.card=grid.firstElementChild");
  await press("Enter");
  await check("Continue watching supplies the offset and a filtered playlist", "video.vars.start===73 && video.vars.playlist==='A2,A3'");
  await js("video.emit(1)");
  await press("Enter");
  await check("OK pauses a playing video and shows the play badge", "video.state===2 && !$('.bt-paused').classList.contains('hidden')");
  await screenshot("paused-tv");
  await press("Enter");
  await check("OK again plays it and hides the badge", "video.state===1 && $('.bt-paused').classList.contains('hidden')");
  await js("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'MediaPlayPause',keyCode:10252,bubbles:true,cancelable:true}))");
  await check("the remote play/pause key also pauses", "video.state===2");
  await js("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'MediaPlayPause',keyCode:10252,bubbles:true,cancelable:true}))");
  await check("arrows still do nothing in the player", "(()=>{const s=video.state; document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true})); return video.state===s && video.state===1;})()");
  await js("video.events.onError({data:100})");
  await checkCue(".playback-error", "mascot-tilt", "::before");
  await check("failed start retains progress and focuses Retry", "progress('A2').positionSeconds===73 && active().innerText==='Retry'");
  await screenshot("error");
  await press("ArrowRight");
  await check("error actions support remote navigation", "active().innerText==='Back'");
  await press("ArrowLeft");
  await press("Enter");
  await check("Retry restarts the saved selection", "players.length===2 && video.vars.start===73 && players[0].destroyed");
  await js("players[0].events.onError({data:150});video.time=92;video.emit(1);clock+=11000");
  await sleep(1120);
  await check("periodic save works and stale errors cannot disrupt retry", "!$('.playback-error') && progress('A2').positionSeconds===92");
  await js("video.time=95;video.pauseVideo()");
  await check("pause checkpoints the current position", "progress('A2').positionSeconds===95");
  await js("video.time=97;window.dispatchEvent(new Event('pagehide'));back()");
  await check("Back updates only Continue watching", "progress('A2').positionSeconds===97 && grid===$('.home-grid') && card===grid.firstElementChild");
  await js("grid.querySelector('[data-video-id=A2]').focus()");
  await press("Enter");
  await check("Popular starts from zero", "!video.vars.start");
  await js("back();$('[data-section=favorites] [data-video-id=A2]').focus()");
  await press("Enter");
  await check("Favorites starts from zero", "!video.vars.start");
  await js("back();$('#channels-btn').click()");
  await sleep(50);
  await checkCue(".browse__head", "star-surf", "::after");
  await check("picker selects an allowed thumbnail and omits empty channels",
    "document.querySelectorAll('.browse__card').length===1 && $('.browse__cardthumb').src.endsWith('#A2')");
  await press("Enter");
  await press("Enter");
  await check("Channels starts from zero without erasing the resume point", "video.id==='A2' && !video.vars.start && progress('A2').positionSeconds===97");
  await js("video.emit(1);video.time=200;video.emit(0);back();back();back()");
  await check("finished video leaves Continue watching", "progress('A2').finished && !$('[data-section=continue]')");
  await open("history");
  await press("Enter");
  await js("video.emit(1);video.time=88;video.events.onError({data:100})");
  await press("Enter");
  await check("a mid-stream retry uses the latest position", "video.vars.start===88");
  await js("video.emit(1);video.id='outside';video.emit(1)");
  await check("unexpected playback outside the approved playlist stops", "video.destroyed && active().innerText==='Retry'");
  await js("back();$('#channels-btn').click()");
  await sleep(50);
  await press("Enter");
  await press("Enter");
  await js("video.emit(1);localStorage.setItem('bobotv.hidden',JSON.stringify(['A','C']));window.dispatchEvent(new StorageEvent('storage',{key:'bobotv.hidden'}))");
  await check("revoking a channel removes cached tiles and stops the active player", "video.destroyed && !$('.browse__card') && !$('.tile')");
  await open("script");
  await press("Enter");
  await js("apiTag.onerror()");
  await check("script download failure offers retry", "active().innerText==='Retry'");
  await press("Enter");
  await js("back();window.YT=fakeYT;window.onYouTubeIframeAPIReady()");
  await check("late API success cannot reopen a closed player", "players.length===0 && active().matches('.tile')");
  await press("Enter");
  await js("expire(15000)");
  await check("15-second launch timeout offers retry", "active().innerText==='Retry'");
  await press("Enter");
  await js("video.emit(3);expire(15000)");
  await check("stalled startup buffering also recovers", "active().innerText==='Retry'");
  await press("Enter");
  await js("video.emit(1);video.emit(3);expire(15000)");
  await check("buffering during playback keeps playing", "!$('.playback-error') && !video.destroyed && players.includes(video)");
  await js("video.events.onAutoplayBlocked()");
  await press("ArrowRight");
  await press("Enter");
  await check("blocked autoplay has a working Back action", "active().matches('.tile') && !$('.playback-error')");
  await open();
  await js("$('.home-grid [data-video-id=C1]').focus()");
  await press("Enter");
  await js("video.emit(1);video.time=192");
  await sleep(1100);
  await checkCue(".upnext", "next-arrival");
  await check("Up next displays a readable allowed video", "!$('.upnext').classList.contains('hidden') && $('.upnext__title').innerText.includes('Channel C')");
  await screenshot("next");
  await js("video.advance('C2');video.advance('C3')");
  await check("two advances do not interrupt playback", "!$('#stillwatching:not(.hidden)')");
  await js("video.advance('C1')");
  await checkCue(".stillwatching", "mascot-tilt", "::before");
  await check("third advance pauses and focuses Still watching", "active().closest('#stillwatching') && video.state===2 && getComputedStyle(active()).backgroundColor==='rgb(255, 220, 85)'");
  await screenshot("still");
  await call("set_viewport",{width:390,height:844});
  await screenshot("phone");
  await call("set_viewport",{width:1920,height:1080});
  await press("Enter");
  await js("expire(90000)");
  await check("Keep watching cancels expiry", "video.state===1 && !video.destroyed");
  await js("video.advance('C2');video.advance('C3');video.advance('C1');expire(90000)");
  await check("90-second prompt expiry closes playback", "video.destroyed && active().matches('.tile')");
}

async function channelBatchTests() {
  await open("batches");
  await js(`window.row=$('[data-section=A] .home-row');
    window.ids=el=>Array.from(el.querySelectorAll('.tile'),t=>t.dataset.videoId);
    window.expected=Array.from({length:34},(_,i)=>'A'+(i+2)).filter(id=>id!=='A15');
    window.step=(key,n)=>{for(let i=0;i<n;i++) active().dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}))};
    window.first=row.firstElementChild; first.focus()`);
  await check("Home starts with 12 eligible channel videos", "ids(row).length===12");
  await js("step('ArrowRight',12)");
  await check("Right crosses the Home batch boundary without replacing tiles",
    "active()===row.children[12] && ids(row).length===24 && first===row.firstElementChild");
  await js("step('ArrowRight',20)");
  await check("Home includes the final partial batch in order without blocked videos or Shorts",
    "active()===row.lastElementChild && ids(row).join()===expected.join()");
  await press("Enter");
  await js("back()");
  await check("Back restores the final video in a later Home batch","active()===row.lastElementChild");
  await press("ArrowRight");
  await check("Right changes channels only after the last video","active().closest('[data-section=B]')");
  await js("window.other=$('[data-section=B] .home-row');other.scrollLeft=other.scrollWidth");
  await call("wait_for_selector",{selector:"[data-section=B] .tile:nth-child(24)",waitTimeoutMs:2500});
  await check("horizontal scroll appends a single batch", "ids(other).length===24");
  await js("$('#channels-btn').click();$('.browse__card[data-channel-id=A]').click();window.list=$('#browse .feed')");
  await check("Channels starts with 24 videos","ids(list).length===24");
  await js("step('ArrowRight',3);step('ArrowDown',8)");
  await check("Down from the right column reaches the partial last row",
    "active().dataset.videoId==='A35' && ids(list).join()===expected.join()");
  await js("back();$('.browse__card[data-channel-id=A]').click();window.list=$('#browse .feed');list.scrollTop=list.scrollHeight");
  await call("wait_for_selector",{selector:"#browse .tile[data-video-id=A35]",waitTimeoutMs:2500});
  await check("scrolling the grid loads every eligible video once", "ids(list).join()===expected.join()");
  await js("back();$('.browse__card[data-channel-id=C]').click();window.list=$('#browse .feed');step('ArrowDown',6)");
  await check("Channels adds 24 videos per full batch", "ids(list).length===48 && active().dataset.videoId==='C25'");
  await js("step('ArrowDown',6);step('ArrowRight',1)");
  await check("Channels reaches upload 50 without duplicate tiles", "new Set(ids(list)).size===50 && ids(list).length===50 && active().dataset.videoId==='C50'");
}

async function navigationTests() {
  await open("large");
  await js(`window.rounded=card=>{
  const thumb=card.querySelector(".tile__thumb,.browse__cardthumb"),style=getComputedStyle(thumb);
  return [thumb,thumb.querySelector("img")||thumb].every(e=>{
    const s=getComputedStyle(e);
    return s.borderTopLeftRadius===style.borderTopLeftRadius && s.borderBottomRightRadius===style.borderTopLeftRadius &&
      parseFloat(s.borderTopLeftRadius)>0 && parseFloat(s.borderTopLeftRadius)<parseFloat(getComputedStyle(card).borderTopLeftRadius);
  })
}`);
  await check("the focused thumbnail and its image share one inset radius", "rounded(active())");
  await press("ArrowRight");
  await check("outgoing and incoming thumbnails stay round", "rounded(active()) && rounded(active().previousElementSibling)");
  await press("ArrowLeft");
  await checkCue(".home-section__title", "star-surf", "::after");
  await check("Home defers distant channels and avoids per-card GPU hints",
    "document.querySelectorAll('.home-section').length===3 && getComputedStyle(active()).willChange==='auto'");
  await js(`window.reads=0;const measure=Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect=function(){if(this.matches('.tile')) reads++;return measure.call(this)}`);
  await press("ArrowDown");
  // The shared focus ring reads the rect of the focused tile once per move.
  await check("vertical navigation within Popular skips tile geometry scans", "reads<=1 && active()===$('.home-grid').children[4]");
  await js("$('.home-grid').lastElementChild.focus()");
  await press("ArrowDown");
  await check("crossing sections measures at most one rail", "reads<=15 && active().closest('[data-section=A]')");
  await js(`for(let i=0;i<22;i++) active().dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}))`);
  await check("last deferred channel is reachable by remote", "active().closest('[data-section=extra19]')");
  await call("set_viewport",{width:390,height:844});
  await js("$('.home-grid').firstElementChild.focus()");
  await press("ArrowDown");
  await check("mobile thumbnails match the new card radius", "rounded(active())");
  await check("resized grid uses the new column count", "active()===$('.home-grid').children[2]");
  await call("set_viewport",{width:1920,height:1080});
  await js("active().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
  await sleep(620);
  await checkCue(".quick-block__title", "next-arrival");
  await check("quick actions open with Home focus colors", "active().matches('.quick-block__btn') && getComputedStyle(active()).backgroundColor==='rgb(255, 220, 85)'");
  await js("window.quickFirst=active(); legacyArrow(40)");
  await check("numeric Down moves between quick actions", "active()===quickFirst.nextElementSibling");
  await screenshot("quick");
  await js("back()");
}

async function continueRemoveTests() {
  await open("history");
  await js("$('[data-section=continue] .tile').focus()");
  await js("active().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
  await sleep(620);
  await call("wait_for_selector",{selector:".quick-block__btn"});
  await check("a Continue watching video offers Remove", "[...document.querySelectorAll('.quick-block__btn')].some(b=>b.textContent==='Remove from Continue watching')");
  await screenshot("continue-remove");
  await js("[...document.querySelectorAll('.quick-block__btn')].find(b=>b.textContent==='Remove from Continue watching').click()");
  await check("Remove clears the row, forgets the position and confirms",
    "!$('[data-section=continue]') && !JSON.parse(localStorage.getItem('bobotv.progress')).some(e=>e.video.id==='A2') && $('#toast').textContent.includes('Removed from Continue watching')");
  await sleep(2800);
  await check("the confirmation hides by itself", "!$('#toast').classList.contains('toast--show')");
  await js("$('.tile').focus(); active().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
  await sleep(620);
  await call("wait_for_selector",{selector:".quick-block__btn"});
  await check("a video not in the row has no Remove item", "![...document.querySelectorAll('.quick-block__btn')].some(b=>b.textContent==='Remove from Continue watching')");
  await js("back()");
  await call("set_viewport",{width:390,height:844});
  await js("const t=$('#toast'); t.textContent='Removed from Continue watching'; t.classList.add('toast--show')");
  await sleep(200);
  await check("phone toast fits on one line above the tab bar", `(()=>{const t=$('#toast').getBoundingClientRect(), b=$('#tabbar').getBoundingClientRect(); const lh=parseFloat(getComputedStyle($('#toast')).lineHeight); return t.height < lh*1.5 + 40 && t.bottom <= b.top && t.left >= 0 && t.right <= innerWidth;})()`);
  await check("toast has the yellow theme border", "getComputedStyle($('#toast')).borderTopColor==='rgb(255, 220, 85)'");
  await screenshot("toast-phone");
  await call("set_viewport",{width:1920,height:1080});
  await js("back()");
}

async function artTests() {
  await call("set_media",{reducedMotion:"no-preference"});
  for (const [scenario, parts] of [["spent",4],["late",2]]) {
    await open(scenario);
    await js(`window.art=$('.limit-art');window.drawings=document.getAnimations().filter(a=>art.contains(a.effect.target));
      window.startFocus=active();window.initial=art.getBoundingClientRect().height;
      window.pose=a=>{
        const style=getComputedStyle(a.effect.target);
        const transform=style.transform==="none" ? new DOMMatrix() : new DOMMatrix(style.transform);
        return transform.toString()+" "+style.opacity;
      };
      drawings.forEach(a=>{a.pause(); a.currentTime=0});
      window.resting=drawings.map(pose)`);
    await check(scenario+" artwork uses 20 seconds of transform and opacity only",
      `drawings.length===${parts} && drawings.every(a=>a.effect.getComputedTiming().endTime===20000 &&
        a.effect.getKeyframes().every(k=>Object.keys(k).every(key=>
          ['offset','computedOffset','composite','easing','transform','opacity'].includes(key))))`);
    await check(scenario+" keeps Home motion off behind the limit screen",
      "!document.getAnimations().some(a=>['bt-hello','star-surf'].includes(a.animationName))");
    await js("drawings.forEach(a=>{a.currentTime=1100})");
    await check(scenario+" has moving artwork and stable focus",
      "drawings.every((a,i)=>pose(a)!==resting[i]) && active()===startFocus && art.getBoundingClientRect().height===initial && art.getAttribute('aria-hidden')==='true'");
    await screenshot(scenario+"-moving");
    await js("drawings.forEach(a=>a.finish())");
    await check(scenario+" returns to its still pose",
      "drawings.every((a,i)=>pose(a)===resting[i]) && !document.getAnimations().some(a=>art.contains(a.effect.target)) && active()===startFocus");
    await call("set_viewport",{width:390,height:844});
    await check(scenario+" fits the phone", "art.getBoundingClientRect().left>=0 && art.getBoundingClientRect().right<=innerWidth && startFocus.getBoundingClientRect().bottom<=innerHeight");
    await screenshot(scenario+"-mobile");
    await call("set_viewport",{width:1920,height:1080});
  }
  await call("set_media",{reducedMotion:"reduce"});
  for (const scenario of ["late","spent"]) {
    await open(scenario);
    await check(scenario+" keeps the full drawing still with reduced motion",
      "Array.from(document.querySelectorAll('.limit-art span')).every(el=>getComputedStyle(el).animationName==='none') && $('.limit-art').offsetHeight>0");
  }
  await call("set_media",{reducedMotion:"no-preference"});
}

async function motionTests() {
  await call("set_media",{reducedMotion:"no-preference"});
  await open("samsung");
  await checkCue(".home-section__title", "star-surf", "::after");
  await js(`window.star=selector=>getComputedStyle($(selector),'::after');
    window.firstCard=active();`);
  await press("ArrowRight");
  await check("the first Samsung arrow settles the star and still moves focus",
    "star('.home-section__title').animationName==='none' && active()===firstCard.nextElementSibling");
  await check("Samsung leaves Home compositing to the TV browser",
    "getComputedStyle($('#feed')).transform==='none' && getComputedStyle($('#feed')).isolation==='isolate'");
  await sleep(250);
  await check("Samsung retains the card lift, play cue and aligned gold ring",
    `(()=>{
      const tile=active(), ring=$('.bt-focus-ring'), style=getComputedStyle(ring);
      const play=getComputedStyle(tile.querySelector('.tile__play'));
      const rect=tile.getBoundingClientRect(), frame=ring.getBoundingClientRect();
      const gap=2*parseFloat(style.borderTopWidth);
      return new DOMMatrix(getComputedStyle(tile).transform).m42===-6 &&
        getComputedStyle(tile.querySelector('.tile__channel')).transform!=='none' &&
        play.animationDelay==='0.26s' && play.animationDuration==='0.2s' &&
        style.transitionDuration==='0.14s' && style.borderTopColor==='rgb(255, 220, 85)' &&
        Math.abs(rect.left-frame.left-gap)<1 && Math.abs(rect.top-frame.top-gap)<1;
    })()`);
  await js("$('#channels-btn').click()");
  await call("wait_for_selector",{selector:".browse__card:focus",waitTimeoutMs:2000});
  await press("ArrowRight");
  await check("the Samsung picker keeps the star still and moves focus",
    "star('.browse__head').animationName==='none' && star('.browse__head').backgroundImage.includes('surfer.svg') && active()===$('.browse__card').nextElementSibling");
  await press("Enter");
  await check("the Samsung channel grid keeps the star still", "star('.browse__head').animationName==='none'");
  await js("back();back()");
  await check("Back does not restart the Samsung Home entrance", "star('.home-section__title').animationName==='none'");
  await open("large");
  await press("ArrowRight");
  await js(`window.badge=$('.brand__badge');window.icon=$('#refresh-btn svg');
    window.animations=el=>el.getAnimations().filter(a=>a.playState==='running');
    window.play=()=>active().querySelector('.tile__play');
    window.cues=0;
    document.addEventListener('animationstart',e=>{if(e.animationName==='bt-play') cues++})`);
  await check("the mascot greets once", "getComputedStyle(badge).animationName==='bt-hello' && getComputedStyle(badge).animationIterationCount==='1'");
  await sleep(900);
  await check("Home is idle after the greeting", "document.getAnimations().length===0");
  // The ring target is the x of the focused card minus the ring width and gap.
  await js(`window.ring=$('.bt-focus-ring');
    window.onTarget=()=>ring.classList.contains('is-on') && document.querySelectorAll('.bt-focus-ring').length===1 &&
      parseFloat(ring.style.transform.slice(12))===Math.round(active().getBoundingClientRect().left)-2*parseFloat(getComputedStyle(ring).borderTopWidth);
    window.cues=0;window.frames=0;
    for(let i=0;i<12;i++) {
      active().dispatchEvent(new KeyboardEvent('keydown',{key:i%2?'ArrowLeft':'ArrowRight',bubbles:true,cancelable:true}));
    }
    requestAnimationFrame(()=>{window.instant=onTarget()})`);
  await sleep(100);
  await check("rapid navigation moves the one ring within a frame and cancels transient cues",
    "instant && cues===0 && document.querySelectorAll('.tile:focus').length===1 && getComputedStyle(active()).boxShadow==='none'");
  await sleep(550);
  await check("only the settled play icon animates once", "cues===1 && document.getAnimations().length===0");
  await check("Refresh turns the icon and returns focus immediately",
    "($('#refresh-btn').click(),animations(icon).length===1 && active().matches('.tile'))");
  await js("$('#parents-btn').click()");
  await press("ArrowDown");
  await call("wait_for_selector",{selector:".parent__key:focus",waitTimeoutMs:2000});
  await check("the pressed key responds without moving focus",
    "(()=>{const key=active();key.click();return active()===key && animations(key).length===1})()");
  await call("set_media",{reducedMotion:"reduce"});
  await open("large");
  await press("ArrowRight");
  await check("reduced motion keeps the ring without greeting, glide, lift or play cue",
    `matchMedia('(prefers-reduced-motion: reduce)').matches && getComputedStyle($('.brand__badge')).animationName==='none'
      && $('.bt-focus-ring').classList.contains('is-on') && getComputedStyle($('.bt-focus-ring')).transitionDuration==='0s'
      && getComputedStyle(active()).transform==='none'
      && getComputedStyle(active().querySelector('.tile__play')).animationName==='none'`);
  await check("reduced motion disables Refresh feedback",
    "($('#refresh-btn').click(),!$('#refresh-btn svg').getAnimations().length)");
  await js("$('#parents-btn').click()");
  await press("ArrowDown");
  await call("wait_for_selector",{selector:".parent__key:focus",waitTimeoutMs:2000});
  await check("reduced motion disables keypad movement","(active().click(),!active().getAnimations().length)");
}

async function remoteEdgeTests() {
  await open("samsung&large");
  await js("$('#parents-btn').focus()");
  await press("Enter");
  await solve();
  await js("legacyArrow(40)");
  await check("numeric Down moves from Overview to Channels", "active().dataset.tab==='Channels'");
  await press("Enter");
  await check("OK opens the selected parent tab", "active().matches('[data-tab=Channels].active')");
  await check("all controls on every parent tab are reachable with arrows", `(()=>{
    return ['Overview','Channels','Settings','Blocked'].every(page => {
      const tab = $('.pdash__navitem[data-tab="'+page+'"]');
      tab.click();
      tab.focus();
      const controls = Array.from(document.querySelectorAll('.pdash button, .pdash input'))
        .filter(control => control.offsetParent && !control.disabled);
      const visited = new Set([tab]), queue = [tab];
      for (const control of queue) {
        for (const key of ['ArrowRight','ArrowDown','ArrowLeft','ArrowUp']) {
          control.focus();
          control.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
          const target = active();
          if (!controls.includes(target)) return false;
          if (!visited.has(target)) { visited.add(target); queue.push(target); }
        }
      }
      return visited.size===controls.length;
    });
  })()`);
  await js(" $('[data-tab=Channels]').click(); $('.parent__searchrow input').focus()");
  await call("fill",{selector:".parent__searchrow input",text:"Earlier"});
  await press("Enter");
  await call("fill",{selector:".parent__searchrow input",text:"Latest"});
  await press("Enter");
  await js("finishSearch.Latest()");
  await call("wait_for_selector",{selector:".parent__results .parent__tile"});
  await js("$('.parent__results .parent__tile').focus(); finishSearch.Earlier()");
  await sleep(30);
  await check("an older search cannot change the current channel choices or steal focus",
    "active().textContent==='Latest' && document.querySelectorAll('.parent__results .parent__tile').length===1");
  await check("Back from a parent search result restores Parents", "back() && active().id==='parents-btn'");

  await js("$('.tile').focus(); window.first=active(); legacyArrow(39)");
  await check("numeric Right moves across Home cards", "active()===first.nextElementSibling");
  await js("$('#channels-btn').focus()");
  await press("Enter");
  await call("wait_for_selector",{selector:".browse__card:focus"});
  await js("window.firstChannel=active(); legacyArrow(39)");
  await check("numeric Right moves across the channel picker", "active()===firstChannel.nextElementSibling");
  await press("Enter");
  await call("wait_for_selector",{selector:"#browse .tile:focus"});
  await js("window.firstVideo=active(); legacyArrow(39)");
  await check("numeric Right moves across the channel grid", "active()===firstVideo.nextElementSibling");
  await check("Back from the channel grid restores the picker", "back()");
  await call("wait_for_selector",{selector:".browse__card:focus"});
  await check("Back from the picker restores Channels", "back() && active().id==='channels-btn'");

  await open("samsung&welcome&empty");
  await press("Enter");
  await check("Get started focuses Parents on an empty Home", "active().id==='parents-btn'");
  await press("ArrowLeft");
  await press("ArrowLeft");
  await press("Enter");
  await check("an empty channel picker keeps focus inside the screen", "active().matches('#browse .browse__empty')");
  await check("Back from the empty picker restores Channels", "back() && active().id==='channels-btn'");

  await open("samsung&noChannels");
  await check("Home with no approved channels focuses Open Parents", "active().matches('#message button')");
  await press("ArrowUp");
  await check("Up from the Home message restores the header", "active().id==='parents-btn'");
  await press("ArrowDown");
  await check("Down from the header restores the Home action", "active().matches('#message button')");
  await press("Enter");
  await check("OK opens the parent keypad from an empty Home", "active().matches('#parent .parent__challenge')");
  await check("Back restores the empty Home action", "back() && active().matches('#message button')");
}

async function mobileScreensTests() {
  await call("set_viewport",{width:320,height:640});
  await open("welcome");
  await check("Welcome fits narrow phones without scrolling",
    "$('#onboarding').scrollHeight <= innerHeight && $('.onboarding__cta').offsetWidth > 250");
  await open("history");
  await check("one resume card fills the row",
    "active().closest('[data-section=continue]') && active().offsetWidth > innerWidth * .85");
  await call("set_viewport",{width:568,height:320});
  await js("active().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
  await call("wait_for_selector",{selector:".quick-block__btn"});
  await check("mobile holds suppress selection and native menus on thumbnails and Quick actions", `(()=>{
    return ['.tile img','.tile .title','.quick-block__title','.quick-block__meta'].every(selector=>{
      const node=$(selector);
      return getComputedStyle(node).userSelect==='none' &&
        !node.dispatchEvent(new Event('contextmenu',{bubbles:true,cancelable:true}));
    });
  })()`);
  await js("$('.quick-block__meta').textContent='A long video title '.repeat(15)");
  await check("landscape quick actions for a resume video have five actions", "document.querySelectorAll('.quick-block__btn').length===5");
  await screenshot("quick-landscape");
  await check("landscape quick actions fit even with a long title",
    "$('.quick-block__panel').scrollHeight <= $('.quick-block__panel').clientHeight");
  await open("spent");
  await check("time over explains the reset and extra minutes",
    "$('.alldone__sub').innerText.includes('midnight') && active().innerText.includes('15 minutes')");
  await press("Enter");
  await check("landscape extra time fits every key",
    "$('.parent__gate').scrollHeight <= $('.parent__gate').clientHeight && $('.parent__key--ok').getBoundingClientRect().bottom <= innerHeight");
  await js("$('#allDone .closebtn').click()");
  await check("closing the challenge keeps the daily limit active", "active().matches('.alldone__btn')");
  await open();
  await js("$('.home-grid [data-video-id=C1]').focus()");
  await press("Enter");
  await js("video.emit(1); video.advance('C2'); video.advance('C3'); video.advance('C1')");
  await press("ArrowDown");
  await check("Stop watching is reachable", "active().matches('.stillwatching__stop')");
  await js("active().click()");
  await check("Stop watching closes playback and returns to the video", "video.destroyed && active().dataset.videoId==='C1'");
}

async function mobileParentsTests() {
  await call("set_viewport",{width:390,height:844});
  await open("mobileParents&history&large");
  for (const selector of ['#browse', '#player', '#parent']) {
    await js(selector==='#browse' ? "$('#channels-btn').click()" :
      selector==='#player' ? "$('.tile').focus()" : "$('#parents-btn').click()");
    if (selector==='#player') await press("Enter");
    await call("wait_for_selector",{selector:selector+" .closebtn"});
    await check(selector+" has a compact close icon and a 48px touch target", `(()=>{
      const btn=$('${selector} .closebtn'), style=getComputedStyle(btn);
      return btn.offsetWidth===48 && btn.offsetHeight===48 &&
        parseFloat(style.fontSize)===18 && style.backgroundClip==='padding-box';
    })()`);
    await js("$('"+selector+" .closebtn').click()");
  }
  await js("$('#parents-btn').click()");
  await check("Parent Gate starts with no selected digit",
    "active().matches('.parent__challenge') && active().textContent.endsWith('= —') && !$('.parent__key:focus')");
  await screenshot("parent-start");
  await js("$('.parent__key').click(); document.querySelectorAll('.parent__key')[1].click()");
  await check("digits appear inline after the equals sign",
    "$('.parent__challenge').textContent.endsWith('= 12') && document.querySelectorAll('.parent__answer').length===1");
  await screenshot("parent-answer");
  await check("the delete key is an SVG icon, not a font character",
    "$('.parent__key--del svg') && $('.parent__key--del').textContent.trim()==='' && $('.parent__key--del').getAttribute('aria-label')==='Delete' && $('.parent__key--del svg').getBoundingClientRect().width > 10");
  await js("$('.parent__key--del').click(); $('.parent__key--del').click()");
  await check("deleting restores the inline blank", "$('.parent__challenge').textContent.endsWith('= —')");
  await js("$('.parent__key--ok').click()");
  await check("retry resets focus and answer", "active().matches('.parent__challenge') && active().textContent.endsWith('= —')");
  await solve();
  await check("phone parent branding matches Home", `(()=>{
    const badge=$('.pdash__brand-badge'), home=$('.brand__badge');
    return badge.offsetWidth===home.offsetWidth && badge.offsetHeight===home.offsetHeight &&
      getComputedStyle($('.pdash__brand-name')).fontSize===getComputedStyle($('.brand__name')).fontSize;
  })()`);
  await check("phone header fits all four tabs on one line", `(()=>{
    const tabs = Array.from(document.querySelectorAll('.pdash__navitem'));
    return tabs.length===4 && tabs.every(t=>t.offsetTop===tabs[0].offsetTop && t.offsetHeight>=44)
      && $('.pdash__rail').offsetHeight<=104 && $('.pdash__done').offsetWidth>=44;
  })()`);
  await check("history has its own labelled action outside screen time",
    "$('.history-action').innerText.includes('Clear watch history') && !$('.povw__time .history-action')");
  await js("$('.parent__overview .bt-cta').click()");
  await check("channel search is first and suggestions scroll horizontally",
    "$('.parent__searchrow').getBoundingClientRect().top < $('.parent__current').getBoundingClientRect().top && $('.parent__grid').scrollWidth>$('.parent__grid').clientWidth");
  await js("$('.pdash__body').scrollTop=500; $('[data-tab=Settings]').click()");
  await check("settings open at the top with Save below bedtime",
    "$('.pdash__body').scrollTop===0 && $('.psave').getBoundingClientRect().top>=$('.pcard--blue').getBoundingClientRect().bottom");
  // Phone Settings: Save limits stays in view, labels stay readable.
  for (const [w,h] of [[320,568],[360,640],[390,844],[568,320],[844,390]]) {
    await call("set_viewport",{width:w,height:h});
    await js("$('[data-tab=Settings]').click(); $('.pdash__body').scrollTop=0; 1");
    await check("Settings "+w+"x"+h+" keeps Save limits in view with readable text", `(()=>{
      const save=$('.psave').getBoundingClientRect(), body=$('.pdash__body');
      const sizes=Array.from(document.querySelectorAll('.parent__limits *'))
        .filter(e=>e.children.length===0&&e.textContent.trim()&&e.offsetParent)
        .map(e=>parseFloat(getComputedStyle(e).fontSize));
      return save.top>=0 && save.bottom<=innerHeight && body.scrollWidth<=body.clientWidth &&
        Math.min.apply(null,sizes)>=12 && $('.pbed__enable').offsetHeight>=44;
    })()`);
  }
  for (const [w,h] of [[390,844],[768,1024]]) {
    await call("set_viewport",{width:w,height:h});
    await js("$('[data-tab=Settings]').click(); $('.pdash__body').scrollTop=0; 1");
    await check("Settings "+w+"x"+h+" fills the screen with no blank space below",
      "innerHeight-$('.pchips').getBoundingClientRect().bottom<=24 && $('.pdash__body').scrollHeight<=$('.pdash__body').clientHeight && $('.parent__limits-group .pcard').offsetWidth>=innerWidth*.44");
  }
  await call("set_viewport",{width:844,height:390});
  await js("$('[data-tab=Settings]').click(); 1");
  await check("phone landscape shows the status tiles without scrolling",
    "$('.pchips').getBoundingClientRect().bottom<=innerHeight && $('.pdash__body').scrollHeight<=$('.pdash__body').clientHeight");
  await call("set_viewport",{width:390,height:844});
  await js("window.bedOn=$('.pbed__enable .bt-switch').getAttribute('aria-checked'); $('.pbed__enable-label').click()");
  await check("a tap on the Enable Bedtime label toggles the switch",
    "$('.pbed__enable .bt-switch').getAttribute('aria-checked')!==window.bedOn");
  await js("$('.pbed__enable-label').click()");
  await check("a second tap restores the switch", "$('.pbed__enable .bt-switch').getAttribute('aria-checked')===window.bedOn");
  await js("$('.ptime__btn').click(); window.edited=$('.ptime__time').textContent");
  await call("set_viewport",{width:320,height:640});
  await check("narrow phone tabs keep controls inside the viewport", `(()=>{
    return ['Overview','Channels','Settings','Blocked'].every(name=>{
      $('[data-tab='+name+']').click();
      return $('.pdash__body').scrollWidth <= $('.pdash__body').clientWidth &&
        Array.from(document.querySelectorAll('.pdash button, .pdash input')).every(e=>
          !e.offsetWidth || e.closest('.parent__grid') || e.getBoundingClientRect().right<=innerWidth);
    });
  })()`);
  await js("$('.parent__blocked button').click()");
  await check("mobile unblock updates the list", "!$('.parent__blocked').textContent.includes('Blocked one')");
  await js("$('[data-tab=Settings]').click()");
  await call("set_viewport",{width:1920,height:1080});
  await call("wait_for_selector",{selector:".pdash:not(.pdash--mobile) .pcard--grey .psave"});
  await check("returning to TV layout preserves edits and original actions",
    `$('.ptime__time').textContent===edited && $('.pdash__done').textContent==='Done' && $('.povw__time [aria-label="Clear watch history"]')`);
  await js("$('.pdash__done').click()");
}

async function run() {
  await rpc("initialize",{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"bobotv",version:"1"}});
  await call("set_viewport",{width:1920,height:1080});
  await call("set_media",{reducedMotion:"no-preference"});
  await open("welcome");
  await press("ArrowRight");
  await checkCue("#onboarding", "mascot-tilt", "::before");
  await check("onboarding keeps focus when the feed arrives", "active().matches('.onboarding__cta')");
  await press("Enter");
  await open("slow");
  await check("a slow feed shows one spinner and no skeleton", `(()=>{
    const ring=$('.bt-loader .bt-loader__ring').getBoundingClientRect();
    return document.querySelectorAll('.bt-loader').length===1 && !$('[class*=skeleton]') &&
      Math.abs(ring.left+ring.width/2-innerWidth/2)<4 && ring.top>innerHeight*.25 && ring.bottom<innerHeight*.75 &&
      getComputedStyle($('.bt-loader .bt-loader__orbit')).animationName==='bt-spin';
  })()`);
  await check("splash and feed spinners share the screen centre on the TV", `(()=>{
    const near=el=>{const r=el.getBoundingClientRect();return Math.abs(r.left+r.width/2-innerWidth/2)<4&&Math.abs(r.top+r.height/2-innerHeight/2)<4;};
    const sp=$('#splash'), d=sp.style.display;
    sp.style.display=''; sp.classList.remove('is-hidden');
    const ok=near($('.splash__spinner'))&&near($('.bt-loader .bt-loader__ring'));
    sp.classList.add('is-hidden'); sp.style.display=d;
    return ok;
  })()`);
  await screenshot("loader-tv");
  await call("set_viewport",{width:390,height:844});
  await check("the spinner stays centred on a phone", `(()=>{
    const ring=$('.bt-loader .bt-loader__ring').getBoundingClientRect();
    return Math.abs(ring.left+ring.width/2-innerWidth/2)<4 && ring.width===64;
  })()`);
  await check("splash and feed spinners share the screen centre on a phone", `(()=>{
    const near=el=>{const r=el.getBoundingClientRect();return Math.abs(r.left+r.width/2-innerWidth/2)<4&&Math.abs(r.top+r.height/2-innerHeight/2)<4;};
    const sp=$('#splash'), d=sp.style.display;
    sp.style.display=''; sp.classList.remove('is-hidden');
    const ok=near($('.splash__spinner'))&&near($('.bt-loader .bt-loader__ring'));
    sp.classList.add('is-hidden'); sp.style.display=d;
    return ok;
  })()`);
  await screenshot("loader-phone");
  await call("set_viewport",{width:1920,height:1080});
  await js("$('#parents-btn').click()");
  await press("ArrowDown");
  await press("ArrowRight");
  await js("releaseFeed()");
  await call("wait_for_selector",{selector:".tile"});
  await checkCue(".parent__gate-badge .bt-icon", "lock-click");
  await check("delayed feed keeps keypad selection", "active().textContent==='2' && active().closest('#parent')");
  await js("$('.tile').focus()");
  await check("covered tile cannot steal focus", "active().textContent==='2'");
  await js("active().blur()");
  await sleep(30);
  await check("lost focus returns to the same key", "active().textContent==='2'");
  await js("active().dispatchEvent(new KeyboardEvent('keydown',{keyCode:40,bubbles:true,cancelable:true}))");
  await check("numeric D-pad events move exactly one row", "active().textContent==='5'");
  await check("Samsung Back closes the gate and restores Parents", "back() && !$('.parent__gate') && active().id==='parents-btn' && !exits");
  await press("Enter");
  await press("Escape");
  await check("Escape closes the gate", "!$('.parent__gate')");
  await press("Enter");
  await js("resume(23)");
  await check("bedtime dismisses the old gate", "!$('.parent__gate') && $('.alldone--night')");
  await press("Enter");
  await press("ArrowRight");
  await check("bedtime offers no extra time", "!$('.alldone__btn') && !$('.parent__gate') && active().matches('.alldone__card')");
  await open("spent");
  await check("spent budget blocks at startup", "$('.alldone--day') && active().matches('.alldone__btn')");
  await press("Enter");
  await press("ArrowRight");
  await check("opening the keypad removes the moving sun", "!$('.limit-art') && !document.getAnimations().some(a=>/^sun-/.test(a.animationName))");
  await check("only the visible extra-time keypad moves", "document.querySelectorAll('.parent__gate').length===1 && active().closest('#allDone') && active().textContent==='2'");
  await js("$('.parent__key--ok').click()");
  await check("failed override shows retry and refocuses", "$('#allDone .parent__status') && active().textContent==='1'");
  await check("Back cancels extra time without unlocking", "back() && active().matches('.alldone__btn') && !exits");
  await press("Enter");
  await solve();
  await check("budget grant returns to Home", "active().matches('.tile') && $('#time-remaining').textContent==='0:15 left'");
  await open("restart&spent");
  await check("restart honors the active grant", "!$('#allDone:not(.hidden)') && active().matches('.tile')");
  await js("clock+=900000; window.dispatchEvent(new Event('pageshow'))");
  await check("expiry blocks on return", "active().matches('.alldone__btn')");
  await check("held Back cannot exit", "back() && back(true) && !exits");
  await check("second Back requests exit on the limit screen", "back() && exits===1");
  await press("Enter");
  await solve();
  await check("a second grant also returns to Home", "active().matches('.tile')");
  await js("resume(23)");
  await check("a grant stops at bedtime", "$('.alldone--night') && !$('.alldone__btn') && active().matches('.alldone__card')");
  await js("clock+=7200000;document.dispatchEvent(new Event('visibilitychange'))");
  await check("new day releases yesterday's lock", "active().matches('.tile') && JSON.parse(localStorage.getItem('bobotv.usage')).usedMin===0");
  await open("remoteCutoff");
  await check("remote cutoff applies before feed access", "$('.alldone--night') && active().matches('.alldone__card')");
  await open("hang");
  await check("a hung sync opens Home from cached settings in about 2 seconds", "tileAt>1900 && tileAt<3500 && active().matches('.tile')");
  await press("ArrowRight");
  await check("the remote works while the sync hangs", "active().matches('.tile') && active()!==document.querySelector('.tile')");
  await open("lateSync");
  await check("a late first sync replaces the empty Home with videos", "sawEmpty && document.querySelectorAll('.tile').length>0 && !document.body.innerText.includes('No videos yet')");
  await check("focus moves to a tile after the late load", "active().matches('.tile')");
  await open("late");
  await check("bedtime blocks at startup", "$('.alldone--night') && active().matches('.alldone__card')");
  await open("fail");
  await js("$('#parents-btn').click()");
  await solve();
  await js("$('.pcard__iconbtn[aria-label=\"Clear watch history\"]').click()");
  await checkCue(".pdash__navitem.active .pdash__navico", "mascot-tilt");
  await check("clear history preserves usage", "!localStorage.getItem('bobotv.progress') && JSON.parse(localStorage.getItem('bobotv.usage')).usedMin===30");
  await js("$('[data-tab=Settings]').click();window.arc=$('.pbed__ring-arc').getAttribute('stroke-dashoffset');$('.ptime__btn').click()");
  await check("changing bedtime moves the clock ring", "arc!==$('.pbed__ring-arc').getAttribute('stroke-dashoffset')");
  await js("$('.bt-switch').click();$('.prefresh').click()");
  await check("reset restores the clock and switch", "arc===$('.pbed__ring-arc').getAttribute('stroke-dashoffset') && $('.bt-switch.is-on')");
  await js("$('.bt-switch').click();$('.psave').click()");
  await check("rejected save is marked pending", "$('.parent__limits .parent__status').textContent.includes('Sync failed') && localStorage.getItem('bobotv.pendingHousehold')");
  await js("resume(23)");
  await check("disabled bedtime has no warning or lock", "!$('.alldone--night') && !$('#toast').innerText.includes('1 minute left')");
  await js("failSave=false;window.dispatchEvent(new Event('online'))");
  await check("reconnect retries local settings", "!remote.limits.bedtimeEnabled && !localStorage.getItem('bobotv.pendingHousehold')");
  await js("$('[data-tab=Channels]').click();$('.chremove').focus();active().click()");
  await check("channel removal keeps focus", "active().matches('.chremove')");
  await js("$('[data-tab=Blocked]').click();$('.parent__blocked button').focus();active().click()");
  await check("unblock keeps focus", "active().matches('.parent__blocked button')");
  await js("back()");
  await check("dashboard Back restores Parents after reload", "active().id==='parents-btn'");
  await open("fail");
  await js("$('#parents-btn').click()");
  await solve();
  await js("$('[data-tab=Settings]').click();$('.bt-switch').click();$('.psave').click()");
  await open("restart&late");
  await check("failed save retries on relaunch before enforcing server data", "!remote.limits.bedtimeEnabled && active().matches('.tile') && !localStorage.getItem('bobotv.pendingHousehold')");
  await open();
  await press("ArrowRight");
  await js("window.selected=active().dataset.videoId");
  await press("Enter");
  await check("player opens", "$('#player:not(.hidden)')");
  await js("back()");
  await check("player Back restores the same card", "active().dataset.videoId===selected");
  await js("$('#channels-btn').click()");
  await sleep(40);
  await press("ArrowRight");
  await press("Enter");
  await press("ArrowRight");
  await js("window.gridSelection=active().dataset.videoId");
  await press("Enter");
  await js("back()");
  await check("channel player returns to the selected video", "active().closest('#browse') && active().dataset.videoId===gridSelection");
  await js("back()");
  await sleep(40);
  await check("channel grid Back restores the channel", "active().dataset.channelId==='B'");
  await check("picker Back returns Home", "back() && active().id==='channels-btn'");
  await js("back()");
  await sleep(2100);
  await check("Back expires after two seconds", "back() && !exits");
  await check("double Back at Home exits", "back() && exits===1");
  await playbackTests();
  await continueRemoveTests();
  await navigationTests();
  await channelBatchTests();
  await artTests();
  await motionTests();
  await remoteEdgeTests();
  await mobileParentsTests();
  await mobileScreensTests();
  console.log(checks+" TV checks passed");
}
try { await run(); }
finally {
  if (child.exitCode === null) await call("close").catch(() => {});
  child.stdin.end();
  server.close();
}
