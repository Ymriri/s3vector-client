import {
  CreateIndexCommand,
  CreateVectorBucketCommand,
  DataType,
  DeleteIndexCommand,
  DeleteVectorBucketCommand,
  DeleteVectorBucketPolicyCommand,
  DeleteVectorsCommand,
  DistanceMetric,
  GetIndexCommand,
  GetVectorBucketCommand,
  GetVectorBucketPolicyCommand,
  GetVectorsCommand,
  ListIndexesCommand,
  ListTagsForResourceCommand,
  ListVectorBucketsCommand,
  ListVectorsCommand,
  PutVectorBucketPolicyCommand,
  PutVectorsCommand,
  QueryVectorsCommand,
  S3VectorsClient,
  TagResourceCommand,
  UntagResourceCommand,
} from "@aws-sdk/client-s3vectors";

import { ValidationError } from "../config.js";

export function createAwsS3VectorAdapter(config, options = {}) {
  const client = options.client ?? new S3VectorsClient({
    region: config.region,
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  const defaultBucket = config.bucket;
  const defaultIndex = config.index;

  return {
    async listVectorBuckets() {
      const buckets = await collectPages(
        (nextToken) => client.send(new ListVectorBucketsCommand({ nextToken })),
        "vectorBuckets",
      );
      return buckets.map(normalizeVectorBucket);
    },

    async createVectorBucket({ bucket }) {
      assertName(bucket, "bucket");
      const output = await client.send(new CreateVectorBucketCommand({ vectorBucketName: bucket }));
      return { name: bucket, arn: output.vectorBucketArn };
    },

    async getVectorBucket({ bucket }) {
      assertName(bucket, "bucket");
      const output = await client.send(new GetVectorBucketCommand({ vectorBucketName: bucket }));
      return normalizeVectorBucket(output.vectorBucket);
    },

    async deleteVectorBucket({ bucket }) {
      assertName(bucket, "bucket");
      await client.send(new DeleteVectorBucketCommand({ vectorBucketName: bucket }));
      return { deleted: true };
    },

    async listIndexes({ bucket } = {}) {
      const vectorBucketName = bucket || defaultBucket;
      assertName(vectorBucketName, "bucket");
      const indexes = await collectPages(
        (nextToken) => client.send(new ListIndexesCommand({ vectorBucketName, nextToken })),
        "indexes",
      );
      return indexes.map(normalizeIndex);
    },

    async createIndex({ index, bucket = defaultBucket, dimension = 3, metric = "cosine" }) {
      assertName(index, "index");
      assertName(bucket, "bucket");
      const output = await client.send(new CreateIndexCommand({
        vectorBucketName: bucket,
        indexName: index,
        dataType: DataType.FLOAT32,
        dimension: Number.parseInt(dimension, 10),
        distanceMetric: normalizeDistanceMetric(metric),
      }));
      return { name: index, bucket, dimension: Number.parseInt(dimension, 10), metric, arn: output.indexArn };
    },

    async getIndex({ index, bucket = defaultBucket }) {
      assertName(index, "index");
      assertName(bucket, "bucket");
      const output = await client.send(new GetIndexCommand({ vectorBucketName: bucket, indexName: index }));
      return normalizeIndex(output.index);
    },

    async deleteIndex({ index, bucket = defaultBucket }) {
      assertName(index, "index");
      assertName(bucket, "bucket");
      await client.send(new DeleteIndexCommand({ vectorBucketName: bucket, indexName: index }));
      return { deleted: true };
    },

    async listVectors({ index = defaultIndex, bucket = defaultBucket }) {
      assertName(index, "index");
      assertName(bucket, "bucket");
      const vectors = await collectPages(
        (nextToken) => client.send(new ListVectorsCommand({
          vectorBucketName: bucket,
          indexName: index,
          returnData: true,
          returnMetadata: true,
          nextToken,
        })),
        "vectors",
      );
      return vectors.map(normalizeVector);
    },

    async getVector({ index = defaultIndex, bucket = defaultBucket, key }) {
      assertName(index, "index");
      assertName(bucket, "bucket");
      assertName(key, "key");
      const output = await client.send(new GetVectorsCommand({
        vectorBucketName: bucket,
        indexName: index,
        keys: [key],
        returnData: true,
        returnMetadata: true,
      }));
      const vector = output.vectors?.[0];
      if (!vector) {
        throw new ValidationError(`unknown vector: ${key}`);
      }
      return normalizeVector(vector);
    },

    async putVector({ index = defaultIndex, bucket = defaultBucket, key, vector, metadata = {} }) {
      assertName(index, "index");
      assertName(bucket, "bucket");
      assertName(key, "key");
      assertVector(vector);
      await client.send(new PutVectorsCommand({
        vectorBucketName: bucket,
        indexName: index,
        vectors: [{ key, data: { float32: vector.map(Number) }, metadata }],
      }));
      return { key, vector: vector.map(Number), metadata };
    },

    async deleteVector({ index = defaultIndex, bucket = defaultBucket, key }) {
      assertName(index, "index");
      assertName(bucket, "bucket");
      assertName(key, "key");
      await client.send(new DeleteVectorsCommand({ vectorBucketName: bucket, indexName: index, keys: [key] }));
      return { deleted: true };
    },

    async queryVectors({ index = defaultIndex, bucket = defaultBucket, vector, topK = 3, filter, includeMetadata = true }) {
      assertName(index, "index");
      assertName(bucket, "bucket");
      assertVector(vector);
      const output = await client.send(new QueryVectorsCommand({
        vectorBucketName: bucket,
        indexName: index,
        topK: Math.max(1, Number.parseInt(topK, 10) || 3),
        queryVector: { float32: vector.map(Number) },
        filter,
        returnMetadata: includeMetadata !== false,
        returnDistance: true,
      }));
      return {
        distanceMetric: output.distanceMetric,
        matches: (output.vectors ?? []).map((match) => ({
          key: match.key,
          distance: match.distance,
          score: match.distance,
          ...(match.metadata === undefined ? {} : { metadata: match.metadata }),
        })),
      };
    },

    async getPolicy({ bucket = defaultBucket }) {
      assertName(bucket, "bucket");
      const output = await client.send(new GetVectorBucketPolicyCommand({ vectorBucketName: bucket }));
      return { bucket, policy: output.policy ? JSON.parse(output.policy) : null };
    },

    async putPolicy({ bucket = defaultBucket, policy }) {
      assertName(bucket, "bucket");
      const normalized = policy ?? {};
      await client.send(new PutVectorBucketPolicyCommand({
        vectorBucketName: bucket,
        policy: JSON.stringify(normalized),
      }));
      return { bucket, policy: normalized };
    },

    async deletePolicy({ bucket = defaultBucket }) {
      assertName(bucket, "bucket");
      await client.send(new DeleteVectorBucketPolicyCommand({ vectorBucketName: bucket }));
      return { deleted: true };
    },

    async listTags({ resource }) {
      const resourceArn = requireArn(resource);
      const output = await client.send(new ListTagsForResourceCommand({ resourceArn }));
      return { resource, tags: output.tags ?? {} };
    },

    async tagResource({ resource, tags }) {
      const resourceArn = requireArn(resource);
      if (!tags || typeof tags !== "object" || Array.isArray(tags)) {
        throw new ValidationError("tags must be an object");
      }
      await client.send(new TagResourceCommand({ resourceArn, tags }));
      return { resource, tags };
    },

    async untagResource({ resource, tagKeys = [] }) {
      const resourceArn = requireArn(resource);
      await client.send(new UntagResourceCommand({ resourceArn, tagKeys }));
      return { resource, tags: {} };
    },
  };
}

async function collectPages(sendPage, key) {
  const items = [];
  let nextToken;
  do {
    const page = await sendPage(nextToken);
    items.push(...(page[key] ?? []));
    nextToken = page.nextToken;
  } while (nextToken);
  return items;
}

function normalizeVectorBucket(bucket) {
  return {
    name: bucket?.vectorBucketName,
    arn: bucket?.vectorBucketArn,
    createdAt: bucket?.creationTime?.toISOString?.(),
  };
}

function normalizeIndex(index) {
  return {
    name: index?.indexName,
    bucket: index?.vectorBucketName,
    arn: index?.indexArn,
    createdAt: index?.creationTime?.toISOString?.(),
    dimension: index?.dimension,
    metric: index?.distanceMetric,
    dataType: index?.dataType,
  };
}

function normalizeVector(vector) {
  return {
    key: vector?.key,
    vector: vector?.data?.float32,
    metadata: vector?.metadata,
  };
}

function normalizeDistanceMetric(metric) {
  if (metric === DistanceMetric.EUCLIDEAN || metric === "euclidean") {
    return DistanceMetric.EUCLIDEAN;
  }
  return DistanceMetric.COSINE;
}

function requireArn(resource) {
  assertName(resource, "resource");
  if (!resource.startsWith("arn:")) {
    throw new ValidationError("resource must be an ARN for real S3 Vectors tag operations");
  }
  return resource;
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
