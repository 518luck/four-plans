import type { Context, Fiber, Plugin } from "@deepseek-ai/cordis";
import type {
  RuntimePlugin,
  RuntimePluginPatch,
  RuntimePlugins,
} from "../../shared/contracts";
import { HttpError } from "./domain";

import cordisPackage from "@deepseek-ai/cordis/package.json" with { type: "json" };
import AgentRegistry from "@deepseek-ai/dsh-agent";
import agentPackage from "@deepseek-ai/dsh-agent/package.json" with { type: "json" };
import AgentLoop from "@deepseek-ai/dsh-agent-loop";
import agentLoopPackage from "@deepseek-ai/dsh-agent-loop/package.json" with { type: "json" };
import AuxiliaryModel from "@deepseek-ai/dsh-auxiliary-model";
import auxiliaryModelPackage from "@deepseek-ai/dsh-auxiliary-model/package.json" with { type: "json" };
import RemoteAccess from "@deepseek-ai/dsh-api-remote-access";
import remoteAccessPackage from "@deepseek-ai/dsh-api-remote-access/package.json" with { type: "json" };
import TypertGateway from "@deepseek-ai/dsh-api-gateway";
import gatewayPackage from "@deepseek-ai/dsh-api-gateway/package.json" with { type: "json" };
import SessionController from "@deepseek-ai/dsh-api-session-controller";
import sessionControllerPackage from "@deepseek-ai/dsh-api-session-controller/package.json" with { type: "json" };
import FileUploads from "@deepseek-ai/dsh-client-file-upload";
import fileUploadsPackage from "@deepseek-ai/dsh-client-file-upload/package.json" with { type: "json" };
import CommandRuntime from "@deepseek-ai/dsh-commands";
import commandsPackage from "@deepseek-ai/dsh-commands/package.json" with { type: "json" };
import LocalFileSystem from "@deepseek-ai/dsh-fs-local";
import fsLocalPackage from "@deepseek-ai/dsh-fs-local/package.json" with { type: "json" };
import LlmRuntime from "@deepseek-ai/dsh-llm";
import llmPackage from "@deepseek-ai/dsh-llm/package.json" with { type: "json" };
import * as PiAi from "@deepseek-ai/dsh-llm-pi-ai";
import piAiPackage from "@deepseek-ai/dsh-llm-pi-ai/package.json" with { type: "json" };
import * as LlmRetry from "@deepseek-ai/dsh-llm-retry";
import llmRetryPackage from "@deepseek-ai/dsh-llm-retry/package.json" with { type: "json" };
import * as Checkpoints from "@deepseek-ai/dsh-session-checkpoint-policy";
import checkpointsPackage from "@deepseek-ai/dsh-session-checkpoint-policy/package.json" with { type: "json" };
import PersistedSessionData from "@deepseek-ai/dsh-session-data-persisted";
import persistedSessionDataPackage from "@deepseek-ai/dsh-session-data-persisted/package.json" with { type: "json" };
import SessionProjections from "@deepseek-ai/dsh-session-projection";
import sessionProjectionsPackage from "@deepseek-ai/dsh-session-projection/package.json" with { type: "json" };
import sessionQueryPackage from "@deepseek-ai/dsh-session-query-sqlite/package.json" with { type: "json" };
import SessionStore from "@deepseek-ai/dsh-session-store";
import sessionStorePackage from "@deepseek-ai/dsh-session-store/package.json" with { type: "json" };
import SessionTitle from "@deepseek-ai/dsh-session-title";
import * as AllPromptsTitle from "@deepseek-ai/dsh-session-title-all-prompts-llm";
import sessionTitlePackage from "@deepseek-ai/dsh-session-title/package.json" with { type: "json" };
import SkillRegistry from "@deepseek-ai/dsh-skill";
import skillPackage from "@deepseek-ai/dsh-skill/package.json" with { type: "json" };
import Storage from "@deepseek-ai/dsh-storage";
import storagePackage from "@deepseek-ai/dsh-storage/package.json" with { type: "json" };
import * as Domain from "@deepseek-ai/dsh-storage-domain";
import storageDomainPackage from "@deepseek-ai/dsh-storage-domain/package.json" with { type: "json" };
import SystemPrompt from "@deepseek-ai/dsh-system-prompt";
import systemPromptPackage from "@deepseek-ai/dsh-system-prompt/package.json" with { type: "json" };
import * as NativeRegistry from "@deepseek-ai/dsh-tool-registry-native";
import nativeRegistryPackage from "@deepseek-ai/dsh-tool-registry-native/package.json" with { type: "json" };
import ToolsService from "@deepseek-ai/dsh-tools";
import toolsPackage from "@deepseek-ai/dsh-tools/package.json" with { type: "json" };
import TypertRegistry from "@deepseek-ai/dsh-typert-registry";
import typertRegistryPackage from "@deepseek-ai/dsh-typert-registry/package.json" with { type: "json" };
import WorkingDirectory from "@deepseek-ai/dsh-working-directory";
import workingDirectoryPackage from "@deepseek-ai/dsh-working-directory/package.json" with { type: "json" };
import WorkspaceRegistry from "@deepseek-ai/dsh-workspace";
import workspacePackage from "@deepseek-ai/dsh-workspace/package.json" with { type: "json" };

