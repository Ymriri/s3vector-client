import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

import { parseConnectionConfig, ValidationError } from "./config.js";
import { createMockS3VectorAdapter } from "./adapters/mock-s3-vector-adapter.js";

const webRoot = fileURLToPath(new URL("./web", import.meta.url));

export function createApiServer({ adapterMode = "mock" } = {}) {
  if (adapterMode !== "mock") {
    throw new Error(`unsupported adapter mode: ${adapterMode}`);
  }

  const adapter = createMockS3VectorAdapter();
  let connectionConfig = null;

  const httpServer = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");

      if (url.pathname.startsWith("/api/")) {
        await routeApi({
          request,
          response,
          url,
          adapter,
          adapterMode,
          getConnection: () => connectionConfig,
          setConnection: (next) => {
            connectionConfig = next;
          },
        });
        return;
      }

      await serveStatic(request, response, url);
    } catch (error) {
      writeError(response, error);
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
  const { request, response, url, adapter, adapterMode, getConnection, setConnection } = context;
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
    writeJson(response, 200, await getOverview(adapter, url.searchParams.get("index")));
    return;
  }

  if (method === "GET" && path === "/api/resource-tree") {
    writeJson(response, 200, await getResourceTree(adapter));
    return;
  }

  if (path === "/api/vector-buckets") {
    if (method === "GET") {
      writeJson(response, 200, { items: await adapter.listVectorBuckets() });
      return;
    }
    if (method === "POST") {
      writeJson(response, 201, await adapter.createVectorBucket(await readJson(request)));
      return;
    }
  }

  const bucketMatch = path.match(/^\/api\/vector-buckets\/([^/]+)$/);
  if (bucketMatch) {
    const bucket = decodeURIComponent(bucketMatch[1]);
    if (method === "GET") {
      writeJson(response, 200, await adapter.getVectorBucket({ bucket }));
      return;
    }
    if (method === "DELETE") {
      writeJson(response, 200, await adapter.deleteVectorBucket({ bucket }));
      return;
    }
  }

  if (path === "/api/indexes") {
    if (method === "GET") {
      writeJson(response, 200, { items: await adapter.listIndexes() });
      return;
    }
    if (method === "POST") {
      writeJson(response, 201, await adapter.createIndex(await readJson(request)));
      return;
    }
  }

  const indexMatch = path.match(/^\/api\/indexes\/([^/]+)$/);
  if (indexMatch) {
    const index = decodeURIComponent(indexMatch[1]);
    if (method === "GET") {
      writeJson(response, 200, await adapter.getIndex({ index }));
      return;
    }
    if (method === "DELETE") {
      writeJson(response, 200, await adapter.deleteIndex({ index }));
      return;
    }
  }

  if (path === "/api/vectors") {
    if (method === "GET") {
      writeJson(response, 200, { items: await adapter.listVectors({ index: url.searchParams.get("index") }) });
      return;
    }
    if (method === "POST") {
      writeJson(response, 201, await adapter.putVector(await readJson(request)));
      return;
    }
  }

  const vectorMatch = path.match(/^\/api\/vectors\/([^/]+)$/);
  if (vectorMatch) {
    const key = decodeURIComponent(vectorMatch[1]);
    const index = url.searchParams.get("index");
    if (method === "GET") {
      writeJson(response, 200, await adapter.getVector({ index, key }));
      return;
    }
    if (method === "DELETE") {
      writeJson(response, 200, await adapter.deleteVector({ index, key }));
      return;
    }
  }

  if (method === "POST" && path === "/api/query") {
    writeJson(response, 200, await adapter.queryVectors(await readJson(request)));
    return;
  }

  if (path === "/api/policy") {
    if (method === "GET") {
      writeJson(response, 200, await adapter.getPolicy({ bucket: url.searchParams.get("bucket") }));
      return;
    }
    if (method === "PUT") {
      writeJson(response, 200, await adapter.putPolicy(await readJson(request)));
      return;
    }
    if (method === "DELETE") {
      writeJson(response, 200, await adapter.deletePolicy({ bucket: url.searchParams.get("bucket") }));
      return;
    }
  }

  if (path === "/api/tags") {
    if (method === "GET") {
      writeJson(response, 200, await adapter.listTags({ resource: url.searchParams.get("resource") }));
      return;
    }
    if (method === "POST") {
      writeJson(response, 200, await adapter.tagResource(await readJson(request)));
      return;
    }
    if (method === "DELETE") {
      writeJson(response, 200, await adapter.untagResource(await readJson(request)));
      return;
    }
  }

  writeJson(response, 404, { error: { code: "NOT_FOUND", message: "Route not found" } });
}

async function getOverview(adapter, selectedIndexName) {
  const [buckets, indexes] = await Promise.all([adapter.listVectorBuckets(), adapter.listIndexes()]);
  const selectedIndex = selectedIndexName ? indexes.find((index) => index.name === selectedIndexName) : null;
  const selectedIndexVectorCount = selectedIndex ? (await adapter.listVectors({ index: selectedIndex.name })).length : 0;

  return {
    bucketCount: buckets.length,
    indexCount: indexes.length,
    selectedIndex: selectedIndex ?? null,
    selectedIndexVectorCount,
  };
}

async function getResourceTree(adapter) {
  const [buckets, indexes] = await Promise.all([adapter.listVectorBuckets(), adapter.listIndexes()]);
  return {
    buckets: buckets.map((bucket) => ({
      ...bucket,
      indexes: indexes
        .filter((index) => index.bucket === bucket.name)
        .map(({ name, dimension, metric }) => ({ name, dimension, metric })),
    })),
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

function writeError(response, error) {
  const statusCode = error.statusCode ?? 500;
  const code = error.code ?? "INTERNAL_ERROR";
  const message = statusCode === 500 ? "Internal server error" : error.message;
  writeJson(response, statusCode, { error: { code, message } });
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
