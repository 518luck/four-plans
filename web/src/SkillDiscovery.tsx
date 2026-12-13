import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldGroup } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { toast } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  ArrowLeft,
  BookOpen,
  Clock3,
  Compass,
  Download,
  ExternalLink,
  Flame,
  Search,
  TrendingUp,
} from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import type {
  AiChatSkillPreview,
  AiChatSkillSummary,
  MarketSkill,
  SkillPage,
} from "../../shared/contracts";
import {
  ApiError,
  discoverSkills,
  importAiChatSkill,
  previewSkill,
} from "./api";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import Modal from "./Modal";
import SelectField from "./SelectField";
import {
  mergeSkills,
  siteOnly,
  publisher,
  repositories,
  skillDescription,
  skillUrl,
  sources,
  type MarketSource,
} from "./skillMarket";

const sorts = [
  { value: "downloads", label: "热门榜", Icon: Flame },
  { value: "trending", label: "趋势榜", Icon: TrendingUp },
  { value: "newest", label: "最新发布", Icon: Clock3 },
];

const topics = [
  { value: "", label: "按主题搜索" },
  { value: "office", label: "办公" },
  { value: "writing", label: "写作" },
  { value: "coding", label: "编程" },
  { value: "design", label: "设计" },
  { value: "lifestyle", label: "生活" },
  { value: "productivity", label: "效率" },
  { value: "data analysis", label: "数据分析" },
];

const categories = [
  { value: "", label: "全部分类" },
  { value: "productivity", label: "办公效率" },
  { value: "creative", label: "创意设计" },
  { value: "development", label: "编程开发" },
  { value: "lifestyle", label: "日常生活" },
  { value: "research", label: "研究分析" },
  { value: "knowledge", label: "知识管理" },
  { value: "automation", label: "自动化" },
  { value: "communication", label: "沟通协作" },
  { value: "agents", label: "智能体" },
  { value: "integrations", label: "服务集成" },
  { value: "operations", label: "运维" },
  { value: "security", label: "安全" },
  { value: "finance", label: "财务" },
  { value: "other", label: "其他" },
];

const sites = [
  ["SkillsMP", "https://skillsmp.com/"],
  ["skills.rest", "https://skills.rest/"],
  ["Awesome Agent Skills", "https://github.com/VoltAgent/awesome-agent-skills"],
  ["Marketing Skills", "https://marketing-skills.com/"],
];

type Props = {
  skills: AiChatSkillSummary[];
  onUnauthorized: () => void;
  onImported: (skill: AiChatSkillSummary) => void;
  onClose: () => void;
};

function SkillSource({ reference: ref }: MarketSkill) {
  return (
    <a
      className="skill-source"
      href={skillUrl(ref)}
      target="_blank"
      rel="noopener noreferrer"
    >
      {publisher(ref)} <ExternalLink aria-hidden="true" />
    </a>
  );
}

