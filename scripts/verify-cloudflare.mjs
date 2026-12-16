// Read-only post-deployment checks; never creates an account or modifies plans.
import { setTimeout as delay } from "node:timers/promises";

const base =
  process.env.CLOUDFLARE_URL || "https://four-plans.zhangluck598.workers.dev";
for (const [path, expected] of [
  ["/api/health", 200],
  ["/api/session", 200],
  ["/api/board", 401],
  ["/api/health-reading/library", 401],
  ["/api/health-reading/latest", 401],
  ["/api/health-reading/articles", 401],
  ["/api/health-reading/articles/CD000001.pub2", 401],
  ["/api/life-map", 401],
  ["/api/life-map/almanac", 401],
  ["/api/savings", 401],
  ["/api/scheduled-tasks", 401],
  ["/api/quote", 401],
  ["/api/resources", 401],
]) {
  const response = await fetch(base + path, {
    signal: AbortSignal.timeout(12000),
  });
  if (response.status !== expected)
    throw new Error(`${path}: ${response.status}, expected ${expected}`);
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error(`${path}: expected JSON`);
  const body = await response.json();
  if (path === "/api/health" && body.status !== "ok")
    throw new Error("Health check failed");
  if (path === "/api/session" && body.user !== null)
    throw new Error("Anonymous session must not expose a user");
  console.log(`${path}: ${expected}`);
}
// Browser Run loads these public modules from an isolated document.
for (const name of ["pdf.min.mjs", "pdf.worker.min.mjs"]) {
  const path = "/pdfjs/" + name;
  const attempts = 3;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const { ok, status, headers } = await fetch(base + path, {
        method: "HEAD",
        signal: AbortSignal.timeout(12000),
      });
      const type = headers.get("content-type");
      const origin = headers.get("access-control-allow-origin");
      if (ok && type?.includes("javascript") && origin === "*") break;
      throw new Error(
        `HTTP ${status}, Content-Type=${type}, Access-Control-Allow-Origin=${origin}, CF-Ray=${headers.get("cf-ray")}`,
      );
    } catch (error) {
      const message = `${path} (${attempt}/${attempts}): ${error.message}`;
      if (attempt === attempts) throw new Error(message, { cause: error });
      console.warn(message);
      await delay(3000);
    }
  }
}
const page = await fetch(base, { signal: AbortSignal.timeout(12000) });
if (!page.ok || !(await page.text()).includes('id="root"'))
  throw new Error("Frontend unavailable");
console.log("Frontend and protected API verified");
