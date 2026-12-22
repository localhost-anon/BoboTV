import { test } from "node:test";
import assert from "node:assert/strict";
import { createHousehold } from "../js/household.js";
import { readState, saveConfig, hideChannel, writeState } from "../js/store.js";

function fixture() {
  const data = new Map();
  const storage = {
    getItem: k => data.get(k) || null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k)
  };
  const initial = { added: [{id:"x",name:"X"}], hidden: [], blockedVideos: [], limits: {budgetMin:180} };
  writeState(storage, initial);
  return { storage, initial };
}

test("failed settings survive restart and merge with other household edits on retry", async () => {
  const {storage, initial} = fixture();
  const session = createHousehold(storage, async () => initial, async () => false);
  const limits = {budgetMin:45, bedtimeEnabled:false};
  saveConfig(storage, limits);
  assert.equal(await session.persist(), false);
  let uploaded;
  const later = createHousehold(storage, async () => ({...initial, hidden:["x"]}),
    async data => { uploaded = data; return true; });
  assert.equal(later.pending(), true);
  assert.equal(await later.reconcile(), true);
  assert.deepEqual(uploaded, {...initial, limits, hidden:["x"]});
  assert.equal(later.pending(), false);
});

test("a GET that finishes during a local edit cannot undo it", async () => {
  const {storage, initial} = fixture();
  let resolve;
  const delayed = new Promise(r => { resolve = r; });
  const session = createHousehold(storage, () => delayed, async () => true);
  const sync = session.reconcile();
  await Promise.resolve();
  hideChannel(storage, "x");
  await session.persist();
  resolve(initial);
  await sync;
  assert.deepEqual(readState(storage).hidden, ["x"]);
});

test("serialized saves retain the pending marker if the last request fails", async () => {
  const {storage, initial} = fixture();
  const sent = [];
  const session = createHousehold(storage, async () => initial, async data => {
    sent.push(data.limits.budgetMin);
    return sent.length === 1;
  });
  saveConfig(storage,{budgetMin:45});
  const first = session.persist();
  saveConfig(storage,{budgetMin:30});
  const second = session.persist();
  assert.equal(await first, true);
  assert.equal(await second, false);
  assert.deepEqual(sent,[45,30]);
  assert.equal(session.pending(),true);
});
