import test from "node:test";
import assert from "node:assert/strict";

import { parseConnectionConfig } from "../src/config.js";

test("parses an internal S3 Vector-compatible endpoint without hardcoding AWS", () => {
  const config = parseConnectionConfig({
    endpoint: "http://10.0.0.12:9000",
    region: "us-east-1",
    accessKeyId: "internal-access-key",
    secretAccessKey: "internal-secret",
    bucket: "vectors",
    index: "documents",
  });

  assert.equal(config.endpoint, "http://10.0.0.12:9000");
  assert.equal(config.provider, "s3-vector-compatible");
  assert.equal(config.region, "us-east-1");
  assert.equal(config.bucket, "vectors");
  assert.equal(config.index, "documents");
});

test("rejects missing endpoint because the internal address and port must be explicit", () => {
  assert.throws(
    () =>
      parseConnectionConfig({
        region: "us-east-1",
        accessKeyId: "key",
        secretAccessKey: "secret",
        bucket: "vectors",
        index: "documents",
      }),
    /endpoint/i,
  );
});

test("rejects endpoints without a concrete port for the MVP connection form", () => {
  assert.throws(
    () =>
      parseConnectionConfig({
        endpoint: "https://vectors.internal.example.com",
        region: "us-east-1",
        accessKeyId: "key",
        secretAccessKey: "secret",
        bucket: "vectors",
        index: "documents",
      }),
    /port/i,
  );
});
