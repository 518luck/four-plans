import { ArrowUpRight } from "lucide-react";
import { Step } from "./ChatPrinciple";
import { loopCategories } from "./agentLoopPositions";

const sources = [
  [
    "OpenAI · Agent 循环",
    "https://openai.com/index/unrolling-the-codex-agent-loop/",
  ],
  [
    "Agent Skills · 渐进式加载",
    "https://agentskills.io/specification#progressive-disclosure",
  ],
  [
    "DeepSeek · 工具调用",
    "https://api-docs.deepseek.com/zh-cn/guides/tool_calls/",
  ],
  [
    "MCP · 工具发现与调用",
    "https://modelcontextprotocol.io/specification/2025-06-18/server/tools",
  ],
];

export default function AgentLoopGuide() {
  return (
    <div className="loop-guide">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <div className="loop-legend flex flex-wrap gap-x-4 gap-y-1">
          {Object.entries(loopCategories).map(([key, { icon: Icon, name }]) => (
            <span
              key={key}
              data-category={key}
              className="inline-flex items-center gap-1"
            >
              <Icon aria-hidden="true" className="size-3.5" />
              {name}
            </span>
          ))}
        </div>
        <p>
          点节点标题切换示例步骤，点彩色标签查看接入位置和清单。演示不执行工具，实际调用请看聊天「轨迹」。
        </p>
      </div>
      <Step
        step="loopContext"
        title="模型能看到哪些上下文？"
        guide="查看系统如何准备页面信息、对话历史与工具声明，再组装每次模型请求。"
      >
        <p>
          上下文是模型这一次能看到的信息。系统保留本次提问、必要指令和本轮的工具调用与结果，按剩余空间加入历史和摘要。允许结合上下文时，还可以附上提问页面的名称和北京时间。「感知范围」的勾选只用于展示页面关联，不授予工具权限。
        </p>
      </Step>
      <Step
        step="loopSkill"
        title="Skill 什么时候进入上下文？"
        guide="从技能目录的生成，到 skill 加载内容，再到 run_skill 检查技能是否已加载。"
      >
        <p>
          先把可用技能的名称和描述放进提示词。模型选中技能后，用{" "}
          <code>skill</code> 加载 <code>SKILL.md</code> 并用 <code>skill_content</code> 包装
          ，指令作为工具结果进入下一次请求。需要参考文件时，再指定{" "}
          <code>path</code> 读取。
        </p>
        <p>
          在支持沙盒的普通聊天中，模型可以请求 <code>run_skill</code>{" "}
          执行代码。要挂载指定技能，须在本轮先读取它的指令。「四格计划」内置技能只供查阅。
        </p>
      </Step>
      <Step
        step="toolDispatch"
        title="工具在哪一步接入？"
        guide="查看工具如何按预算加入请求，参数通过校验后如何执行，以及结果如何写回本轮消息。"
      >
        <p>
          请求模型前，系统根据聊天场景、开关、权限和剩余空间提供工具名称、用途和参数格式。模型发出调用请求后，四格计划校验参数、检查重复调用，再交给对应工具执行。
        </p>
        <dl>
          <dt>站内查询</dt>
          <dd>
            <code>read_plans</code> 查询近期计划，<code>read_quit_summary</code>{" "}
            查询戒烟进度。调用时才读取对应记录。
          </dd>
          <dt>计划操作</dt>
          <dd>
            <code>create_plan</code> 随成功回复保存新计划。修改已有计划时，先用{" "}
            <code>read_plan_board</code> 定位，再用 <code>update_plan</code>、
            <code>set_plan_completion</code> 或 <code>set_plan_state</code>{" "}
            生成草案，确认后生效。
          </dd>
          <dt>多云对话</dt>
          <dd>
            <code>read_history</code> 按权限检索历史，
            <code>propose_reschedule</code> 生成待确认的改期草案。
          </dd>
          <dt>会话附件</dt>
          <dd>
            有附件时，模型可按需用 <code>ls</code> 列出文件、<code>grep</code>{" "}
            搜索片段、<code>read</code> 读取内容。
          </dd>
          <dt>MCP 服务</dt>
          <dd>
            系统向已启用的服务查询工具清单，只保留已授权且未明确标为可写的工具。模型选中后才发起远程工具调用，结果沿同一条路径返回。
          </dd>
        </dl>
      </Step>
      <Step
        step="loopDecision"
        title="一次提问会循环几次？"
        guide="查看 DeepSeek Harness 如何识别工具调用、执行一批工具，以及何时进入下一步或停止。"
      >
        <p>
          次数取决于模型是否继续请求工具。一次可以请求多个工具。系统把调用和结果配对，再交给模型判断。模型给出正文且没有新的工具请求时，正常结束。用户取消、超时、重复调用保护或无法恢复的错误也可能终止本轮。
        </p>
      </Step>
      <div className="loop-sources">
        <strong>参考资料</strong>
        {sources.map(([name, href]) => (
          <a key={href} href={href} target="_blank" rel="noreferrer">
            {name}
            <ArrowUpRight aria-hidden="true" />
          </a>
        ))}
      </div>
    </div>
  );
}
