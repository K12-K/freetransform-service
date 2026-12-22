// Runs inside a worker thread so PDF parsing never blocks the HTTP event loop.
import { parentPort, workerData } from "node:worker_threads";
import { tools } from "../tools/index.js";

const send = (m) => parentPort.postMessage(m);

try {
  const tool = tools[workerData.tool];
  if (!tool) throw new Error(`Unknown tool: ${workerData.tool}`);
  const result = await tool.run({
    ...workerData,
    onProgress: (value) => send({ type: "progress", value }),
  });
  send({ type: "done", result });
} catch (err) {
  if (!err?.userMessage) console.error("[tool error]", err);
  send({ type: "error", message: err?.userMessage || "Something went wrong while processing this file." });
}
