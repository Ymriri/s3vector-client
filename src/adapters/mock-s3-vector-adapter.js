import { ValidationError } from "../config.js";

const seedVectors = {
  documents: [
    {
      key: "doc-intro",
      vector: [0.9, 0.1, 0.1],
      metadata: { title: "Getting started", bucket: "vectors" },
    },
    {
      key: "doc-api",
      vector: [0.2, 0.8, 0.2],
      metadata: { title: "API reference", bucket: "vectors" },
    },
  ],
  tickets: [
    {
      key: "ticket-1001",
      vector: [0.1, 0.7, 0.7],
      metadata: { title: "Billing export issue", bucket: "support" },
    },
  ],
};

const mockCreatedAt = "2026-05-17T00:00:00.000Z";

export function createMockS3VectorAdapter() {
  const buckets = new Map([
    ["vectors", { name: "vectors", createdAt: mockCreatedAt }],
    ["support", { name: "support", createdAt: mockCreatedAt }],
  ]);
  const indexes = new Map([
    ["documents", { name: "documents", bucket: "vectors", dimension: 3, metric: "cosine" }],
    ["tickets", { name: "tickets", bucket: "support", dimension: 3, metric: "cosine" }],
  ]);
  const vectors = new Map(
    Object.entries(seedVectors).map(([index, items]) => [
      index,
      new Map(items.map((item) => [item.key, clone(item)])),
    ]),
  );
  const policies = new Map();
  const tags = new Map();

  return {
    async listVectorBuckets() {
      return Array.from(buckets.values()).map(clone);
    },

    async createVectorBucket({ bucket }) {
      assertName(bucket, "bucket");
      const item = { name: bucket, createdAt: mockCreatedAt };
      buckets.set(bucket, item);
      return clone(item);
    },

    async getVectorBucket({ bucket }) {
      assertName(bucket, "bucket");
      return clone(requireMapItem(buckets, bucket, "bucket"));
    },

    async deleteVectorBucket({ bucket }) {
      assertName(bucket, "bucket");
      buckets.delete(bucket);
      return { deleted: true };
    },

    async listIndexes() {
      return Array.from(indexes.values()).map(clone);
    },

    async createIndex({ index, bucket = "vectors", dimension = 3, metric = "cosine" }) {
      assertName(index, "index");
      if (!buckets.has(bucket)) {
        await this.createVectorBucket({ bucket });
      }
      const item = { name: index, bucket, dimension, metric };
      indexes.set(index, item);
      if (!vectors.has(index)) {
        vectors.set(index, new Map());
      }
      return clone(item);
    },

    async getIndex({ index }) {
      assertName(index, "index");
      return clone(requireMapItem(indexes, index, "index"));
    },

    async deleteIndex({ index }) {
      assertName(index, "index");
      indexes.delete(index);
      vectors.delete(index);
      return { deleted: true };
    },

    async listVectors({ index }) {
      return Array.from(requireVectorMap(vectors, index).values()).map(clone);
    },

    async getVector({ index, key }) {
      assertName(key, "key");
      return clone(requireMapItem(requireVectorMap(vectors, index), key, "vector"));
    },

    async putVector({ index, key, vector, metadata = {} }) {
      assertName(key, "key");
      assertVector(vector);
      assertVectorDimension(indexes, index, vector);
      const target = requireVectorMap(vectors, index);
      const item = { key, vector: vector.map(Number), metadata };
      target.set(key, clone(item));
      return clone(item);
    },

    async deleteVector({ index, key }) {
      assertName(key, "key");
      requireVectorMap(vectors, index).delete(key);
      return { deleted: true };
    },

    async queryVectors({ index, vector, topK = 3, filter, includeMetadata = true }) {
      assertVector(vector);
      assertVectorDimension(indexes, index, vector);
      assertQueryFilter(filter);
      const limit = Math.max(1, Number.parseInt(topK, 10) || 3);
      const matches = Array.from(requireVectorMap(vectors, index).values())
        .filter((item) => metadataMatches(item.metadata, filter))
        .map((item) => buildQueryMatch(item, vector, includeMetadata))
        .sort((left, right) => right.score - left.score)
        .slice(0, limit);

      return { matches };
    },

    async getPolicy({ bucket }) {
      assertName(bucket, "bucket");
      return { bucket, policy: policies.get(bucket) ?? null };
    },

    async putPolicy({ bucket, policy }) {
      assertName(bucket, "bucket");
      const normalized = policy ?? {};
      policies.set(bucket, normalized);
      return { bucket, policy: clone(normalized) };
    },

    async deletePolicy({ bucket }) {
      assertName(bucket, "bucket");
      policies.delete(bucket);
      return { deleted: true };
    },

    async listTags({ resource }) {
      assertName(resource, "resource");
      return { resource, tags: clone(tags.get(resource) ?? {}) };
    },

    async tagResource({ resource, tags: nextTags }) {
      assertName(resource, "resource");
      if (!nextTags || typeof nextTags !== "object" || Array.isArray(nextTags)) {
        throw new ValidationError("tags must be an object");
      }
      const merged = { ...(tags.get(resource) ?? {}), ...nextTags };
      tags.set(resource, merged);
      return { resource, tags: clone(merged) };
    },

    async untagResource({ resource, tagKeys = [] }) {
      assertName(resource, "resource");
      const current = { ...(tags.get(resource) ?? {}) };
      for (const key of tagKeys) {
        delete current[key];
      }
      tags.set(resource, current);
      return { resource, tags: clone(current) };
    },
  };
}

