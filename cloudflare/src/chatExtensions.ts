import type { PendingFile } from "./chatAttachments";
import { prepareFileTools } from "./chatFileTools";
import type {
  AiChatRole,
  AiChatSpace,
  AiChatTool,
  MascotChatSettings,
} from "../../shared/contracts";
import { personalityTuning } from "../../shared/mascotPersonalities.mjs";
import type { ExtensionSource } from "./agent/extensions";
import { roleExtension } from "./aiChatRoles";
import { prepareChatSkills } from "./aiChatSkills";
import { openingInstructions, type ChatOpening } from "./chatOpening";
import { prepareBuiltInTools } from "./chatTools";
import { diaryExtension } from "./mascotDiary";
import { loadMcpConfig } from "./mcpConfig";
import { connectMcpTools } from "./mcpTools";

function personalityExtension(settings: MascotChatSettings) {
  const tuning = personalityTuning(
    settings.personality,
    settings.personalityOverrides,
  );
  return {
    system: `用户为你选的聊天性格是「${tuning.label}」。用这种口吻回应：${tuning.voice}`,
  };
}

export function chatExtensions(
  db: Pick<D1Database, "prepare" | "batch">,
  {
    now,
    space,
    role,
    useGeneralRole,
    sessionId,
    settings,
    opening,
    tools,
    files,
    imageInput,
    includeContext,
  }: {
    now: Date;
    space: AiChatSpace;
    role: AiChatRole;
    useGeneralRole: boolean;
    sessionId?: string;
    settings: MascotChatSettings;
    opening: ChatOpening | null;
    tools: AiChatTool[];
    files?: PendingFile[];
    imageInput: boolean;
    includeContext: boolean;
  },
): ExtensionSource[] {
  const sources: ExtensionSource[] = [
    () => ({
      system:
        "你是四格计划的 AI 助手。优先回答用户当前的问题，只参考与当前问题直接相关的个人记录。用户的个人情况以用户明确说过的话或相关记录为准，助手此前的回复不能作为依据。补充建议和追问也要围绕当前话题。",
    }),
    ({ prompt }) => roleExtension(db, role, useGeneralRole, prompt, sessionId),
  ];
  if (!role.enabled || !role.id.startsWith("custom_"))
    sources.push(() => personalityExtension(settings));
  sources.push(() => ({
    system:
      "用自然、专业的语言帮助用户深入讨论。按问题需要展开，用 Markdown 段落、标题或列表组织较长回复。不要编造用户记录或替用户做医学诊断。",
  }));
  if (opening) sources.push(() => ({ system: openingInstructions(opening) }));
  if (space === "mascot") sources.push(() => diaryExtension(db, now));

  // Keep declaration order stable when the model's input window is tight.
  if (files && (files.length || sessionId))
    sources.push(({ inputBudget }) =>
      prepareFileTools(db, sessionId, files, tools, inputBudget, imageInput),
    );
  sources.push(({ inputBudget }) => prepareChatSkills(db, inputBudget));
  if (includeContext) sources.push(() => prepareBuiltInTools(db, now, tools));
  sources.push({
    connect: async ({ signal }) =>
      connectMcpTools(await loadMcpConfig(db), signal),
  });
  return sources;
}
