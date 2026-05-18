import test from "node:test";
import assert from "node:assert/strict";

import { createApiServer } from "../src/server.js";

async function withServer(t) {
  const server = createApiServer({ adapterMode: "mock" });
  await server.listen(0);
  t.after(async () => {
    await server.close();
  });

  const address = server.address();
  return `http://127.0.0.1:${address.port}`;
}

test("API exposes health and connection configuration endpoints", async (t) => {
  const baseUrl = await withServer(t);

  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, adapter: "mock" });

  const connection = await fetch(`${baseUrl}/api/connection`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      endpoint: "http://127.0.0.1:9000",
      region: "us-east-1",
      accessKeyId: "key",
      secretAccessKey: "secret",
      bucket: "vectors",
      index: "documents",
    }),
  });

  assert.equal(connection.status, 200);
  const body = await connection.json();
  assert.equal(body.endpoint, "http://127.0.0.1:9000");
  assert.equal(body.provider, "s3-vector-compatible");
  assert.equal(body.secretAccessKey, undefined);
});

test("API defaults to the real S3 Vectors adapter and requires a connection", async (t) => {
  const server = createApiServer();
  await server.listen(0);
  t.after(async () => {
    await server.close();
  });

  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, adapter: "s3vectors" });

  const indexes = await fetch(`${baseUrl}/api/indexes`);
  assert.equal(indexes.status, 400);
  assert.equal((await indexes.json()).error.code, "VALIDATION_ERROR");
});

test("API surfaces non-500 SDK service errors without leaking secrets", async (t) => {
  const server = createApiServer({
    adapterMode: "s3vectors",
    adapterFactory: (config) => ({
      async listIndexes() {
        const error = new Error(`service rejected ${config.accessKeyId} and ${config.secretAccessKey}`);
        error.name = "AccessDeniedException";
        error.$metadata = { httpStatusCode: 403 };
        throw error;
      },
    }),
  });
  await server.listen(0);
  t.after(async () => {
    await server.close();
  });

  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  await jsonFetch(`${baseUrl}/api/connection`, {
    method: "PUT",
    body: {
      endpoint: "http://127.0.0.1:9000",
      region: "us-east-1",
      accessKeyId: "AKIA_TEST_ACCESS",
      secretAccessKey: "TEST_SECRET_VALUE",
      bucket: "vectors",
      index: "documents",
    },
  });

  const response = await fetch(`${baseUrl}/api/indexes`);
  assert.notEqual(response.status, 200);
  const body = await response.json();
  assert.equal(response.status, 403);
  assert.equal(body.error.code, "AccessDeniedException");
  assert.match(body.error.message, /\[redacted\]/);
  assert.equal(JSON.stringify(body).includes("AKIA_TEST_ACCESS"), false);
  assert.equal(JSON.stringify(body).includes("TEST_SECRET_VALUE"), false);
});

test("API supports mock list, insert, and query flow", async (t) => {
  const baseUrl = await withServer(t);

  const indexes = await fetch(`${baseUrl}/api/indexes`);
  assert.equal(indexes.status, 200);
  assert.ok((await indexes.json()).items.length >= 1);

  const insert = await fetch(`${baseUrl}/api/vectors`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      index: "documents",
      key: "doc-api",
      vector: [0.4, 0.4, 0.8],
      metadata: { title: "Inserted through API" },
    }),
  });
  assert.equal(insert.status, 201);

  const vectors = await fetch(`${baseUrl}/api/vectors?index=documents`);
  const vectorBody = await vectors.json();
  assert.ok(vectorBody.items.some((item) => item.key === "doc-api"));

  const query = await fetch(`${baseUrl}/api/query`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      index: "documents",
      vector: [0.4, 0.4, 0.8],
      topK: 3,
    }),
  });

  assert.equal(query.status, 200);
  const queryBody = await query.json();
  assert.ok(queryBody.matches.length > 0);
  assert.ok(queryBody.matches.some((match) => match.key === "doc-api"));
});

test("API exposes overview totals", async (t) => {
  const baseUrl = await withServer(t);

  const overview = await jsonFetch(`${baseUrl}/api/overview`);
  assert.equal(overview.status, 200);
  assert.equal(overview.body.bucketCount, 2);
  assert.equal(overview.body.indexCount, 2);
  assert.equal(overview.body.vectorCount, 3);
});

test("API query supports metadata filters and metadata response shaping", async (t) => {
  const baseUrl = await withServer(t);

  await jsonFetch(`${baseUrl}/api/vectors`, {
    method: "POST",
    body: {
      index: "documents",
      key: "doc-filtered",
      vector: [0.9, 0.1, 0.1],
      metadata: { category: "guide", public: true, rank: 1 },
    },
  });

  const filtered = await jsonFetch(`${baseUrl}/api/query`, {
    method: "POST",
    body: {
      index: "documents",
      vector: [0.9, 0.1, 0.1],
      topK: 5,
      filter: { category: "guide", public: true, rank: 1 },
      includeMetadata: false,
    },
  });

  assert.equal(filtered.status, 200);
  assert.deepEqual(
    filtered.body.matches.map((match) => match.key),
    ["doc-filtered"],
  );
  assert.equal("metadata" in filtered.body.matches[0], false);

  const invalid = await jsonFetch(`${baseUrl}/api/query`, {
    method: "POST",
    body: {
      index: "documents",
      vector: [0.9, 0.1, 0.1],
      filter: { $and: "guide" },
    },
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, "VALIDATION_ERROR");
});

test("API returns validation errors as JSON", async (t) => {
  const baseUrl = await withServer(t);

  const response = await fetch(`${baseUrl}/api/vectors`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ index: "documents", key: "missing-vector" }),
  });

  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.error.code, "VALIDATION_ERROR");
  assert.match(body.error.message, /vector/i);
});