// The plugins four-plans mounts into the account's Cordis host, in mount
// order. `plugin` checks fixed plugins against the live registry;
// `optional` plugins are mounted and disposed by RuntimePluginSwitches.
type CatalogEntry = {
  name: string;
  package: string;
  version: string;
  description: string;
  plugin?: Plugin;
  optional?: boolean;
};

const catalog: CatalogEntry[] = [
  {
    name: "PersistedSessionDataService",
    plugin: PersistedSessionData,
    package: "@deepseek-ai/dsh-session-data-persisted",
    version: persistedSessionDataPackage.version,
    description:
      "持久化读写会话日志：内存中的会话事件通过已挂载的存储后端保存。",
  },
  {
    name: "SessionStore",
    plugin: SessionStore,
    package: "@deepseek-ai/dsh-session-store",
    version: sessionStorePackage.version,
    description: "事件溯源会话存储，提供会话读取、事件追加和会话句柄。",
  },
  {
    name: "SessionProjectionRegistry",
    plugin: SessionProjections,
    package: "@deepseek-ai/dsh-session-projection",
    version: sessionProjectionsPackage.version,
    description:
      "注册会话投影：从事件日志实时计算会话列表、模型选择、运行状态等派生数据。",
  },
  {
    name: "AgentRegistry",
    plugin: AgentRegistry,
    package: "@deepseek-ai/dsh-agent",
    version: agentPackage.version,
    description:
      "登记并管理 Agent，把每个 Agent 绑定到自己的会话和运行上下文。",
  },
  {
    name: "LlmRuntime",
    plugin: LlmRuntime,
    package: "@deepseek-ai/dsh-llm",
    version: llmPackage.version,
    description:
      "与供应商无关的模型运行时，统一发起流式模型请求并维护模型路由。",
  },
  {
    name: "AuxiliaryModel",
    plugin: AuxiliaryModel,
    package: "@deepseek-ai/dsh-auxiliary-model",
    version: auxiliaryModelPackage.version,
    description:
      "为辅助请求选择模型和思考强度：标题等任务可单独指定模型，默认跟随当前会话模型。",
  },
  {
    name: "llm-pi-ai",
    plugin: PiAi,
    package: "@deepseek-ai/dsh-llm-pi-ai",
    version: piAiPackage.version,
    description:
      "Pi 供应商适配器：为 OpenAI 兼容和 Anthropic 协议提供模型调用、流式转换和工具参数解析。",
  },
  {
    name: "SystemPrompt",
    plugin: SystemPrompt,
    package: "@deepseek-ai/dsh-system-prompt",
    version: systemPromptPackage.version,
    description: "按顺序组装系统提示词：身份、技能、工具说明和上下文分段。",
  },
  {
    name: "ToolsService",
    plugin: ToolsService,
    package: "@deepseek-ai/dsh-tools",
    version: toolsPackage.version,
    description: "登记工具定义，校验参数并按作用域分发工具调用。",
  },
  {
    name: "native-tool-registry",
    plugin: NativeRegistry,
    package: "@deepseek-ai/dsh-tool-registry-native",
    version: nativeRegistryPackage.version,
    description: "把已注册的工具提供给模型原生调用，并按模型顺序收集工具结果。",
  },
  {
    name: "AgentLoop",
    plugin: AgentLoop,
    package: "@deepseek-ai/dsh-agent-loop",
    version: agentLoopPackage.version,
    description:
      "驱动 Agent 循环：模型判断、调用工具、回填结果，直到生成最终回复。",
  },
  {
    name: "llm-retry",
    plugin: LlmRetry,
    package: "@deepseek-ai/dsh-llm-retry",
    version: llmRetryPackage.version,
    description:
      "模型请求失败时按供应商策略退避重试同一环节，保留本轮提问和已完成的工具结果。",
  },
  {
    name: "session-checkpoint-policy",
    optional: true,
    package: "@deepseek-ai/dsh-session-checkpoint-policy",
    version: checkpointsPackage.version,
    description:
      "在模型请求、工具执行和步骤完成前后写入会话检查点；关闭后中断时可能丢失未落盘的进度。",
  },
  {
    name: "Storage",
    plugin: Storage,
    package: "@deepseek-ai/dsh-storage",
    version: storagePackage.version,
    description: "存储中心：登记命名存储后端，并向各业务域提供存储服务。",
  },
  {
    name: "storage-domain",
    plugin: Domain,
    package: "@deepseek-ai/dsh-storage-domain",
    version: storageDomainPackage.version,
    description:
      "领域数据存储：在存储后端上按业务域保存带校验和变更事件的数据。",
  },
  {
    name: "WorkspaceRegistry",
    plugin: WorkspaceRegistry,
    package: "@deepseek-ai/dsh-workspace",
    version: workspacePackage.version,
    description: "管理工作区及其会话的归属、置顶、归档和移动。",
  },
  {
    name: "CommandRuntime",
    plugin: CommandRuntime,
    package: "@deepseek-ai/dsh-commands",
    version: commandsPackage.version,
    description: "面向 DSH 界面登记和执行用户命令。",
  },
  {
    name: "FileUploads",
    plugin: FileUploads,
    package: "@deepseek-ai/dsh-client-file-upload",
    version: fileUploadsPackage.version,
    description: "处理浏览器文件上传：Agent 级分片接收、暂存回执和文件引用。",
  },
  {
    name: "WorkerSessionQuery",
    package: "@deepseek-ai/dsh-session-query-sqlite",
    version: sessionQueryPackage.version,
    description: "会话查询服务：为会话列表、历史和全文搜索提供 SQLite 索引。",
  },
  {
    name: "LocalFileSystem",
    plugin: LocalFileSystem,
    package: "@deepseek-ai/dsh-fs-local",
    version: fsLocalPackage.version,
    description: "提供工作区的本地文件系统读写和路径校验。",
  },
  {
    name: "WorkingDirectoryService",
    plugin: WorkingDirectory,
    package: "@deepseek-ai/dsh-working-directory",
    version: workingDirectoryPackage.version,
    description: "维护每个会话的工作目录，并持久化目录变更。",
  },
  {
    name: "SkillRegistry",
    optional: true,
    package: "@deepseek-ai/dsh-skill",
    version: skillPackage.version,
    description: "收集、合并和解析可用技能，供技能列表和按需加载使用。",
  },
  {
    name: "SessionTitleService",
    optional: true,
    package: "@deepseek-ai/dsh-session-title",
    version: sessionTitlePackage.version,
    description:
      "随对话更新标题：官方标题服务与全消息生成器，每条用户消息后通过辅助模型更新标题，手动改名后保持。",
  },
  {
    name: "TypertRegistry",
    plugin: TypertRegistry,
    package: "@deepseek-ai/dsh-typert-registry",
    version: typertRegistryPackage.version,
    description:
      "注册远程方法的类型描述和编解码器，为浏览器客户端与 Worker 之间的调用提供支撑。",
  },
  {
    name: "RemoteAccessService",
    plugin: RemoteAccess,
    package: "@deepseek-ai/dsh-api-remote-access",
    version: remoteAccessPackage.version,
    description: "校验浏览器等非所有者对远程方法的访问权限。",
  },
  {
    name: "TypertGatewayService",
    plugin: TypertGateway,
    package: "@deepseek-ai/dsh-api-gateway",
    version: gatewayPackage.version,
    description: "向浏览器暴露 DSH 远程 API 和事件流，转发会话调用。",
  },
  {
    name: "SessionController",
    plugin: SessionController,
    package: "@deepseek-ai/dsh-api-session-controller",
    version: sessionControllerPackage.version,
    description:
      "向浏览器提供会话控制：会话列表、打开、跟随、模型选择和消息发送。",
  },
];

