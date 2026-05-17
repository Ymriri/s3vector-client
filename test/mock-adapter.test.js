import test from "node:test";
import assert from "node:assert/strict";

import { createMockS3VectorAdapter } from "../src/adapters/mock-s3-vector-adapter.js";

test("mock adapter lists vector indexes and seeded vectors", async () => {
  const adapter = createMockS3VectorAdapter();

  const indexes = await adapter.listIndexes();
  assert.deepEqual(
    indexes.map((index) => index.name),
    ["documents", "tickets"],
  );

  const vectors = await adapter.listVectors({ index: "documents" });
  assert.ok(vectors.length >= 2);
  assert.match(vectors[0].key, /^doc-/);
});

test("mock adapter inserts a vector and returns it from list results", async () => {
  const adapter = createMockS3VectorAdapter();

  await adapter.putVector({
    index: "documents",
    key: "doc-new",
    vector: [0.12, 0.2, 0.9],
    metadata: { title: "New vector" },
  });

  const vectors = await adapter.listVectors({ index: "documents" });
  const inserted = vectors.find((vector) => vector.key === "doc-new");

  assert.deepEqual(inserted, {
    key: "doc-new",
    vector: [0.12, 0.2, 0.9],
    metadata: { title: "New vector" },
  });
});

test("mock adapter queries vectors by similarity and returns scored matches", async () => {
  const adapter = createMockS3VectorAdapter();

  const result = await adapter.queryVectors({
    index: "documents",
    vector: [0.9, 0.1, 0.1],
    topK: 2,
  });

  assert.equal(result.matches.length, 2);
  assert.ok(result.matches[0].score >= result.matches[1].score);
  assert.ok(result.matches[0].key);
  assert.equal(typeof result.matches[0].score, "number");
  assert.ok(result.matches[0].metadata);
});

test("mock adapter filters query matches by metadata scalar equality", async () => {
  const adapter = createMockS3VectorAdapter();

  await adapter.putVector({
    index: "documents",
    key: "doc-filter",
    vector: [0.85, 0.1, 0.1],
    metadata: { title: "Filtered vector", category: "guide", public: true, rank: 1 },
  });

  const result = await adapter.queryVectors({
    index: "documents",
    vector: [0.9, 0.1, 0.1],
    filter: { category: "guide", public: true, rank: 1 },
    topK: 5,
  });

  assert.deepEqual(
    result.matches.map((match) => match.key),
    ["doc-filter"],
  );
});

test("mock adapter can omit metadata from query matches", async () => {
  const adapter = createMockS3VectorAdapter();

  const result = await adapter.queryVectors({
    index: "documents",
    vector: [0.9, 0.1, 0.1],
    includeMetadata: false,
  });

  assert.ok(result.matches.length > 0);
  assert.equal("metadata" in result.matches[0], false);
});

test("mock adapter rejects invalid query filters", async () => {
  const adapter = createMockS3VectorAdapter();
  const invalidFilters = [
    ["array", []],
    ["nested object", { category: { eq: "guide" } }],
    ["operator", { $and: "guide" }],
    ["string", "category=guide"],
  ];

  for (const [label, filter] of invalidFilters) {
    await assert.rejects(
      () =>
        adapter.queryVectors({
          index: "documents",
          vector: [0.9, 0.1, 0.1],
          filter,
        }),
      {
        code: "VALIDATION_ERROR",
      },
      label,
    );
  }
});

test("mock adapter rejects vectors that do not match index dimension", async () => {
  const adapter = createMockS3VectorAdapter();

  await adapter.createIndex({ index: "two-dimensional", bucket: "vectors", dimension: 2 });

  await assert.rejects(
    () =>
      adapter.putVector({
        index: "two-dimensional",
        key: "wrong-dimension",
        vector: [0.1, 0.2, 0.3],
      }),
    /dimension must be 2/i,
  );
});
