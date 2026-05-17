import test from "node:test";
import assert from "node:assert/strict";

import { applySelectedIndexToForms } from "../src/web/form-sync.js";

test("applySelectedIndexToForms synchronizes bucket, index, and dimension controls", () => {
  const forms = [
    formWith({ bucket: "old-bucket", index: "old-index" }),
    formWith({ bucket: "old-bucket", index: "old-index", dimension: "2" }),
    formWith({ index: "old-index" }),
    formWith({ dimension: "2" }),
  ];

  applySelectedIndexToForms({ bucket: "vectors", name: "documents", dimension: 3 }, forms);

  assert.deepEqual(forms.map((form) => valuesOf(form)), [
    { bucket: "vectors", index: "documents" },
    { bucket: "vectors", index: "documents", dimension: 3 },
    { index: "documents" },
    { dimension: 3 },
  ]);
});

function formWith(fields) {
  return {
    elements: Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, { value }])),
  };
}

function valuesOf(form) {
  return Object.fromEntries(Object.entries(form.elements).map(([key, field]) => [key, field.value]));
}