// Optional plugins can be mounted and disposed independently: nothing else
// injects the services they provide, so toggling them never blocks the host.
const optionalMounts: Record<string, (ctx: Context) => Promise<Fiber>> = {
  "session-checkpoint-policy": async (ctx) => ctx.plugin(Checkpoints),
  SkillRegistry: async (ctx) => ctx.plugin(SkillRegistry, {}),
  SessionTitleService: async (ctx) =>
    ctx.plugin({
      name: "four-plans-session-title",
      async apply(child) {
        await child.plugin(SessionTitle, {
          fallbackMaxWords: 8,
          fallbackMaxBytes: 96,
          maxTitleBytes: 120,
        });
        await child.plugin(AllPromptsTitle, {
          targetWords: 5,
          targetCjkCharacters: 10,
          maxInputBytes: 4096,
          maxOutputTokens: 64,
          // Keep the same worst-case title wait as the old 8s auxiliary call:
          // the reply is committed only after this title settles.
          timeoutMs: 8000,
        });
      },
    }),
};

const MODES_KEY = "runtime_plugin_modes";
type RuntimePluginModes = Record<string, "on" | "off">;

function parseModes(value: string | null): RuntimePluginModes {
  if (!value) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const modes: RuntimePluginModes = {};
  for (const [name, mode] of Object.entries(parsed))
    if (name in optionalMounts && (mode === "on" || mode === "off"))
      modes[name] = mode;
  return modes;
}

