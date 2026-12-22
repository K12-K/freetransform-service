import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";

export const ROOT = path.resolve(env.TEMP_DIR);
export const UPLOADS_DIR = path.join(ROOT, "uploads");
export const JOBS_DIR = path.join(ROOT, "jobs");

/** Nothing here is meant to survive a restart, so start clean. */
export function initTempStore() {
  fs.mkdirSync(ROOT, { recursive: true });
  // Empty the directory instead of removing it: in Docker, ROOT is a tmpfs mount point.
  for (const name of fs.readdirSync(ROOT)) rmQuiet(path.join(ROOT, name));
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  fs.mkdirSync(JOBS_DIR, { recursive: true });
}

export function rmQuiet(p) {
  try {
    fs.rmSync(p, { recursive: true, force: true });
  } catch {
    /* already gone */
  }
}

/** Delete anything in `dir` not touched for `maxAgeMs`. Catches orphans the job map forgot about. */
export function sweepDir(dir, maxAgeMs) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return;
  }
  const now = Date.now();
  for (const name of entries) {
    const full = path.join(dir, name);
    try {
      if (now - fs.statSync(full).mtimeMs > maxAgeMs) rmQuiet(full);
    } catch {
      /* raced with another delete */
    }
  }
}
