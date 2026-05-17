import { createApiServer } from "./server.js";

const host = process.env.HOST || "127.0.0.1";
const port = Number.parseInt(process.env.PORT || "3000", 10);
const server = createApiServer({ adapterMode: "mock" });

await server.listen(port, host);

console.log(`S3 Vector Client listening at http://${host}:${port}`);

const shutdown = async () => {
  await server.close();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
