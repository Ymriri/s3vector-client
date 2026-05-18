import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

import { parseConnectionConfig, ValidationError } from "./config.js";
import { createAwsS3VectorAdapter } from "./adapters/aws-s3-vector-adapter.js";
import { createMockS3VectorAdapter } from "./adapters/mock-s3-vector-adapter.js";

const webRoot = fileURLToPath(new URL("./web", import.meta.url));

export function createApiServer({ adapterMode = "s3vectors", adapterFactory = createAwsS3VectorAdapter } = {}) {
  if (!["mock", "s3vectors"].includes(adapterMode)) {
    throw new Error(`unsupported adapter mode: ${adapterMode}`);
  }

  let adapter = adapterMode === "mock" ? createMockS3VectorAdapter() : null;
  let connectionConfig = null;

  const httpServer = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");

      if (url.pathname.startsWith("/api/")) {
        await routeApi({
          request,
          response,
          url,
          adapterMode,
          getAdapter: () => {
            if (!adapter) {
              throw new ValidationError("connection is required before running S3 Vector operations");
            }
            return adapter;
          },
          getConnection: () => connectionConfig,
          setConnection: (next) => {
            connectionConfig = next;
            if (adapterMode === "s3vectors") {
              adapter = adapterFactory(next);
            }
          },
        });
        return;
      }

      await serveStatic(request, response, url);
    } catch (error) {
      writeError(response, error, connectionConfig);
    }
  });

  return {
    listen(port, host = "127.0.0.1") {
      return new Promise((resolve, reject) => {
        httpServer.once("error", reject);
        httpServer.listen(port, host, () => {
          httpServer.off("error", reject);
          resolve();
        });
      });
    },
    close() {
      return new Promise((resolve, reject) => {
        httpServer.close((error) => (error ? reject(error) : resolve()));
      });
    },
    address() {
      return httpServer.address();
    },
  };
}

async function routeApi(context) {
  const { request, response, url, adapterMode, getAdapter, getConnection, setConnection } = context;
  const method = request.method ?? "GET";
  const path = url.pathname;

  if (method === "GET" && path === "/api/health") {
    writeJson(response, 200, { ok: true, adapter: adapterMode });
    return;
  }

  if (method === "PUT" && path === "/api/connection") {
    const config = parseConnectionConfig(await readJson(request));
    setConnection(config);
    const { secretAccessKey, ...safeConfig } = config;
    writeJson(response, 200, safeConfig);
    return;
  }

  if (method === "GET" && path === "/api/connection") {
    const config = getConnection();
    if (!config) {
      writeJson(response, 200, { connected: false });
      return;
    }
    const { secretAccessKey, ...safeConfig } = config;
    writeJson(response, 200, { connected: true, ...safeConfig });
    return;
  }

  if (method === "GET" && path === "/api/overview") {
    writeJson(response, 200, await getOverview(getAdapter()));
    return;
  }

  if (path === "/api/vector-buckets") {
    if (method === "GET") {
      writeJson(response, 200, { items: await getAdapter().listVectorBuckets() });
      return;
    }
    if (method === "POST") {
      writeJson(response, 201, await getAdapter().createVectorBucket(await readJson(request)));
      return;
    }
  }

  const bucketMatch = path.match(/^\/api\/vector-buckets\/([^/]+)$/);
  if (bucketMatch) {
    const bucket = decodeURIComponent(bucketMatch[1]);
    if (method === "GET") {
      writeJson(response, 200, await getAdapter().getVectorBucket({ bucket }));
      return;
    }
    if (method === "DELETE") {
      writeJson(response, 200, await getAdapter().deleteVectorBucket({ bucket }));
      return;
    }
  }

  if (path === "/api/indexes") {
    if (method === "GET") {
      writeJson(response, 200, { items: await getAdapter().listIndexes({ bucket: url.searchParams.get("bucket") || undefined }) });
      return;
    }
    if (method === "POST") {
      writeJson(response, 201, await getAdapter().createIndex(await readJson(request)));
      return;
    }
  }

  const indexMatch = path.match(/^\/api\/indexes\/([^/]+)$/);
  if (indexMatch) {
    const index = decodeURIComponent(indexMatch[1]);
    if (method === "GET") {
      writeJson(response, 200, await getAdapter().getIndex({ index, bucket: url.searchParams.get("bucket") || undefined }));
      return;
    }
    if (method === "DELETE") {
      writeJson(response, 200, await getAdapter().deleteIndex({ index, bucket: url.searchParams.get("bucket") || undefined }));
      return;
    }
  }

  if (path === "/api/vectors") {
    if (method === "GET") {
      writeJson(response, 200, { items: await getAdapter().listVectors({ index: url.searchParams.get("index"), bucket: url.searchParams.get("bucket") || undefined }) });
      return;
    }
    if (method === "POST") {
      writeJson(response, 201, await getAdapter().putVector(await readJson(request)));
      return;
    }
  }

  const vectorMatch = path.match(/^\/api\/vectors\/([^/]+)$/);
  if (vectorMatch) {
    const key = decodeURIComponent(vectorMatch[1]);
    const index = url.searchParams.get("index");
    if (method === "GET") {
      writeJson(response, 200, await getAdapter().getVector({ index, key, bucket: url.searchParams.get("bucket") || undefined }));
      return;
    }
    if (method === "DELETE") {
      writeJson(response, 200, await getAdapter().deleteVector({ index, key, bucket: url.searchParams.get("bucket") || undefined }));
      return;
    }
  }

  if (method === "POST" && path === "/api/query") {
    writeJson(response, 200, await getAdapter().queryVectors(await readJson(request)));
    return;
  }

  if (path === "/api/policy") {
    if (method === "GET") {
      writeJson(response, 200, await getAdapter().getPolicy({ bucket: url.searchParams.get("bucket") || undefined }));
      return;
    }
    if (method === "PUT") {
      writeJson(response, 200, await getAdapter().putPolicy(await readJson(request)));
      return;
    }
    if (method === "DELETE") {
      writeJson(response, 200, await getAdapter().deletePolicy({ bucket: url.searchParams.get("bucket") || undefined }));
      return;
    }
  }

  if (path === "/api/tags") {
    if (method === "GET") {
      writeJson(response, 200, await getAdapter().listTags({ resource: url.searchParams.get("resource") }));
      return;
    }
    if (method === "POST") {
      writeJson(response, 200, await getAdapter().tagResource(await readJson(request)));
      return;
    }
    if (method === "DELETE") {
      writeJson(response, 200, await getAdapter().untagResource(await readJson(request)));
      return;
    }
  }

  writeJson(response, 404, { error: { code: "NOT_FOUND", message: "Route not found" } });
}