export default function SkillDiscovery(props: Props) {
  const [source, setSource] = useState<MarketSource>("all");
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("downloads");
  const [category, setCategory] = useState("");
  const [repo, setRepo] = useState(repositories[0].value);
  const [selected, setSelected] = useState<MarketSkill | null>(null);
  const link = /^https?:\/\//i.test(query);
  const feeds: Record<string, string>[] = [];
  if (link) feeds.push({ source: "github", link: query });
  else {
    if ((source === "all" || source === "skills.sh") && sort !== "newest")
      feeds.push({ source: "skills.sh", q: query, sort });
    if (source === "all" || source === "clawhub")
      feeds.push({ source: "clawhub", q: query, sort, category });
    if ((source === "all" || source === "github") && sort === "downloads")
      feeds.push({ source: "github", link: `https://github.com/${repo}` });
  }

  function search(text: string) {
    const value = text.trim();
    if (/^https?:\/\//i.test(value)) setSource("github");
    setInput(value);
    setQuery(value);
    setSort("downloads");
    setCategory("");
  }

  return (
    <section className="skill-market">
      <header className="ai-chat-catalog-heading">
        <h1>技能市场</h1>
        <p>搜索技能，或粘贴 GitHub 公开仓库、目录或 SKILL.md 链接。</p>
        <Button size="sm" variant="outline" onClick={props.onClose}>
          <ArrowLeft data-icon="inline-start" /> 我的技能
        </Button>
      </header>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          search(input);
        }}
      >
        <FieldGroup>
          <Field orientation="horizontal">
            <InputGroup>
              <InputGroupInput
                type="search"
                aria-label="搜索技能市场"
                placeholder="搜索技能或粘贴 GitHub 链接"
                maxLength={1200}
                value={input}
                onChange={(event) => setInput(event.target.value)}
              />
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
            </InputGroup>
            <Button type="submit">
              {/^https?:\/\//i.test(input.trim()) ? "读取" : "搜索"}
            </Button>
          </Field>
        </FieldGroup>
      </form>
      <div className="skill-filters">
        <ToggleGroup
          size="sm"
          spacing={0}
          variant="outline"
          aria-label="技能来源"
          value={[source]}
          onValueChange={([next]) => {
            if (!next) return;
            setSource(next as MarketSource);
            setSort("downloads");
            setCategory("");
            if (link) search("");
          }}
        >
          {Object.entries(sources).map(([value, label]) => (
            <ToggleGroupItem key={value} value={value}>
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex flex-wrap items-center gap-2">
          {source === "github" && !link && (
            <SelectField
              size="sm"
              className="w-auto"
              items={repositories}
              value={repo}
              aria-label="GitHub 仓库"
              onValueChange={setRepo}
            />
          )}
          {(source === "all" || source === "skills.sh") && (
            <SelectField
              size="sm"
              className="w-auto"
              items={topics}
              value={topics.find(({ value }) => value === query)?.value ?? ""}
              aria-label="按主题搜索"
              onValueChange={search}
            />
          )}
          {source === "clawhub" && !query && (
            <SelectField
              size="sm"
              className="w-auto"
              items={categories}
              value={category}
              aria-label="技能分类"
              onValueChange={setCategory}
            />
          )}
          {source !== "github" && !query && (
            <SelectField
              size="sm"
              className="w-auto"
              items={source === "skills.sh" ? sorts.slice(0, 2) : sorts}
              value={sort}
              aria-label="排序"
              onValueChange={setSort}
            />
          )}
          {query && (
            <Button size="sm" variant="ghost" onClick={() => search("")}>
              <ArrowLeft data-icon="inline-start" />
              返回浏览
            </Button>
          )}
        </div>
      </div>
      <nav aria-label="更多技能市场" className="skill-links">
        更多市场
        {sites.map(([label, url]) => (
          <a
            className="skill-source"
            key={url}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {label} <ExternalLink aria-hidden="true" />
          </a>
        ))}
      </nav>
      {source === "all" && sort === "newest" && (
        <p className="ai-chat-catalog-message">最新发布来自 ClawHub。</p>
      )}
      <MarketResults
        key={JSON.stringify([feeds, query])}
        feeds={feeds}
        query={link ? "" : query}
        onUnauthorized={props.onUnauthorized}
        onPreview={setSelected}
      />
      {selected && (
        <SkillPreview
          {...props}
          skill={selected}
          onClose={() => setSelected(null)}
          onImported={(saved) => {
            props.onImported(saved);
            toast.add({ type: "success", title: `已导入「${saved.name}」` });
            setSelected(null);
          }}
        />
      )}
    </section>
  );
}

function MarketResults({
  feeds,
  query,
  onUnauthorized,
  onPreview,
}: {
  feeds: Record<string, string>[];
  query: string;
  onUnauthorized: () => void;
  onPreview: (skill: MarketSkill) => void;
}) {
  const [pages, setPages] = useState<SkillPage[]>(() =>
    feeds.map(() => ({ skills: [] })),
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [batch, setBatch] = useState(() =>
    feeds.map((_, i) => ({ i, cursor: "" })),
  );
  const [pending, setPending] = useState(true);
  const step = Math.floor(24 / feeds.length);
  const [limit, setLimit] = useState(step);
  const load = useEffectEvent(
    (i: number, cursor: string, signal: AbortSignal) => {
      return discoverSkills({ ...feeds[i], cursor }, signal).then(
        (page) => {
          if (signal.aborted) return;
          const matches =
            feeds[i].source === "github" && query
              ? page.skills.filter((s) =>
                  [s.displayName, s.summary, skillDescription(s)].some((text) =>
                    text.toLowerCase().includes(query.toLowerCase()),
                  ),
                )
              : page.skills;
          setPages((current) =>
            current.map((prev, j) =>
              i === j
                ? { ...page, skills: [...prev.skills, ...matches] }
                : prev,
            ),
          );
        },
        (error: Error) => {
          if (signal.aborted) return;
          if (error instanceof ApiError && error.status === 401)
            onUnauthorized();
          else
            setErrors((current) => {
              const next = current.slice();
              next[i] = error.message;
              return next;
            });
        },
      );
    },
  );

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.all(
      batch.map(({ i, cursor }) => load(i, cursor, signal)),
    ).then(() => {
      if (!signal.aborted) setPending(false);
    });
    return () => controller.abort();
  }, [batch]);

  function fetchPages(indexes: number[]) {
    if (!indexes.length) return;
    setPending(true);
    setBatch(indexes.map((i) => ({ i, cursor: pages[i].nextCursor ?? "" })));
  }

  const items = mergeSkills(pages.map((page) => page.skills.slice(0, limit)));
  const more = pages.some(
    (page, i) => (!errors[i] && page.nextCursor) || page.skills.length > limit,
  );
  return (
    <>
      {errors.map(
        (error, i) =>
          error && (
            <Alert key={i} variant="destructive">
              <AlertDescription className="flex items-center justify-between gap-3">
                {error}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => {
                    setErrors(errors.map((e, j) => (i === j ? "" : e)));
                    fetchPages([i]);
                  }}
                >
                  重试
                </Button>
              </AlertDescription>
            </Alert>
          ),
      )}
      {items.length > 0 ? (
        <ul className="ai-chat-catalog" aria-label="在线技能">
          {items.map((skill) => {
            const { reference: ref, count, displayName } = skill;
            const Icon =
              ref.source === "github"
                ? BookOpen
                : ref.source === "clawhub"
                  ? Compass
                  : TrendingUp;
            const description = skillDescription(skill);
            return (
              <ChatCatalogCard
                key={skillUrl(ref)}
                icon={<Icon size={19} aria-hidden="true" />}
                title={
                  <>
                    <h2>{displayName}</h2>
                    <SkillSource {...skill} />
                  </>
                }
                footer={
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{sources[ref.source]}</Badge>
                      {count != null && (
                        <span className="ai-chat-catalog-message">
                          {count.toLocaleString("zh-CN")}{" "}
                          {ref.source === "clawhub" ? "下载" : "安装"}
                        </span>
                      )}
                    </div>
                    {siteOnly(ref) ? (
                      <a
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                        })}
                        href={skillUrl(ref)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        查看详情 <ExternalLink data-icon="inline-end" />
                      </a>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`预览并导入 ${displayName}`}
                        onClick={() => onPreview(skill)}
                      >
                        预览并导入
                      </Button>
                    )}
                  </>
                }
              >
                <p title={description}>{description}</p>
              </ChatCatalogCard>
            );
          })}
        </ul>
      ) : (
        !pending && !errors.some(Boolean) && !more && <ChatCatalogNoResults />
      )}
      {pending ? (
        <p role="status" className="skill-loading">
          <Spinner />
          正在加载技能…
        </p>
      ) : (
        more && (
          <Button
            variant="outline"
            className="self-center"
            onClick={() => {
              const indexes = pages.flatMap((page, i) =>
                !errors[i] && page.nextCursor && page.skills.length <= limit
                  ? [i]
                  : [],
              );
              fetchPages(indexes);
              setLimit(limit + step);
            }}
          >
            加载更多
          </Button>
        )
      )}
    </>
  );
}

