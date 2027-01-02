import vm from "node:vm";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

// Worker structured logs in the test bundle are workerd's object inspection
// output rather than JSON. Parse that trusted literal into a record.
function parseLogMessage(message) {
  const text = message.startsWith("[four-plans:log]")
    ? message.slice("[four-plans:log]".length)
    : message;
  try {
    return vm.runInNewContext("(" + text + ")", Object.create(null), {
      timeout: 100,
    });
  } catch {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }
}

export function collectLogs() {
  const entries = [];
  function handleStructuredLogs({ level, message }) {
    if (level !== "warn" && level !== "error") return;
    const record = parseLogMessage(message);
    if (record && typeof record.event === "string") entries.push(record);
  }
  return { entries, handleStructuredLogs };
}

export async function waitFor(predicate, timeout = 3000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(20);
  }
  assert.fail("timed out waiting for expected log");
}
