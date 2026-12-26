import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createStream } from "rotating-file-stream";

export function openLocalLog(source, options = {}) {
  const file = createStream(`${source}.log`, {
    path: fileURLToPath(new URL("../.logs/", import.meta.url)),
    mode: 0o600,
    size: "10M",
    interval: "1d",
    initialRotation: true,
    maxFiles: 7,
    maxSize: "50M",
    ...options,
  });
  const report = (error) => console.error(`本地 ${source} 日志写入异常`, error);
  return file.on("warning", report).on("error", report);
}

export function writeLog(file, record, redact) {
  if (
    !file.writable ||
    typeof record?.event !== "string" ||
    !Number.isFinite(record.level) ||
    !Number.isFinite(record.time)
  )
    return;
  const json = JSON.stringify(record);
  file.write((redact ? redact(json) : json) + "\n");
}

// Wrangler 同时输出启动参数、绑定和请求信息，只接收本地 Pino 发出的完整记录。
export function captureWorkerLogs(stdout, file = openLocalLog("worker")) {
  const prefix = "[four-plans:log]";
  const lines = createInterface({ input: stdout, crlfDelay: Infinity });
  lines.on("line", (line) => {
    if (!line.startsWith(prefix)) return;
    let record;
    try {
      record = JSON.parse(line.slice(prefix.length));
    } catch {
      console.warn("跳过无法解析的 Worker 日志");
      return;
    }
    writeLog(file, record);
  });
  lines.on("close", () => file.end());
}
