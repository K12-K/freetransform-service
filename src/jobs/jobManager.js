import { Worker } from "node:worker_threads";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { JOBS_DIR, rmQuiet } from "../lib/tempStore.js";
import { UserError } from "../lib/errors.js";

const WORKER_FILE = new URL("./toolWorker.js", import.meta.url);

/**
 * In-process job queue for a single VPS.
 *
 * Why not BullMQ here: every job is a local file plus a CPU task, there is one machine, and the
 * longest tool finishes in seconds. A queue backed by a network Redis adds round trips and billable
 * commands without adding anything this deployment needs. If you later run more than one API
 * node, swap this class for BullMQ on a Redis you host yourself. The routes won't change.
 */
export class JobManager {
  constructor({ concurrency, timeoutMs, ttlMs, maxQueue = 50, limits }) {
    Object.assign(this, { concurrency, timeoutMs, ttlMs, maxQueue, limits });
    this.jobs = new Map();
    this.queue = [];
    this.active = 0;
  }

  stats() {
    return { queued: this.queue.length, active: this.active, tracked: this.jobs.size };
  }

  get(id) {
    return this.jobs.get(id);
  }

  submit({ tool, inputPath, originalName, options }) {
    if (this.queue.length >= this.maxQueue) {
      rmQuiet(inputPath);
      throw new UserError("The server is busy. Try again in a minute.", 503);
    }
    const id = randomUUID();
    const dir = path.join(JOBS_DIR, id);
    fs.mkdirSync(dir, { recursive: true });

    const job = {
      id, tool, status: "queued", progress: 0, result: null, error: null,
      createdAt: Date.now(), finishedAt: null, dir, inputPath, originalName, options,
    };
    job.done = new Promise((resolve) => (job._resolve = resolve));
    this.jobs.set(id, job);
    this.queue.push(job);
    this.#pump();
    return job;
  }

  remove(id) {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (job.status === "queued") this.queue = this.queue.filter((j) => j !== job);
    job._worker?.terminate();
    rmQuiet(job.dir);
    rmQuiet(job.inputPath);
    this.jobs.delete(id);
    return true;
  }

  /** Drop finished jobs, and their files, once they are older than the TTL. */
  sweep() {
    const cutoff = Date.now() - this.ttlMs;
    for (const job of this.jobs.values()) {
      if (job.finishedAt && job.finishedAt < cutoff) this.remove(job.id);
    }
  }

  #pump() {
    while (this.active < this.concurrency && this.queue.length) {
      this.#start(this.queue.shift());
    }
  }

  #start(job) {
    this.active++;
    job.status = "active";
    job.progress = 1;

    const worker = new Worker(WORKER_FILE, {
      workerData: {
        tool: job.tool,
        inputPath: job.inputPath,
        outDir: job.dir,
        originalName: job.originalName,
        options: job.options,
        limits: this.limits,
      },
    });
    job._worker = worker;

    let settled = false;
    const finish = (status, patch) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      Object.assign(job, patch, { status, finishedAt: Date.now() });
      rmQuiet(job.inputPath); // the upload is never needed once the job has ended
      job._worker = null;
      worker.terminate();
      this.active--;
      job._resolve();
      this.#pump();
    };

    const timer = setTimeout(
      () => finish("failed", { error: "Processing took too long and was stopped." }),
      this.timeoutMs,
    );

    worker.on("message", (m) => {
      if (m.type === "progress") job.progress = Math.max(job.progress, m.value);
      else if (m.type === "done") finish("completed", { progress: 100, result: m.result });
      else if (m.type === "error") finish("failed", { error: m.message });
    });
    worker.on("error", (err) => {
      console.error("[worker crashed]", err);
      finish("failed", { error: "Something went wrong while processing this file." });
    });
    worker.on("exit", (code) => {
      if (!settled) finish("failed", { error: "Processing stopped unexpectedly." });
    });
  }
}
