import { maintainFiles } from "./chatFiles";
import { errorFields, logger } from "../../shared/logger";
import { Hono } from "hono";
import { requestId } from "hono/request-id";
import { syncAlmanac } from "./almanac";
import { HttpError } from "./domain";
import { syncHealthNews } from "./healthNews";
import {
  apiErrorResponse,
  httpErrorFields,
  type ApiEnv,
  type Env,
} from "./http";
import { runScheduledTasks } from "./scheduledTasks";
import {
  currentUser,
  publicAccountRoutes,
  accountRoutes,
} from "./routes/account";
import { taskRoutes } from "./routes/tasks";
import { tagRoutes } from "./routes/tags";
import { recurringRoutes } from "./routes/recurring";
import { boardRoutes } from "./routes/board";
import { quoteRoutes } from "./routes/quotes";
import { workspaceRoutes } from "./routes/workspace";
import { reminderRoutes } from "./routes/reminders";
import { lifeMapRoutes } from "./routes/lifeMap";
import { blogRoutes } from "./routes/blog";
import { diaryRoutes } from "./routes/diary";
import { assistantRoutes } from "./routes/assistant";
import { mcpRoutes } from "./routes/mcp";
import { chatSettingsRoutes } from "./routes/chatSettings";
import { skillRoutes } from "./routes/skills";
import { chatRoutes } from "./routes/chat";
import { openArtifactsRoutes } from "./routes/chatHostArtifacts";
import { proxyOpenArtifacts } from "./openArtifacts";
import { providerRoutes } from "./routes/providers";
import { adviceRoutes } from "./routes/advice";
import { healthRoutes, healthReadingRoutes } from "./routes/health";
import { savingsRoutes } from "./routes/savings";
import { quitRoutes } from "./routes/quit";
import { scheduledTaskRoutes } from "./routes/scheduledTasks";
import { clientLogRoutes } from "./routes/clientLogs";

const api = new Hono<ApiEnv>({
  // Hono 默认将 HEAD 交给 GET。这里让 HEAD 只经过鉴权和未匹配处理，避免触发任务生成。
  getPath: (request) =>
    request.method === "HEAD" ? "/api" : new URL(request.url).pathname,
});

api.onError(apiErrorResponse);
api.notFound((c) => c.json({ error: "接口不存在", code: "not_found" }, 404));

api.use("*", requestId());
api.use("*", async (c, next) => {
  await next();
  if (c.res.webSocket) return;
  // Hono keeps middleware headers in prepared headers; direct Response
  // returns (204/streams) bypass them, so copy the id onto the final response.
  c.header("X-Request-Id", c.get("requestId"));
});

api.use("*", async (c, next) => {
  const request = c.req.raw;
  const now = new Date(c.env.TEST_NOW || Date.now());
  c.set("now", now);
  c.set("stamp", now.toISOString());
  c.set("db", c.env.DB.withSession("first-primary"));
  if (!["GET", "HEAD"].includes(request.method)) {
    const origin = request.headers.get("Origin");
    if (origin && origin !== new URL(request.url).origin)
      throw new HttpError(403, "请求来源无效，请刷新页面", "origin");
    if (request.headers.get("Sec-Fetch-Site") === "cross-site")
      throw new HttpError(403, "请求来源无效", "origin");
  }
  await next();
});

api.get("/api/health", async (c) => {
  await c.var.db.prepare("SELECT 1").first();
  return c.json({ status: "ok" });
});
api.route("/api", publicAccountRoutes);

// 只有上面的健康检查和公开账号接口可匿名访问，后续业务路由统一校验会话。
api.use("*", async (c, next) => {
  const username = await currentUser(c.var.db, c.req.raw, c.var.stamp);
  if (!username) throw new HttpError(401, "请先登录", "unauthorized");
  c.set("username", username);
  await next();
});

api.route("/api", accountRoutes);
api.route("/api", clientLogRoutes);
api.route("/api", taskRoutes);
api.route("/api/tags", tagRoutes);
api.route("/api", recurringRoutes);
api.route("/api", boardRoutes);
api.route("/api/quote", quoteRoutes);
api.route("/api", workspaceRoutes);
api.route("/api/settings/reminder", reminderRoutes);
api.route("/api/life-map", lifeMapRoutes);
api.route("/api/blog", blogRoutes);
api.route("/api", diaryRoutes);
api.route("/api/assistant", assistantRoutes);
api.route("/api/settings/mcp", mcpRoutes);
api.route("/api/chat", chatSettingsRoutes);
api.route("/api/chat/skills", skillRoutes);
api.route("/api/chat", chatRoutes);
api.route("/api", openArtifactsRoutes);
api.route("/api/settings/llm-providers", providerRoutes);
api.route("/api/settings/advice", adviceRoutes);
api.route("/api/health-records", healthRoutes);
api.route("/api/health-reading", healthReadingRoutes);
api.route("/api/savings", savingsRoutes);
api.route("/api/quit", quitRoutes);
api.route("/api/scheduled-tasks", scheduledTaskRoutes);

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const { pathname } = new URL(request.url);
    const proxied = await proxyOpenArtifacts(request, env);
    if (proxied) return proxied;
    if (pathname !== "/api" && !pathname.startsWith("/api/"))
      return env.ASSETS.fetch(request);
    const response = await api.fetch(request, env, ctx);
    if (response.webSocket) return response;
    if (!response.headers.has("Cache-Control")) {
      response.headers.set("Cache-Control", "no-store");
    }
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("X-Frame-Options", "DENY");
    response.headers.set("Referrer-Policy", "same-origin");
    return response;
  },
  async scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    const { cron } = controller;
    try {
      if (cron === "17 20 * * *") return await syncAlmanac(env);
      const now = new Date(env.TEST_NOW || Date.now());
      if (cron === "5 10,16 * * *") {
        await syncHealthNews(env.DB, now);
        return;
      }
      if (new Date(controller.scheduledTime).getUTCMinutes() % 5 === 0) {
        let filesStage = "sweep";
        ctx.waitUntil(
          maintainFiles(env, (stage) => {
            filesStage = stage;
          }).catch((error) => {
            logger.error({
              event: "scheduled.files_maintenance_failed",
              cron,
              stage: filesStage,
              ...errorFields(error),
            });
          }),
        );
      }
      await runScheduledTasks(env.DB, now, env.CHAT_RUNS);
    } catch (error) {
      const fields = httpErrorFields(error);
      const stage =
        error && typeof error === "object" && "scheduledStage" in error
          ? (error as { scheduledStage?: string }).scheduledStage
          : undefined;
      logger.error({
        event: "scheduled.run_failed",
        cron,
        ...(stage && { stage }),
        ...fields,
      });
      // Preserve the failed trigger without exposing the raw exception in platform logs.
      throw new Error(fields.message);
    }
  },
} satisfies ExportedHandler<Env>;

// The deployed Durable Object namespace owns DSH logs and original file references.
export { ChatHost as ChatRuns } from "./chatHost";
