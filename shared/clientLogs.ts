// Contract between the browser reporter and the Worker ingestion endpoint.
export const CLIENT_LOG_ENDPOINT = "/api/client-logs";
export const CLIENT_LOG_MAX_BYTES = 16 * 1024;
export const CLIENT_LOG_EVENT_MAX_LENGTH = 80;
export const CLIENT_LOG_EVENT_PATTERN = /^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/i;

export type ClientLogLevel = 40 | 50;

export type ClientLogRecord = {
  event: string;
  time: number;
  level: number;
  [field: string]: unknown;
};