async function readModes(database: Pick<D1Database, "prepare">) {
  return parseModes(
    await database
      .prepare("SELECT value FROM settings WHERE key = ?")
      .bind(MODES_KEY)
      .first<string>("value"),
  );
}

async function saveMode(
  database: Pick<D1Database, "prepare">,
  stamp: string,
  name: string,
  enabled: boolean,
) {
  await database
    .prepare(
      `INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = json_patch(settings.value, excluded.value),
       updated_at = excluded.updated_at`,
    )
    .bind(MODES_KEY, JSON.stringify({ [name]: enabled ? "on" : "off" }), stamp)
    .run();
}

export class RuntimePluginSwitches {
  private readonly fibers = new Map<string, Fiber>();
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly ctx: Context) {}

  async install(modes: RuntimePluginModes) {
    for (const [name, mount] of Object.entries(optionalMounts))
      if (modes[name] !== "off") this.fibers.set(name, await mount(this.ctx));
  }

  enabled(name: string) {
    return this.fibers.has(name);
  }

  set(name: string, enabled: boolean): Promise<void> {
    const run = this.queue.then(async () => {
      const current = this.fibers.get(name);
      if (enabled) {
        if (current) return;
        const fiber = await optionalMounts[name](this.ctx);
        this.fibers.set(name, fiber);
      } else {
        if (!current) return;
        this.fibers.delete(name);
        await current.dispose();
      }
    });
    this.queue = run.catch(() => {});
    return run;
  }
}

export async function installRuntimePlugins(
  ctx: Context,
  database: Pick<D1Database, "prepare">,
) {
  const switches = new RuntimePluginSwitches(ctx);
  await switches.install(await readModes(database));
  return switches;
}

function fixedMounted(ctx: Context, entry: CatalogEntry) {
  if (entry.plugin) return !!ctx.registry.get(entry.plugin);
  for (const runtime of ctx.registry.values())
    if (runtime.name === entry.name) return true;
  return false;
}

// Only fixed plugins are filtered by the live registry; optional plugins stay
// visible while switched off so the page can turn them back on.
export function listRuntimePlugins(
  ctx: Context,
  switches: RuntimePluginSwitches,
): RuntimePlugins {
  const plugins: RuntimePlugin[] = [];
  for (const entry of catalog) {
    const enabled = entry.optional
      ? switches.enabled(entry.name)
      : fixedMounted(ctx, entry);
    if (!entry.optional && !enabled) continue;
    plugins.push({
      name: entry.name,
      package: entry.package,
      version: entry.version,
      description: entry.description,
      fixed: !entry.optional,
      enabled,
    });
  }
  return { cordis: cordisPackage.version, plugins };
}

export async function setRuntimePluginEnabled(
  ctx: Context,
  switches: RuntimePluginSwitches,
  database: Pick<D1Database, "prepare">,
  stamp: string,
  body: unknown,
): Promise<RuntimePlugins> {
  const patch: Partial<RuntimePluginPatch> =
    body && typeof body === "object"
      ? (body as Partial<RuntimePluginPatch>)
      : {};
  const entry =
    typeof patch.name === "string"
      ? catalog.find((item) => item.name === patch.name)
      : undefined;
  if (!entry || typeof patch.enabled !== "boolean")
    throw new HttpError(400, "请提供插件名和开关状态", "invalid");
  if (!entry.optional)
    throw new HttpError(
      400,
      "固定插件由系统管理，不能修改开关",
      "fixed_plugin",
    );
  const previous = switches.enabled(entry.name);
  await switches.set(entry.name, patch.enabled);
  try {
    await saveMode(database, stamp, entry.name, patch.enabled);
  } catch (error) {
    await switches.set(entry.name, previous).catch(() => {});
    throw error;
  }
  return listRuntimePlugins(ctx, switches);
}
