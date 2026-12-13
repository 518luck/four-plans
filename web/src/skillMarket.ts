import type { MarketSkill, SkillReference } from "../../shared/contracts";

export const sources = {
  all: "全部来源",
  "skills.sh": "skills.sh",
  clawhub: "ClawHub",
  github: "GitHub",
};

export type MarketSource = keyof typeof sources;
export const repositories = [
  { value: "anthropics/skills", label: "Anthropic" },
  { value: "JimLiu/baoyu-skills", label: "宝玉" },
  { value: "mattpocock/skills", label: "Matt Pocock" },
  { value: "coreyhaines31/marketingskills", label: "Marketing Skills" },
];

// Keep descriptions tied to the publisher, not just the often shared skill name.
const descriptions = new Map(
  Object.entries({
    "vercel-labs/skills/find-skills":
      "根据你要完成的任务，查找可用的技能和安装方式。",
    "vercel-labs/agent-browser/agent-browser":
      "用命令行浏览网页、填写表单、截图和提取内容。",
    "designed-by-ai/skills/design-mobile-apps":
      "为移动应用设计界面、布局和交互。",
    "heygen-com/hyperframes/hyperframes-cli":
      "使用 HyperFrames 命令行创建、预览和渲染视频。",
    "heygen-com/hyperframes/hyperframes":
      "用 HTML、CSS 和 JavaScript 制作视频动画。",
    "mattpocock/skills/grill-me": "逐步追问方案细节，找出尚未明确的设计决策。",
    "mattpocock/skills/tdd": "通过测试驱动开发，逐步实现和重构功能。",
    "anthropics/skills/academy-guide":
      "根据使用 Claude 时遇到的问题，推荐相应的课程和教程。",
    "anthropics/skills/discernment-nudge":
      "提醒读者复核建议、计划和分析中的关键假设。",
    "anthropics/skills/algorithmic-art":
      "用代码生成可交互的艺术图案，调整随机种子和视觉参数。",
    "anthropics/skills/brand-guidelines":
      "在文档和设计中应用 Anthropic 的品牌配色与字体。",
    "anthropics/skills/canvas-design":
      "创作海报、插画等静态作品，输出 PNG 或 PDF。",
    "anthropics/skills/claude-api": "使用 Claude API 构建应用和集成。",
    "anthropics/skills/doc-coauthoring": "协作撰写提案、技术文档和决策记录。",
    "anthropics/skills/docx": "创建、编辑并排版 Word 文档。",
    "anthropics/skills/frontend-design": "设计并实现网页、应用界面和前端组件。",
    "anthropics/skills/internal-comms": "撰写内部周报、项目进展和团队通知。",
    "anthropics/skills/mcp-builder": "开发让助手连接外部服务的 MCP 服务器。",
    "anthropics/skills/pdf": "提取 PDF 文字和表格，合并、拆分或填写文档。",
    "anthropics/skills/pptx": "创建和编辑演示文稿，整理幻灯片内容。",
    "anthropics/skills/skill-creator": "编写、改进并评估自定义技能。",
    "anthropics/skills/xlsx": "整理电子表格，编写公式并分析数据。",
    "JimLiu/baoyu-skills/baoyu-post-to-wechat":
      "将文章或图文内容发布到微信公众号。",
    "JimLiu/baoyu-skills/baoyu-article-illustrator":
      "分析文章结构，找出适合配图的位置并生成插图。",
    "JimLiu/baoyu-skills/baoyu-infographic": "把信息整理成可视化信息图。",
    "heygen-com/hyperframes/media-use": "在视频项目中处理和使用媒体素材。",
    "flowkit-labs/skills/reddit-automation":
      "通过工具自动处理 Reddit 上的任务。",
    "oswalpalash/ontology": "用结构化知识图谱记录对象及其关系。",
    "tokauthai/skillscan": "扫描技能文件，查找可疑指令和潜在风险。",
    "halthelobster/proactive-agent":
      "帮助助手主动跟进任务，并维护跨会话的工作记录。",
    "pskoett/self-improving-agent":
      "记录错误、反馈和纠正方法，供助手回顾并改进后续任务。",
    "spclaudehome/skill-vetter": "检查第三方技能的来源、权限和可疑指令。",
    "ivangdavila/self-improving": "回顾任务表现，记录经验和可复用的改进方法。",
    "steipete/github": "用 GitHub 命令行管理议题、拉取请求和工作流。",
    "steipete/gog": "通过命令行管理 Google 邮箱、日历、云盘和文档。",
    "steipete/weather": "查询当前天气和未来预报。",
  }),
);

export function publisher(ref: SkillReference) {
  if (ref.source === "clawhub") return `@${ref.owner}/${ref.slug}`;
  return ref.source === "github" ? ref.repo : ref.publisher;
}

export function siteOnly(ref: SkillReference) {
  return ref.source === "skills.sh" && !ref.publisher.includes("/");
}

export function skillUrl(ref: SkillReference) {
  if (ref.source === "clawhub")
    return `https://clawhub.ai/${ref.owner}/skills/${ref.slug}`;
  if (ref.source === "skills.sh")
    return `https://skills.sh/${siteOnly(ref) ? "site/" : ""}${ref.publisher}/${ref.slug}`;
  const path = ref.path.split("/").map(encodeURIComponent).join("/");
  return `https://github.com/${ref.repo}/blob/${ref.ref}/${path}`;
}

export function skillDescription({
  reference: ref,
  displayName,
  summary,
}: MarketSkill) {
  const id =
    ref.source === "clawhub"
      ? `${ref.owner}/${ref.slug}`
      : `${publisher(ref)}/${ref.source === "github" ? displayName : ref.slug}`;
  return (
    descriptions.get(id) ||
    summary ||
    (siteOnly(ref)
      ? "由独立网站发布，前往 skills.sh 查看原文和使用说明。"
      : `来自 ${id.split("/")[0]} 的技能，预览可查看使用说明。`)
  );
}

export function mergeSkills(pages: MarketSkill[][]) {
  const merged = new Map<string, MarketSkill>();
  for (let i = 0; i < Math.max(...pages.map((p) => p.length)); i++) {
    for (const page of pages) {
      const skill = page[i];
      if (skill) merged.set(skillUrl(skill.reference), skill);
    }
  }
  return [...merged.values()];
}
