import express from "express";
import cors from "cors";
import helmet from "helmet";
import multer from "multer";
import { env } from "./config/env.js";
import { initTempStore, sweepDir, UPLOADS_DIR, JOBS_DIR } from "./lib/tempStore.js";
import { JobManager } from "./jobs/jobManager.js";
import { createApiRouter } from "./routes/api.js";

initTempStore();

const ttlMs = env.FILE_TTL_MIN * 60_000;
const jobs = new JobManager({
  concurrency: env.JOB_CONCURRENCY,
  timeoutMs: env.JOB_TIMEOUT_SEC * 1000,
  ttlMs,
  limits: { maxPages: env.MAX_PAGES },
});

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", env.TRUST_PROXY);
// No CSP: this API only returns JSON and PDFs, and a strict CSP on a PDF can break Chrome's viewer.
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: "cross-origin" } }));

const origins = env.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);
app.use(cors({ origin: origins, exposedHeaders: ["Content-Disposition"] }));

app.use("/api", createApiRouter(jobs));

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === "LIMIT_FILE_SIZE";
    return res.status(tooBig ? 413 : 400).json({
      error: tooBig ? `File is larger than ${env.MAX_UPLOAD_MB} MB.` : "Upload failed.",
    });
  }
  console.error(err);
  res.status(500).json({ error: "Unexpected server error." });
});

// Housekeeping: job entries by TTL, plus any stray files the job map no longer knows about.
setInterval(() => {
  jobs.sweep();
  sweepDir(JOBS_DIR, ttlMs + 5 * 60_000);
  sweepDir(UPLOADS_DIR, 15 * 60_000);
}, 60_000).unref();

const server = app.listen(env.PORT, () => {
  console.log(`freetransform-service on :${env.PORT} | concurrency ${env.JOB_CONCURRENCY} | ttl ${env.FILE_TTL_MIN}m`);
});

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => server.close(() => process.exit(0)));
}
