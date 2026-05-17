import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("web UI exposes the MVP connection and vector operation affordances", async () => {
  const html = await readFile(new URL("../src/web/index.html", import.meta.url), "utf8");

  assert.match(html, /S3 Vector Client/i);
  assert.match(html, /endpoint/i);
  assert.match(html, /port/i);
  assert.match(html, /access key/i);
  assert.match(html, /secret/i);
  assert.match(html, /bucket/i);
  assert.match(html, /bucket search/i);
  assert.match(html, /create bucket/i);
  assert.match(html, /index/i);
  assert.match(html, /index search/i);
  assert.match(html, /create index/i);
  assert.match(html, /dimension/i);
  assert.match(html, /list/i);
  assert.match(html, /insert/i);
  assert.match(html, /query/i);
  assert.match(html, /results/i);
});

test("web UI exposes P0 overview, resource tree, detail, delete, and query filter affordances", async () => {
  const html = await readFile(new URL("../src/web/index.html", import.meta.url), "utf8");

  assert.match(html, /Overview/i);
  assert.match(html, /Resource Tree/i);
  assert.match(html, /bucket count/i);
  assert.match(html, /index count/i);
  assert.match(html, /vector count/i);
  assert.match(html, /Vector Detail/i);
  assert.match(html, /Get vector/i);
  assert.match(html, /Delete vector/i);
  assert.match(html, /include metadata/i);
  assert.match(html, /filter JSON/i);
  assert.match(html, /applySelectedIndex/i);
  assert.match(html, /applySelectedIndexToForms/i);
});

test("web UI is not a raw placeholder page", async () => {
  const html = await readFile(new URL("../src/web/index.html", import.meta.url), "utf8");

  assert.doesNotMatch(html, /todo/i);
  assert.doesNotMatch(html, /lorem ipsum/i);
  assert.doesNotMatch(html, /placeholder/i);
  assert.match(html, /<main\b/i);
  assert.match(html, /<form\b/i);
  assert.match(html, /stylesheet|<style\b/i);
});