function requireVectorMap(vectors, index) {
  assertName(index, "index");
  return requireMapItem(vectors, index, "index");
}

function requireMapItem(map, key, label) {
  const item = map.get(key);
  if (!item) {
    throw new ValidationError(`unknown ${label}: ${key}`);
  }
  return item;
}

function assertName(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError(`${label} is required`);
  }
}

function assertVector(vector) {
  if (!Array.isArray(vector) || vector.length === 0 || vector.some((value) => !Number.isFinite(value))) {
    throw new ValidationError("vector must be an array of numbers");
  }
}

function assertVectorDimension(indexes, index, vector) {
  const config = requireMapItem(indexes, index, "index");
  if (vector.length !== config.dimension) {
    throw new ValidationError(`vector dimension must be ${config.dimension}`);
  }
}

function assertQueryFilter(filter) {
  if (filter === undefined) {
    return;
  }
  if (!isPlainObject(filter)) {
    throw new ValidationError("filter must be an object with scalar equality values");
  }
  for (const [key, value] of Object.entries(filter)) {
    if (key.startsWith("$") || !isScalarFilterValue(value)) {
      throw new ValidationError("filter only supports scalar metadata equality");
    }
  }
}

function metadataMatches(metadata = {}, filter) {
  if (filter === undefined) {
    return true;
  }
  return Object.entries(filter).every(([key, value]) => metadata[key] === value);
}

function buildQueryMatch(item, queryVector, includeMetadata) {
  const match = {
    key: item.key,
    score: cosineSimilarity(queryVector, item.vector),
  };
  if (includeMetadata !== false) {
    match.metadata = clone(item.metadata);
  }
  return match;
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function isScalarFilterValue(value) {
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

function cosineSimilarity(left, right) {
  const dot = left.reduce((sum, value, index) => sum + value * (right[index] ?? 0), 0);
  const leftNorm = Math.sqrt(left.reduce((sum, value) => sum + value * value, 0));
  const rightNorm = Math.sqrt(right.reduce((sum, value) => sum + value * value, 0));
  if (leftNorm === 0 || rightNorm === 0) {
    return 0;
  }
  return Number((dot / (leftNorm * rightNorm)).toFixed(6));
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
