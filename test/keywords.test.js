import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const server = require("../api/_keywords.cjs");

const CASES = [
  ["The Ghost Song", true], ["ghosts and ghouls", true], ["A ghostly night", true],
  ["Ghostwriter tips", false], ["Nintendo Switch fun", false], ["Witches' brew", true],
  ["so witchy", true], ["Peppa Pig Halloween", false], ["भूतों की कहानी", true],
  ["भूत", true], ["Chudail ki kahani", true], ["SCARY stories!", true],
  ["Zombie-dance party", true], ["Bluey: sleepytime", false], ["Monsters, Inc. song", true]
];

test("keywords match whole words, plurals and Devanagari endings, not parts of words", () => {
  const re = server.compile(server.DEFAULT_KEYWORDS);
  for (const [text, want] of CASES) assert.equal(server.matches(re, text), want, text);
});

test("a phrase matches only as a phrase", () => {
  const re = server.compile(["big bad wolf"]);
  assert.equal(server.matches(re, "The big, bad wolf returns"), true);
  assert.equal(server.matches(re, "A big wolf and a bad cat"), false);
});

test("cleanKeywords lowercases, trims, drops duplicates and bad values, and caps the list", () => {
  assert.deepEqual(server.cleanKeywords([" Ghost ", "ghost", "Big Bad Wolf!", 5, ""]), ["ghost", "big bad wolf"]);
  assert.equal(server.cleanKeywords("ghost"), null);
  assert.equal(server.cleanKeywords(Array.from({ length: 80 }, (_, i) => "w" + i)).length, 50);
  assert.equal(server.compile([]), null, "an empty list matches nothing");
  assert.equal(server.matches(null, "ghost"), false);
});

test("the client copy (js/keywords.js) gives the same answers as the server", async () => {
  const client = await import("../js/keywords.js");
  assert.deepEqual(client.DEFAULT_KEYWORDS, server.DEFAULT_KEYWORDS);
  const a = server.compile(server.DEFAULT_KEYWORDS);
  const b = client.compile(client.DEFAULT_KEYWORDS);
  for (const [text] of CASES) assert.equal(client.matches(b, text), server.matches(a, text), text);
  assert.deepEqual(client.cleanKeywords([" Ghost ", "ghost", 5]), server.cleanKeywords([" Ghost ", "ghost", 5]));
});