async function getOverview(adapter) {
  const [buckets, indexes] = await Promise.all([adapter.listVectorBuckets(), adapter.listIndexes()]);
  const vectorCounts = await Promise.all(indexes.map((index) => adapter.listVectors({ index: index.name })));

  return {
    bucketCount: buckets.length,
    indexCount: indexes.length,
    vectorCount: vectorCounts.reduce((sum, vectors) => sum + vectors.length, 0),
  };
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (raw.trim() === "") {
    return {};
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new ValidationError("request body must be valid JSON");
  }
}

async function serveStatic(request, response, url) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    writeJson(response, 405, { error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed" } });
    return;
  }

  const relativePath = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
  const normalizedPath = normalize(relativePath);
  if (normalizedPath.startsWith("..")) {
    writeJson(response, 403, { error: { code: "FORBIDDEN", message: "Forbidden" } });
    return;
  }

  const filePath = join(webRoot, normalizedPath);
  try {
    await readFile(filePath);
  } catch {
    writeJson(response, 404, { error: { code: "NOT_FOUND", message: "File not found" } });
    return;
  }

  response.writeHead(200, { "content-type": contentType(filePath) });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  createReadStream(filePath).pipe(response);
}

function writeJson(response, statusCode, payload) {
  response.writeHead(statusCode, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

function writeError(response, error, connectionConfig) {
  const statusCode = error.statusCode ?? error.$metadata?.httpStatusCode ?? 500;
  const code = error.code ?? error.name ?? "INTERNAL_ERROR";
  const message = statusCode === 500 ? "Internal server error" : redactSecrets(error.message, connectionConfig);
  writeJson(response, statusCode, { error: { code, message } });
}

function redactSecrets(message = "", connectionConfig) {
  let redacted = String(message);
  for (const value of [
    connectionConfig?.accessKeyId,
    connectionConfig?.secretAccessKey,
  ]) {
    if (typeof value === "string" && value !== "") {
      redacted = redacted.split(value).join("[redacted]");
    }
  }
  return redacted;
}

function contentType(filePath) {
  switch (extname(filePath)) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}
