import type { Options, RotatingFileStream } from "rotating-file-stream";
import type { Readable } from "node:stream";

export function openLocalLog(
  source: "worker" | "browser",
  options?: Options,
): RotatingFileStream;
export function writeLog(
  file: RotatingFileStream,
  record: unknown,
  redact?: (json: string) => string,
): void;
export function captureWorkerLogs(
  stdout: Readable,
  file?: RotatingFileStream,
): void;
