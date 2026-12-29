import { readFileSync } from "node:fs";

// 在构建时按代码定位节选，浏览器只收到展示的片段和对应行号。
function sourceFile(name: string, base = "cloudflare/src/") {
  const file = base + name;
  const lines = readFileSync(
    new URL("../../" + file, import.meta.url),
    "utf8",
  ).split(/\r?\n/);
  return (from: RegExp, through = from) => {
    const start = lines.findIndex((line) => from.test(line));
    const end = lines.findIndex((line, i) => i >= start && through.test(line));
    if (start < 0 || end < 0)
      throw new Error(`找不到扩展源码片段 ${file} · ${from} … ${through}`);
    const block = lines.slice(start, end + 1);
    const indent = Math.min(
      ...block.filter(Boolean).map((line) => line.search(/\S/)),
    );
    return {
      file,
      start: start + 1,
      end: end + 1,
      code: block.map((line) => line.slice(indent)).join("\n"),
    };
  };
}

const chat = sourceFile("aiChat.ts");
const title = sourceFile("chatTitle.ts");
const auxiliary = sourceFile("chatAuxiliary.ts");
const compact = sourceFile("chatCompaction.ts");
const summary = sourceFile("chatSummary.ts");
const windows = sourceFile("chatWindow.mts", "shared/");
const templates = sourceFile("summaryTemplates.ts", "shared/");
const summarizer = sourceFile(
  "summarizer.ts",
  "cloudflare/node_modules/@deepseek-ai/dsh-compaction-basic/src/",
);
const toolBatch = sourceFile("agent/tools.ts");
const dsh = sourceFile(
  "agent.ts",
  "cloudflare/node_modules/@deepseek-ai/dsh-agent-loop/src/",
);
const loop = sourceFile("agent/loop.ts");
const business = sourceFile("chatSessions/business.ts");
const model = sourceFile("chatModel.ts");
const streams = sourceFile("chatStreams.ts");
const mcp = sourceFile("mcpTools.ts");
const mcpConfig = sourceFile("mcpConfig.mts", "shared/");
const connections = sourceFile("mcpConnections.ts", "web/src/");
const extensions = sourceFile("chatExtensions.ts");
const skills = sourceFile("aiChatSkills.ts");
const sandbox = sourceFile("skillSandbox.ts");
const tools = sourceFile("chatTools.ts");
const trajectory = sourceFile("chatTrajectory.ts");
const traceStream = sourceFile("trajectory/stream.ts", "web/src/");
const reply = sourceFile("trajectory.ts", "shared/");
const activity = sourceFile("ChatToolSummary.tsx", "web/src/");
const plans = sourceFile("planTools.ts");
const parameters = sourceFile("chatToolParameters.ts", "shared/");
const boardTools = sourceFile("boardTools.ts");
const changes = sourceFile("boardChanges.ts");
const tasks = sourceFile("tasks.ts");
const app = sourceFile("App.tsx", "web/src/");
const proposal = sourceFile("planProposal.ts");
const history = sourceFile("mascotHistory.ts");
const files = sourceFile("chatFileTools.ts");
const attachments = sourceFile("chatAttachments.ts");
const talk = sourceFile("mascotSmallTalk.ts");
const care = sourceFile("mascotCare.ts");
const diary = sourceFile("mascotDiary.ts");
const schedule = sourceFile("scheduledTasks.ts");
const reminders = sourceFile("reminders.ts");
const advice = sourceFile("quitAdvice.ts");
const coach = sourceFile("quitCoach.ts");
const reminderDispatch = [
  schedule(/^export async function runScheduledTasks/, /^}/),
  reminders(/^export async function sendScheduledReminders/, /^}/),
];
export const chatExtensionSource = {
  outsideCare: [
    talk(/const care =$/, /: \[\];/),
    care(/const cutoff =/, /^  \];/),
    talk(/while \(chatTextTokens/, /const raw = await requestLlmText/),
    talk(/const decision = care/, /if \(!decision\)/),
    talk(/^    topic &&/, /proof: await smallTalkProof/),
    care(/async function reserve/, /^  }/),
  ],
  outsidePersonal: [
    care(/const cutoff =/, /^  \];/),
    care(/^async function recentPersonalDiary/, /^}/),
    talk(/近期记录: care\.records/),
  ],
  outsideDiary: [
    talk(/const diary =/, /: \[\];/),
    diary(/^export const visibleDiaryDraft/, /^}/),
    diary(/^export async function loadWelcomeDiary/, /^}/),
    talk(/多云日记: diary/),
  ],
  outsideWrite: [
    schedule(/^export async function runScheduledTasks/, /^}/),
    schedule(
      /^export async function runDiaryTask/,
      /written = await writeMascotDiary/,
    ),
    sourceFile("mascotDiaryWriter.ts")(
      /^export async function writeMascotDiary/,
      /^}/,
    ),
  ],
  outsidePlan: [
    ...reminderDispatch,
    reminders(/if \(!settings.enabled/, /if \(!claimed.meta.changes\)/),
    reminders(/^      await sendFeishuNotification/, /^  }$/),
    reminders(/const codes =/, /if \(!codes.length/),
  ],
  outsideFollowup: [
    ...reminderDispatch,
    reminders(/^async function checkAndSendQuitFollowups/, /^}/),
    coach(/^const FOLLOWUP_MS/),
    coach(/^export async function sendDueQuitFollowups/, /^}/),
  ],
  outsideAdvice: [
    advice(/^export async function generateQuitAdvice/, /^}/),
    advice(/^async function requestAiAdvice/, /const cleaned =/),
    sourceFile("QuitAdviceCard.tsx", "web/src/")(
      /if \(aiEnabled\) void loadAdvice/,
      /visibilitychange.*scheduleNext/,
    ),
  ],
  outsideRescue: [
    coach(/const safetyResponse =/, /if \(safetyResponse\)/),
    coach(/const history: StoredSuggestion/, /return respond\(current, true\)/),
    coach(/const suggestion = await generateRescueSuggestion/, /^  \);/),
    advice(/for \(let attempt =/, /: user,/),
    advice(/if \(!context.recent.some/, /^}/),
    coach(/^const FOLLOWUP_MS/),
    coach(/INSERT INTO quit_coach_episodes/, /nowMs \+ FOLLOWUP_MS/),
  ],
  titleTrigger: [
    chat(/const newChat =/),
    chat(/const titleTool =/, /: undefined;$/),
  ],
  titleRequest: [
    title(/^export async function generateChatTitle/, /const user =/),
    title(/const settle =/, /^    \}\);$/),
    auxiliary(/const refresh = await installLlm/, /^  }$/),
    auxiliary(/const chunks = ctx.llm.stream/, /^    \}\);$/),
  ],
  titleResult: [
    title(/const line = result/, /^\}$/),
    chat(/const firstSentence =/, /\.join\(""\);/),
  ],
  compactTrigger: [
    windows(/^export const DEFAULT_COMPACTION_SETTINGS/, /^};/),
    windows(/^export function modelWindow/, /^}/),
    windows(/^export function compactionPlan/, /^}/),
    model(/^export function chatModelLimits/, /^}/),
    compact(/^function historyEstimate/, /^}/),
    compact(/const estimated = historyEstimate/, /^  }$/),
  ],
  compactRetention: [
    compact(/^function retainedStart/, /^}/),
    compact(/const visible = filtered.history/, /if \(!boundary/),
  ],
  compactSummary: [
    templates(/^export const summaryTemplates/, /^\];/),
    summary(/^const system =/, /^}/),
    model(/^  function summaryModel\(/, /^  }/),
    auxiliary(
      /const result = await summarizeWithLlm/,
      /return extractTextContent/,
    ),
    summarizer(/^const COMPACTION_INSTRUCTION/, /^\].join/),
    summarizer(/^export async function summarizeWithLlm/, /^}/),
    chat(/if \(context\?\.checkpoint\) \{/, /^    \}$/),
  ],
  watchdogLoop: [
    streams(/export const chatTimeout =/),
    model(/const timeout = AbortSignal\.timeout/, /const toolRunSignal =/),
    model(/signal: toolRunSignal/),
    loop(/const stop = .*agent\.cancel/),
    loop(/signal\?\.addEventListener/, /removeEventListener/),
    business(/await first\.turn\.enqueue/, /await agent\.whenIdle/),
    dsh(
      /const result = await this.loopCtx.tools.execute/,
      /maxParallelToolCalls, toolStep/,
    ),
  ],
  watchdogKey: [
    toolBatch(/^function callKey/, /^\}$/),
    toolBatch(/const attempts = new Map/, /^\s*>\(\);$/),
    toolBatch(/beforeToolCall:/, /^    \},$/),
  ],
  watchdogResult: [
    model(/refreshableTools: \[/),
    toolBatch(/afterToolCall:/, /^    \},$/),
    toolBatch(/if \(isError && !validated/, /^      \}$/),
  ],
  toolSummaryEvents: [
    toolBatch(/\(partialResult\) =>/, /toolProgress/),
    toolBatch(/if \(event.type === "tool\/call"/, /trajectory\?\.toolEnd/),
    trajectory(/function publish\(record:/, /^  }/),
    trajectory(/function toolStart\(/, /^  function auxiliary/),
  ],
  toolSummaryRecords: [
    traceStream(/function replace\(run:/, /^  }/),
    reply(/^export function replyToolCalls/, /^}/),
  ],
  toolSummaryGroups: [
    loop(/const full = contentText/, /completed \+= full/),
    trajectory(/record\.replyOffset =/),
    activity(/^function groupToolCalls/, /^}/),
    activity(/^const actions =/, /^}/),
    activity(/^function summarize/, /^}/),
  ],
  toolSummaryHistory: [
    chat(/toolCalls: replyToolCalls/),
    chat(/\(SELECT json_group_array\(/, /AS reply_records_json/),
  ],
  mcpDiscovery: [
    mcpConfig(/^export function isActiveMcpServer/, /^}/),
    mcp(/const client = new Client/, /^  }\);$/),
    mcp(/await client\.connect/, /return \{ client, close, tools \}/),
  ],
  mcpPermissions: [
    mcpConfig(/^const publicWeatherEndpoints/, /^}/),
    connections(/^export function sameMcpConnection/, /^}/),
    connections(/if \(!sameMcpConnection/, /server\.allowedTools =/),
    mcp(/const allowedTools = new Set/, /^      };/),
  ],
  mcpDeclaration: [mcp(/const prefix = /, /parameters: tool\.inputSchema,/)],
  mcpCall: [
    mcp(/const callTimeout =/),
    mcp(/execute: async \(_id, args, toolSignal\)/, /^        },$/),
  ],
  loopContext: [
    chat(/else if \(includeProductSkill\)/, /^    }\)\);$/),
    sourceFile("chatAgent.ts")(/return ext\.prepare\(/, /^      \);$/),
    loop(/const input = \[\.\.\.baseMessages/, /^      };/),
  ],
  loopSkill: [
    skills(/SELECT name, description FROM ai_chat_skills/),
    skills(/if \(includeProductSkill &&/, /^  }$/),
    skills(/toolPrompt: catalog\.length/, /: undefined,/),
    skills(/name: "load_skill"/, /读取技能说明或用 path/),
    skills(/if \(name === productSkillName\) \{/, /^      }$/),
    skills(/let instructions = loaded\.instructions/, /^        }\);/),
    skills(/instructions = skillPage/, /^      };/),
    skills(/const tools: AgentTool\[\] = catalog/, /^    \);$/),
    sandbox(/name: "run_skill"/, /label:/),
    sandbox(/const pack = job\.name/),
  ],
  loopDecision: [
    dsh(/if \(finish\.kind === 'max-tokens'/, /return result\.concluded/),
    dsh(/if \(turnEnds && this\.inbox.* break$/, /target = 'next-step'/),
  ],
  toolDispatch: [
    sourceFile("agent/extensions.ts")(
      /const \{ name, description, parameters }/,
      /tools\.push\(tool\)/,
    ),
    toolBatch(/agent.ctx.tools.register/, /host: "independent"/),
    toolBatch(/const validation = validator.validate/, /return safe;/),
    toolBatch(/messages.push\(\{/, /^      \}\);/),
  ],
  queryTools: [
    extensions(/if \(includeContext\) sources\.push/),
    tools(/^const builtIns:/, /^};/),
    tools(/^export function prepareBuiltInTools/, /^}/),
  ],
  recentPlans: [
    plans(/^export const recentPlans/, /^};/),
    sourceFile("tasks.ts")(/^export const taskOrder/),
    plans(/^async function readPlans/, /^}/),
  ],
  boardEntry: [
    chat(/const boardTurn:/, /sessionToken.*includeContext/),
    extensions(/if \(includeContext && boardTurn/, /prepareBoardTools/),
    boardTools(/const canRead =/, /const result = await execute/),
  ],
  boardRead: [
    boardTools(/if \(name === "read_plan_board"/, /return readPage/),
    sourceFile("board.ts")(
      /const placement = taskPlacement/,
      /buckets\[placement\].push/,
    ),
    boardTools(/^function readPage/, /^}/),
  ],
  boardEdit: [
    boardTools(/^function editPatch/, /^}/),
    boardTools(/const entry = seen.get/, /onDraft\(draft\)/),
    changes(/^export async function decideBoardChanges/, /^}/),
    tasks(/^export function editStatement/, /^}/),
  ],
  boardRemove: [
    boardTools(/const entry = seen.get/, /onDraft\(draft\)/),
    changes(/^export async function decideBoardChanges/, /^}/),
    tasks(/^export function shelveStatement/, /^}/),
    tasks(/^export function trashStatement/, /^}/),
  ],
  boardTag: [
    boardTools(/if \(name === "create_plan_tag"/, /^    }$/),
    sourceFile("tags.ts")(/^export function buildTag/, /^}/),
    chat(/if \(boardTurn\?\.tag\)/, /await db\.batch<SessionRow>/),
  ],
  boardCutoff: [
    boardTools(/if \(name === "set_recurring_cutoff"/, /draft.cutoff =/),
    changes(/if \(draft.cutoff\)/, /const \[saved\] = await db.batch/),
    sourceFile("recurringTasks.ts")(/^export function cutoffStatements/, /^}/),
  ],
  boardView: [
    boardTools(/if \(name === "show_plan_board" \|\|/, /^    }$/),
    chat(/boardView: boardTurn/),
    app(/^  function applyBoardView/, /^  }$/),
  ],
  boardQuote: [
    boardTools(/if \(name === "show_plan_board" \|\|/, /^    }$/),
    app(/^  async function refreshQuote/, /^  }$/),
    sourceFile("routes/quotes.ts")(/let quoteText:/, /const written =/),
  ],
  quitProgress: [
    sourceFile("quitSummary.ts")(/const \[profileRow,/, /^  \]\);/),
    tools(/^async function readQuitSummary/, /^}/),
  ],
  createPlanTool: [
    chat(/const allowCreate =/, /: includeContext;/),
    chat(/^    onCreatePlan:/, /: undefined,/),
    extensions(/const enabled =/, /createPlanTool\(now/),
    plans(/name: "create_plan"/, /parameters: createPlanParameters/),
    parameters(/^export const createPlanParameters/, /required: \["title"/),
  ],
  savePlan: [
    plans(/if \(created\)/, /onCreate\(task\)/),
    chat(/writes\.push\(\.\.\.saveMessages/, /await db\.batch<SessionRow>/),
  ],
  historyTools: [
    extensions(/if \(includeContext && space === "mascot"/, /^  }$/),
    history(/const sources =/, /const size =/),
  ],
  searchHistory: [
    history(/if \(!sources\.includes/, /\.all<Row>\(\);/),
    history(/const at =/, /const excerpt =/),
    history(/nextOffset: chars\.length/, /return \{ content:/),
  ],
  rescheduleDraft: [
    proposal(/^const movable =/, /recurring_id=/),
    proposal(/name: "propose_reschedule"/, /parameters: rescheduleParameters/),
    parameters(/^export const rescheduleParameters/, /maxItems: 6/),
    proposal(/const draft = moves\.map/, /onDraft\(\{ state: "pending"/),
    proposal(/const claim = db/, /const \[saved\] = await db\.batch/),
  ],
  attachmentTools: [
    extensions(/if \(files &&/, /^    \);/),
    files(/const enabled = catalog\.filter/, /parameters: fileToolParameters/),
  ],
  listFiles: [
    attachments(/^export function fileInfo/, /^}/),
    files(/if \(name === "ls"\)/, /^        }\);/),
    attachments(/^export async function listAttachments/, /^}/),
  ],
  searchFiles: [
    files(/const current = pending\.find/, /if \(name === "grep"\)/),
    files(/^function grepLines/, /^}/),
  ],
  readFile: [
    attachments(/^const matchFile =/, /^}/),
    files(
      /if \(kind === "image" \|\| args\.page/,
      /: readLines\(lines, args, budget\)/,
    ),
    files(/if \(chars\.length - start > available\)/, /^  return out\.join/),
  ],
};
