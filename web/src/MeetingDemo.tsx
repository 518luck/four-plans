import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { concepts } from "./meetingDecorations";
import "./meeting-demo.css";

const note =
  "小林提议 5 月 20 日上线，等评审后再定。小周负责在 5 月 16 日前提交测试报告。";

function Comparison({
  question,
  choices,
}: {
  question: string;
  choices: [label: string, outcome: string, detail: string][];
}) {
  const [index, setIndex] = useState(0);
  const [, outcome, detail] = choices[index];
  return (
    <>
      <div className="demo-question">{question}</div>
      <ToggleGroup
        aria-label={question}
        size="sm"
        value={[String(index)]}
        onValueChange={([value]) => {
          if (value !== undefined) setIndex(Number(value));
        }}
      >
        {choices.map(([label], i) => (
          <ToggleGroupItem key={label} type="button" value={String(i)}>
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <div className="demo-result" role="status">
        <strong>{outcome}</strong>
        <div>{detail}</div>
      </div>
    </>
  );
}

function SkillBudget() {
  const [count, setCount] = useState(1);
  return (
    <>
      <div className="demo-question">加载技能会占用多少上下文？</div>
      <div className="demo-budget">
        <Slider
          aria-label="已加载的技能数"
          aria-valuetext={count + " 份"}
          min={0}
          max={10}
          value={count}
          onValueChange={(value) => {
            if (typeof value === "number") setCount(value);
          }}
        />
        <span>{count} / 10 份</span>
      </div>
      <div className="demo-result" role="status">
        <strong>
          约 {(500 + count * 1000).toLocaleString("en-US")} 个 token
        </strong>
        <div>
          {count === 0
            ? "只读目录。模型知道有哪些技能，还没读到整理纪要的步骤。"
            : `目录约 500 个 token，加上 ${count} 份技能正文，每份约 1,000 个。`}
          {count === 1 && "读完纪要技能，还得另取会议原文。"}
        </div>
      </div>
    </>
  );
}

export default function MeetingDemo() {
  return (
    <Tabs className="blog-demo" defaultValue="Tool">
      <div className="demo-header">
        <span>
          <FlaskConical size={15} aria-hidden="true" />
          会议模拟
        </span>
        <TabsList aria-label="会议示例">
          {concepts.map((name) => (
            <TabsTrigger key={name} value={name} type="button">
              {name}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <TabsContent value="Tool">
        <Comparison
          question="模型从哪里拿到会议原文？"
          choices={[
            [
              "只有工具说明",
              "还看不到笔记",
              "模型知道可以用 search_notes 搜索笔记，还不知道会上说了什么。",
            ],
            ["搜索笔记", "调用 search_notes 一次，搜到「上线」", note],
            ["直接贴原文", "对话里已有原文，省去一次搜索", note],
          ]}
        />
      </TabsContent>
      <TabsContent value="Rule">
        <Comparison
          question="5 月 20 日能写进「已决定」吗？"
          choices={[
            [
              "小林提议",
              "待确认 · 5 月 20 日上线",
              "只有通过评审，提议才能记为决定。小周仍要在 5 月 16 日前提交测试报告。",
            ],
            [
              "评审通过",
              "已决定 · 5 月 20 日上线",
              "评审已确认上线日期。小周仍要在 5 月 16 日前提交测试报告。",
            ],
          ]}
        />
      </TabsContent>
      <TabsContent value="Skills">
        <SkillBudget />
      </TabsContent>
      <TabsContent value="MCP">
        <Comparison
          question="接入笔记服务后，应用拿到了什么？"
          choices={[
            [
              "发现工具",
              "tools/list 返回工具清单",
              "清单里有 search_notes 和它的参数说明。此时应用还没有搜索任何会议记录。",
            ],
            [
              "未获授权",
              "应用没有发出搜索请求",
              "工具出现在清单里，仍需获得使用权限。此时模型读不到笔记。",
            ],
            ["获准并调用", "tools/call 返回匹配的原文", note],
          ]}
        />
      </TabsContent>
    </Tabs>
  );
}
