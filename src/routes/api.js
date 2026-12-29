import express from "express";
import multer from "multer";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";
import { UPLOADS_DIR } from "../lib/tempStore.js";
import { UserError } from "../lib/errors.js";
import { tools } from "../tools/index.js";

const UUID = /^[0-9a-f-]{36}$/i;

export function createApiRouter(jobs) {
  const router = express.Router();

  const upload = multer({
    storage: multer.diskStorage({
      destination: UPLOADS_DIR,
      filename: (_req, _file, cb) => cb(null, `${randomUUID()}.upload`),
    }),
    limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 8 },
  });

  const submitLimiter = rateLimit({
    windowMs: 60_000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many uploads. Wait a minute and try again." },
  });

  router.get("/health", (_req, res) => res.json({ ok: true, ...jobs.stats() }));

  router.post("/process", submitLimiter, upload.single("file"), async (req, res) => {
    const filePath = req.file?.path;
    const reject = (status, error) => {
      if (filePath) fs.rmSync(filePath, { force: true });
      return res.status(status).json({ error });
    };

    if (!req.file) return reject(400, "No file was uploaded.");

    const toolId = req.body.tool || "flipkart-label-crop";
    const tool = tools[toolId];
    if (!tool) return reject(400, "Unknown tool.");

    // Trust the bytes, not the filename or the Content-Type header.
    const head = Buffer.alloc(5);
    const fd = fs.openSync(filePath, "r");
    fs.readSync(fd, head, 0, 5, 0);
    fs.closeSync(fd);
    if (head.toString("latin1") !== "%PDF-") return reject(400, "That file is not a PDF.");

    let job;
    try {
      job = jobs.submit({
        tool: toolId,
        inputPath: filePath,
        originalName: req.file.originalname,
        options: {
          layout: req.body.layout || req.body.type,
          guides: ["1", "true", "on"].includes(String(req.body.guides)),
        },
      });
    } catch (err) {
      if (err instanceof UserError) return res.status(err.status).json({ error: err.userMessage });
      throw err;
    }

    // Most label files finish in well under a second. Hold the request so the client skips polling.
    await Promise.race([job.done, new Promise((r) => setTimeout(r, env.SYNC_WAIT_MS))]);

    res.status(job.status === "completed" || job.status === "failed" ? 200 : 202).json(view(job, req));
  });

  router.get("/status/:jobId", (req, res) => {
    const job = UUID.test(req.params.jobId) ? jobs.get(req.params.jobId) : null;
    if (!job) return res.status(404).json({ status: "not-found", error: "This job expired or never existed." });
    res.set("Cache-Control", "no-store").json(view(job, req));
  });

  // Served inline so the browser's own PDF viewer opens it (print, save or zoom from there).
  // Add ?download=1 to force a save instead. /download/:id is kept as an alias.
  const sendFile = (req, res) => {
    const job = UUID.test(req.params.jobId) ? jobs.get(req.params.jobId) : null;
    if (!job || job.status !== "completed") return res.status(404).json({ error: "File not found or expired." });
    const { file, filename, contentType } = job.result;
    const disposition = req.query.download === "1" ? "attachment" : "inline";
    res.sendFile(path.resolve(file), {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `${disposition}; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  };
  router.get("/file/:jobId", sendFile);
  router.get("/download/:jobId", sendFile);

  router.delete("/jobs/:jobId", (req, res) => {
    if (UUID.test(req.params.jobId)) jobs.remove(req.params.jobId);
    res.status(204).end();
  });

  return router;
}

function view(job, req) {
  const out = { jobId: job.id, status: job.status, progress: job.progress };
  if (job.status === "completed") {
    const r = job.result;
    out.result = {
      url: `${req.protocol}://${req.get("host")}/api/file/${job.id}`,
      filename: r.filename,
      pages: r.pages,
      bytes: r.bytes,
      method: r.method,
      warnings: r.warnings,
      expiresAt: new Date(job.finishedAt + env.FILE_TTL_MIN * 60_000).toISOString(),
    };
  }
  if (job.status === "failed") out.error = job.error;
  return out;
}
