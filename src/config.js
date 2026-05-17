const REQUIRED_FIELDS = [
  "endpoint",
  "region",
  "accessKeyId",
  "secretAccessKey",
  "bucket",
  "index",
];

export function parseConnectionConfig(input = {}) {
  const config = {};

  for (const field of REQUIRED_FIELDS) {
    const value = input[field];
    if (typeof value !== "string" || value.trim() === "") {
      throw new ValidationError(`${field} is required`);
    }
    config[field] = value.trim();
  }

  let endpointUrl;
  try {
    endpointUrl = new URL(config.endpoint);
  } catch {
    throw new ValidationError("endpoint must be a valid URL");
  }

  if (!endpointUrl.port) {
    throw new ValidationError("endpoint must include an explicit port");
  }

  return {
    endpoint: endpointUrl.toString().replace(/\/$/, ""),
    provider: "s3-vector-compatible",
    region: config.region,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    bucket: config.bucket,
    index: config.index,
  };
}

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
    this.statusCode = 400;
    this.code = "VALIDATION_ERROR";
  }
}
