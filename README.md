# S3 Vector Client

Local MVP web client for S3 Vector-compatible services. The current milestone is mock-first: it runs with deterministic in-memory data, exposes a small HTTP API, and serves a static workbench UI for connection, bucket/index browsing, vector insert/detail/delete, and vector query flows.

## Requirements

- Node.js 20+
- npm

No runtime dependencies are required for the current MVP.

## Run

```sh
npm start
```

The server listens on `http://127.0.0.1:3000` by default.

Optional environment variables:

```sh
HOST=127.0.0.1 PORT=3000 npm start
```

## Test

```sh
npm test
```

## MVP Scope

- Configurable S3 Vector-compatible endpoint fields with explicit host/port validation.
- In-memory mock adapter with deterministic buckets, indexes, vectors, policies, tags, and similarity query results.
- HTTP API for health, connection, vector buckets, indexes, vectors, query, policy, tags, and local UI read models.
- Static Web UI for connection setup, overview, bucket-to-index resource tree, bucket search/create, index search/create with dimension, vector list, insert, detail/delete, query, and result/error display.
- Query supports strict metadata scalar equality filters. Metadata is included by default and is omitted only when `includeMetadata` is explicitly `false`.
- Secrets are accepted only as in-memory connection fields and are not echoed by API responses.

## Local UI Read Models

The overview and resource tree endpoints are server-composed helpers for the static UI, not adapter methods:

- `GET /api/overview?index=documents`
- `GET /api/resource-tree`

## Out Of Scope

- Real AWS or internal-service signing/auth integration.
- Credential persistence.
- Login/RBAC.
- Production deployment hardening.
- SDK or package publishing.
