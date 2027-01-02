import type { Context, Plugin } from "@deepseek-ai/cordis";
import type { RuntimePlugin, RuntimePlugins } from "../../shared/contracts";

import cordisPackage from "@deepseek-ai/cordis/package.json" with { type: "json" };
import AgentRegistry from "@deepseek-ai/dsh-agent";
import agentPackage from "@deepseek-ai/dsh-agent/package.json" with { type: "json" };
import AgentLoop from "@deepseek-ai/dsh-agent-loop";
import agentLoopPackage from "@deepseek-ai/dsh-agent-loop/package.json" with { type: "json" };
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
// order. `runtimeName` covers plugins whose class is defined in four-plans
// rather than exported by the package (the session query engine subclass).
type MountedPlugin =
  | { plugin: Plugin; package: string; version: string }
  | { runtimeName: string; package: string; version: string };

const catalog: MountedPlugin[] = [
  {
    plugin: PersistedSessionData,
    package: "@deepseek-ai/dsh-session-data-persisted",
    version: persistedSessionDataPackage.version,
  },
  {
    plugin: SessionStore,
    package: "@deepseek-ai/dsh-session-store",
    version: sessionStorePackage.version,
  },
  {
    plugin: SessionProjections,
    package: "@deepseek-ai/dsh-session-projection",
    version: sessionProjectionsPackage.version,
  },
  {
    plugin: AgentRegistry,
    package: "@deepseek-ai/dsh-agent",
    version: agentPackage.version,
  },
  {
    plugin: LlmRuntime,
    package: "@deepseek-ai/dsh-llm",
    version: llmPackage.version,
  },
  {
    plugin: PiAi,
    package: "@deepseek-ai/dsh-llm-pi-ai",
    version: piAiPackage.version,
  },
  {
    plugin: SystemPrompt,
    package: "@deepseek-ai/dsh-system-prompt",
    version: systemPromptPackage.version,
  },
  {
    plugin: ToolsService,
    package: "@deepseek-ai/dsh-tools",
    version: toolsPackage.version,
  },
  {
    plugin: NativeRegistry,
    package: "@deepseek-ai/dsh-tool-registry-native",
    version: nativeRegistryPackage.version,
  },
  {
    plugin: AgentLoop,
    package: "@deepseek-ai/dsh-agent-loop",
    version: agentLoopPackage.version,
  },
  {
    plugin: Checkpoints,
    package: "@deepseek-ai/dsh-session-checkpoint-policy",
    version: checkpointsPackage.version,
  },
  {
    plugin: Storage,
    package: "@deepseek-ai/dsh-storage",
    version: storagePackage.version,
  },
  {
    plugin: Domain,
    package: "@deepseek-ai/dsh-storage-domain",
    version: storageDomainPackage.version,
  },
  {
    plugin: WorkspaceRegistry,
    package: "@deepseek-ai/dsh-workspace",
    version: workspacePackage.version,
  },
  {
    plugin: CommandRuntime,
    package: "@deepseek-ai/dsh-commands",
    version: commandsPackage.version,
  },
  {
    plugin: FileUploads,
    package: "@deepseek-ai/dsh-client-file-upload",
    version: fileUploadsPackage.version,
  },
  {
    runtimeName: "WorkerSessionQuery",
    package: "@deepseek-ai/dsh-session-query-sqlite",
    version: sessionQueryPackage.version,
  },
  {
    plugin: LocalFileSystem,
    package: "@deepseek-ai/dsh-fs-local",
    version: fsLocalPackage.version,
  },
  {
    plugin: WorkingDirectory,
    package: "@deepseek-ai/dsh-working-directory",
    version: workingDirectoryPackage.version,
  },
  {
    plugin: SkillRegistry,
    package: "@deepseek-ai/dsh-skill",
    version: skillPackage.version,
  },
  {
    plugin: SessionTitle,
    package: "@deepseek-ai/dsh-session-title",
    version: sessionTitlePackage.version,
  },
  {
    plugin: TypertRegistry,
    package: "@deepseek-ai/dsh-typert-registry",
    version: typertRegistryPackage.version,
  },
  {
    plugin: RemoteAccess,
    package: "@deepseek-ai/dsh-api-remote-access",
    version: remoteAccessPackage.version,
  },
  {
    plugin: TypertGateway,
    package: "@deepseek-ai/dsh-api-gateway",
    version: gatewayPackage.version,
  },
  {
    plugin: SessionController,
    package: "@deepseek-ai/dsh-api-session-controller",
    version: sessionControllerPackage.version,
  },
];

function runtimeOf(ctx: Context, entry: MountedPlugin) {
  if ("plugin" in entry) return ctx.registry.get(entry.plugin);
  for (const runtime of ctx.registry.values())
    if (runtime.name === entry.runtimeName) return runtime;
  return undefined;
}

// Read-only view of the DSH plugins actually mounted in this Cordis host.
// Entries missing from the registry are skipped, so the list follows the
// live host instead of the installed package set.
export function listRuntimePlugins(ctx: Context): RuntimePlugins {
  const plugins: RuntimePlugin[] = [];
  for (const entry of catalog) {
    const runtime = runtimeOf(ctx, entry);
    const name = runtime?.name ?? ("runtimeName" in entry && entry.runtimeName);
    if (!runtime || !name) continue;
    plugins.push({ name, package: entry.package, version: entry.version });
  }
  return { cordis: cordisPackage.version, plugins };
}