test("API exposes deterministic mock routes for S3 Vector operation families", async (t) => {
  const baseUrl = await withServer(t);

  const createBucket = await jsonFetch(`${baseUrl}/api/vector-buckets`, {
    method: "POST",
    body: { bucket: "archive" },
  });
  assert.equal(createBucket.status, 201);
  assert.equal(createBucket.body.name, "archive");

  const getBucket = await jsonFetch(`${baseUrl}/api/vector-buckets/archive`);
  assert.equal(getBucket.status, 200);
  assert.equal(getBucket.body.name, "archive");

  const createIndex = await jsonFetch(`${baseUrl}/api/indexes`, {
    method: "POST",
    body: { index: "archive-index", bucket: "archive", dimension: 3 },
  });
  assert.equal(createIndex.status, 201);
  assert.equal(createIndex.body.name, "archive-index");
  assert.equal(createIndex.body.dimension, 3);

  const getIndex = await jsonFetch(`${baseUrl}/api/indexes/archive-index`);
  assert.equal(getIndex.status, 200);
  assert.equal(getIndex.body.bucket, "archive");

  const putVector = await jsonFetch(`${baseUrl}/api/vectors`, {
    method: "POST",
    body: {
      index: "archive-index",
      key: "archive-1",
      vector: [0.1, 0.2, 0.3],
      metadata: { title: "Archived" },
    },
  });
  assert.equal(putVector.status, 201);

  const getVector = await jsonFetch(`${baseUrl}/api/vectors/archive-1?index=archive-index`);
  assert.equal(getVector.status, 200);
  assert.equal(getVector.body.key, "archive-1");

  const putPolicy = await jsonFetch(`${baseUrl}/api/policy`, {
    method: "PUT",
    body: { bucket: "archive", policy: { allow: ["read"] } },
  });
  assert.equal(putPolicy.status, 200);

  const getPolicy = await jsonFetch(`${baseUrl}/api/policy?bucket=archive`);
  assert.equal(getPolicy.status, 200);
  assert.deepEqual(getPolicy.body.policy, { allow: ["read"] });

  const tag = await jsonFetch(`${baseUrl}/api/tags`, {
    method: "POST",
    body: { resource: "archive", tags: { env: "local" } },
  });
  assert.equal(tag.status, 200);
  assert.deepEqual(tag.body.tags, { env: "local" });

  const tags = await jsonFetch(`${baseUrl}/api/tags?resource=archive`);
  assert.equal(tags.status, 200);
  assert.deepEqual(tags.body.tags, { env: "local" });

  const untag = await jsonFetch(`${baseUrl}/api/tags`, {
    method: "DELETE",
    body: { resource: "archive", tagKeys: ["env"] },
  });
  assert.equal(untag.status, 200);
  assert.deepEqual(untag.body.tags, {});

  const deleteVector = await jsonFetch(`${baseUrl}/api/vectors/archive-1?index=archive-index`, {
    method: "DELETE",
  });
  assert.equal(deleteVector.status, 200);

  const deletePolicy = await jsonFetch(`${baseUrl}/api/policy?bucket=archive`, {
    method: "DELETE",
  });
  assert.equal(deletePolicy.status, 200);

  const deleteIndex = await jsonFetch(`${baseUrl}/api/indexes/archive-index`, {
    method: "DELETE",
  });
  assert.equal(deleteIndex.status, 200);

  const deleteBucket = await jsonFetch(`${baseUrl}/api/vector-buckets/archive`, {
    method: "DELETE",
  });
  assert.equal(deleteBucket.status, 200);
});

test("API supports vector detail and delete flow", async (t) => {
  const baseUrl = await withServer(t);

  await jsonFetch(`${baseUrl}/api/vectors`, {
    method: "POST",
    body: {
      index: "documents",
      key: "doc-detail",
      vector: [0.3, 0.3, 0.9],
      metadata: { category: "detail" },
    },
  });

  const detail = await jsonFetch(`${baseUrl}/api/vectors/doc-detail?index=documents`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.key, "doc-detail");

  const deleted = await jsonFetch(`${baseUrl}/api/vectors/doc-detail?index=documents`, {
    method: "DELETE",
  });
  assert.equal(deleted.status, 200);

  const vectors = await jsonFetch(`${baseUrl}/api/vectors?index=documents`);
  assert.equal(vectors.body.items.some((item) => item.key === "doc-detail"), false);
});

test("API rejects vectors that do not match the target index dimension", async (t) => {
  const baseUrl = await withServer(t);

  await jsonFetch(`${baseUrl}/api/indexes`, {
    method: "POST",
    body: { index: "short-index", bucket: "vectors", dimension: 2 },
  });

  const response = await jsonFetch(`${baseUrl}/api/vectors`, {
    method: "POST",
    body: {
      index: "short-index",
      key: "too-long",
      vector: [0.1, 0.2, 0.3],
    },
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, "VALIDATION_ERROR");
  assert.match(response.body.error.message, /dimension must be 2/i);
});

async function jsonFetch(url, { method = "GET", body } = {}) {
  const response = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  return {
    status: response.status,
    body: await response.json(),
  };
}
