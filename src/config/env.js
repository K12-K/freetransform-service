import "dotenv/config";
import os from "node:os";
import { cleanEnv, str, num } from "envalid";

const cores = os.availableParallelism?.() ?? os.cpus().length;

export const env = cleanEnv(process.env, {
  PORT: num({ default: 4000 }),
  CORS_ORIGINS: str({ default: "http://localhost:3000" }),
  TEMP_DIR: str({ default: "./tmp" }),
  FILE_TTL_MIN: num({ default: 30 }),
  MAX_UPLOAD_MB: num({ default: 25 }),
  MAX_PAGES: num({ default: 1000 }),
  JOB_CONCURRENCY: num({ default: Math.max(1, Math.min(4, cores - 1)) }),
  JOB_TIMEOUT_SEC: num({ default: 120 }),
  SYNC_WAIT_MS: num({ default: 5000 }),
  TRUST_PROXY: num({ default: 1 }),
});
