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
  assert.match(html, /bucket operations/i);
  assert.match(html, /create bucket/i);
  assert.match(html, /index/i);
  assert.match(html, /index operations/i);
  assert.match(html, /create index/i);
  assert.match(html, /dimension/i);
  assert.match(html, /list/i);
  assert.match(html, /insert/i);
  assert.match(html, /query/i);
  assert.match(html, /results/i);
});

test("web UI exposes P0 overview, detail, delete, and query filter affordances", async () => {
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

test("web UI keeps stable DOM anchors for hash-routed task panels", async () => {
  const html = await readFile(new URL("../src/web/index.html", import.meta.url), "utf8");

  for (const id of [
    "connection-form",
    "bucket-form",
    "index-form",
    "list-form",
    "insert-form",
    "detail-form",
    "query-form",
    "overview",
    "status",
    "results",
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }

  assert.match(html, /#\/login/i);
  assert.match(html, /#\/console\/overview/i);
  assert.match(html, /#\/console\/query/i);
  assert.match(html, /data-task-panel="query"/i);
  assert.match(html, /data-task-link="query"/i);
  assert.match(html, /hashchange/i);
});

test("web UI exposes structured result rendering with raw JSON fallback", async () => {
  const html = await readFile(new URL("../src/web/index.html", import.meta.url), "utf8");

  assert.match(html, /function renderResult/i);
  assert.match(html, /body\?\.items/i);
  assert.match(html, /body\?\.matches/i);
  assert.match(html, /body && body\.error/i);
  assert.match(html, /function renderTable/i);
  assert.match(html, /function renderDetails/i);
  assert.match(html, /<pre id="results">\{\}<\/pre>/i);
  assert.match(html, /JSON\.stringify\(body, null, 2\)/i);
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
