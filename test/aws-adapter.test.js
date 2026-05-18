import test from "node:test";
import assert from "node:assert/strict";

import { createAwsS3VectorAdapter } from "../src/adapters/aws-s3-vector-adapter.js";

const config = {
  endpoint: "http://127.0.0.1:9000",
  region: "us-east-1",
  accessKeyId: "key",
  secretAccessKey: "secret",
  bucket: "vectors",
  index: "documents",
};

test("AWS adapter maps bucket, index, vector, and query operations to SDK commands", async () => {
  const client = fakeClient({
    ListVectorBucketsCommand: { vectorBuckets: [{ vectorBucketName: "vectors", vectorBucketArn: "arn:bucket" }] },
    CreateVectorBucketCommand: { vectorBucketArn: "arn:new-bucket" },
    GetVectorBucketCommand: { vectorBucket: { vectorBucketName: "vectors", vectorBucketArn: "arn:bucket" } },
    DeleteVectorBucketCommand: {},
    ListIndexesCommand: { indexes: [{ vectorBucketName: "vectors", indexName: "documents", indexArn: "arn:index" }] },
    CreateIndexCommand: { indexArn: "arn:new-index" },
    GetIndexCommand: { index: { vectorBucketName: "vectors", indexName: "documents", indexArn: "arn:index", dimension: 2, distanceMetric: "cosine", dataType: "float32" } },
    DeleteIndexCommand: {},
    ListVectorsCommand: { vectors: [{ key: "doc-1", data: { float32: [0.1, 0.2] }, metadata: { title: "One" } }] },
    GetVectorsCommand: { vectors: [{ key: "doc-1", data: { float32: [0.1, 0.2] }, metadata: { title: "One" } }] },
    PutVectorsCommand: {},
    DeleteVectorsCommand: {},
    QueryVectorsCommand: { distanceMetric: "cosine", vectors: [{ key: "doc-1", distance: 0.12, metadata: { title: "One" } }] },
    GetVectorBucketPolicyCommand: { policy: "{\"allow\":[\"read\"]}" },
    PutVectorBucketPolicyCommand: {},
    DeleteVectorBucketPolicyCommand: {},
    ListTagsForResourceCommand: { tags: { env: "test" } },
    TagResourceCommand: {},
    UntagResourceCommand: {},
  });
  const adapter = createAwsS3VectorAdapter(config, { client });

  assert.deepEqual(await adapter.listVectorBuckets(), [{ name: "vectors", arn: "arn:bucket", createdAt: undefined }]);
  assert.deepEqual(await adapter.createVectorBucket({ bucket: "new-bucket" }), { name: "new-bucket", arn: "arn:new-bucket" });
  assert.deepEqual(await adapter.getVectorBucket({ bucket: "vectors" }), { name: "vectors", arn: "arn:bucket", createdAt: undefined });
  assert.deepEqual(await adapter.deleteVectorBucket({ bucket: "old-bucket" }), { deleted: true });
  assert.deepEqual(await adapter.listIndexes(), [{
    name: "documents",
    bucket: "vectors",
    arn: "arn:index",
    createdAt: undefined,
    dimension: undefined,
    metric: undefined,
    dataType: undefined,
  }]);
  assert.deepEqual(await adapter.createIndex({ index: "new-index", bucket: "vectors", dimension: 2 }), {
    name: "new-index",
    bucket: "vectors",
    dimension: 2,
    metric: "cosine",
    arn: "arn:new-index",
  });
  assert.deepEqual(await adapter.getIndex({ index: "documents" }), {
    name: "documents",
    bucket: "vectors",
    arn: "arn:index",
    createdAt: undefined,
    dimension: 2,
    metric: "cosine",
    dataType: "float32",
  });
  assert.deepEqual(await adapter.deleteIndex({ index: "old-index" }), { deleted: true });
  assert.deepEqual(await adapter.listVectors({}), [{ key: "doc-1", vector: [0.1, 0.2], metadata: { title: "One" } }]);
  assert.deepEqual(await adapter.getVector({ key: "doc-1" }), { key: "doc-1", vector: [0.1, 0.2], metadata: { title: "One" } });
  assert.deepEqual(await adapter.putVector({ key: "doc-2", vector: [0.3, 0.4], metadata: { title: "Two" } }), {
    key: "doc-2",
    vector: [0.3, 0.4],
    metadata: { title: "Two" },
  });
  assert.deepEqual(await adapter.deleteVector({ key: "doc-2" }), { deleted: true });
  assert.deepEqual(await adapter.queryVectors({ vector: [0.1, 0.2], topK: 1 }), {
    distanceMetric: "cosine",
    matches: [{ key: "doc-1", distance: 0.12, score: 0.12, metadata: { title: "One" } }],
  });
  assert.deepEqual(await adapter.getPolicy({}), { bucket: "vectors", policy: { allow: ["read"] } });
  assert.deepEqual(await adapter.putPolicy({ policy: { allow: ["write"] } }), { bucket: "vectors", policy: { allow: ["write"] } });
  assert.deepEqual(await adapter.deletePolicy({}), { deleted: true });
  assert.deepEqual(await adapter.listTags({ resource: "arn:resource" }), { resource: "arn:resource", tags: { env: "test" } });
  assert.deepEqual(await adapter.tagResource({ resource: "arn:resource", tags: { env: "prod" } }), { resource: "arn:resource", tags: { env: "prod" } });
  assert.deepEqual(await adapter.untagResource({ resource: "arn:resource", tagKeys: ["env"] }), { resource: "arn:resource", tags: {} });

  assert.deepEqual(client.commands.map((entry) => entry.name), [
    "ListVectorBucketsCommand",
    "CreateVectorBucketCommand",
    "GetVectorBucketCommand",
    "DeleteVectorBucketCommand",
    "ListIndexesCommand",
    "CreateIndexCommand",
    "GetIndexCommand",
    "DeleteIndexCommand",
    "ListVectorsCommand",
    "GetVectorsCommand",
    "PutVectorsCommand",
    "DeleteVectorsCommand",
    "QueryVectorsCommand",
    "GetVectorBucketPolicyCommand",
    "PutVectorBucketPolicyCommand",
    "DeleteVectorBucketPolicyCommand",
    "ListTagsForResourceCommand",
    "TagResourceCommand",
    "UntagResourceCommand",
  ]);
  const query = client.commands.find((entry) => entry.name === "QueryVectorsCommand");
  assert.equal(query.input.vectorBucketName, "vectors");
  assert.equal(query.input.indexName, "documents");
  assert.deepEqual(query.input.queryVector, { float32: [0.1, 0.2] });
  const putPolicy = client.commands.find((entry) => entry.name === "PutVectorBucketPolicyCommand");
  assert.equal(putPolicy.input.policy, "{\"allow\":[\"write\"]}");
  const tag = client.commands.find((entry) => entry.name === "TagResourceCommand");
  assert.equal(tag.input.resourceArn, "arn:resource");
});

function fakeClient(responses) {
  return {
    commands: [],
    async send(command) {
      const name = command.constructor.name;
      this.commands.push({ name, input: command.input });
      if (!(name in responses)) {
        throw new Error(`unexpected command: ${name}`);
      }
      return responses[name];
    },
  };
}