function SkillPreview({
  skill,
  skills,
  onClose,
  onUnauthorized,
  onImported,
}: Props & { skill: MarketSkill }) {
  const [preview, setPreview] = useState<AiChatSkillPreview | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const existing = skills.find((skill) => skill.name === preview?.name);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void previewSkill(skill.reference, signal).then(
      (result) => {
        if (!signal.aborted) setPreview(result);
      },
      (error: Error) => {
        if (signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setError(error.message);
      },
    );
    return () => controller.abort();
  }, [skill, onUnauthorized]);

  async function importPreview() {
    if (!preview || saving) return;
    setSaving(true);
    setError("");
    try {
      onImported(await importAiChatSkill(preview.markdown));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else setError((error as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal
      title="预览技能"
      wide
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <div className="skill-discovery">
        <h3>{preview?.name ?? skill.displayName}</h3>
        <SkillSource {...skill} />
        {preview ? (
          <>
            <pre aria-label="SKILL.md 原文" tabIndex={0}>
              {preview.markdown}
            </pre>
            <p className="ai-chat-catalog-message">
              仅导入 SKILL.md，不安装脚本或其他文件。请先核对来源和指令。
            </p>
            {existing && (
              <Alert>
                <AlertDescription>
                  将覆盖同名技能「{existing.name}」的内容，保留
                  {existing.enabled ? "启用" : "停用"}状态。
                </AlertDescription>
              </Alert>
            )}
          </>
        ) : (
          !error && (
            <p className="skill-loading" role="status">
              <Spinner aria-hidden="true" /> 正在读取 SKILL.md…
            </p>
          )
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </div>
      <footer className="modal-footer">
        <Button
          variant="outline"
          size="sm"
          type="button"
          autoFocus
          disabled={saving}
          onClick={onClose}
        >
          <ArrowLeft data-icon="inline-start" aria-hidden="true" /> 返回列表
        </Button>
        <Button
          size="sm"
          type="button"
          disabled={!preview || saving}
          onClick={() => void importPreview()}
        >
          {saving ? (
            <Spinner data-icon="inline-start" aria-hidden="true" />
          ) : (
            <Download data-icon="inline-start" aria-hidden="true" />
          )}
          {saving ? "正在导入…" : existing ? "确认覆盖" : "导入并启用"}
        </Button>
      </footer>
    </Modal>
  );
}
