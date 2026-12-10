import { beijingDate } from "../../shared/planDates.mts";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  Bell,
  Bot,
  Cpu,
  UserRound,
  MessageCircle,
  SlidersHorizontal,
} from "lucide-react";
import { request, type ReminderSettings } from "./api";
import { ArrowDownToLine } from "./icons";
import type { AccountUser } from "../../shared/contracts";
import AccountProfilePanel from "./AccountProfilePanel";
import ReminderSettingsPanel from "./ReminderSettingsPanel";
import AiAdviceSettingsPanel from "./AiAdviceSettingsPanel";
import LlmProvidersPanel from "./LlmProvidersPanel";
import ChatSettingsPanel from "./ChatSettingsPanel";
import {
  isSidebarWidgetId,
  sidebarWidgetOptions,
  type SidebarWidgetId,
} from "./SidebarWidget";
import type { MascotSettingsState } from "./useMascotSettings";
import type { useThemePreferences } from "./useThemePreferences";
import ThemeSettings from "./ThemeSettings";
import ResourcePanel from "./ResourcePanel";
import "./settings.css";

interface Props {
  user: AccountUser;
  onProfileSaved: (user: AccountUser) => void;
  mascotSettings: MascotSettingsState;
  onPickVoice: (providerId: string) => void;
  navigationContainer: HTMLElement | null;
  target?: SettingsTarget;
  onSectionOpened: () => void;
  appearance: ReturnType<typeof useThemePreferences>;
  autoRipple: boolean;
  onChangeAutoRipple: (checked: boolean) => void;
  sidebarWidget: SidebarWidgetId;
  onChangeSidebarWidget: (widget: SidebarWidgetId) => void;
  reminderSettings?: ReminderSettings | null;
  loadingBoard: boolean;
  onReloadBoard: () => void;
  onReminderSaved: (settings: ReminderSettings) => void;
  onAdviceChanged: () => void;
  onNotify: (msg: string, error?: boolean) => void;
  onUnauthorized: () => void;
}

const SECTIONS = [
  { id: "profile", label: "个人资料", icon: UserRound },
  { id: "appearance", label: "外观与体验", icon: SlidersHorizontal },
  { id: "llm-providers", label: "模型供应商", icon: Cpu },
  { id: "mascot-chat", label: "AI 聊天设置", icon: MessageCircle },
  { id: "ai-advice", label: "AI 动态劝告", icon: Bot },
  { id: "reminders", label: "飞书提醒", icon: Bell },
  { id: "resources", label: "资源用量", icon: Activity },
] as const;

export type SettingsSectionId = (typeof SECTIONS)[number]["id"];
export type SettingsTarget = {
  section: SettingsSectionId;
  providerKind?: "text" | "speech";
};

export default function SettingsPage({
  user,
  onProfileSaved,
  mascotSettings,
  onPickVoice,
  navigationContainer,
  target,
  onSectionOpened,
  appearance,
  autoRipple,
  onChangeAutoRipple,
  sidebarWidget,
  onChangeSidebarWidget,
  reminderSettings,
  loadingBoard,
  onReloadBoard,
  onReminderSaved,
  onAdviceChanged,
  onNotify,
  onUnauthorized,
}: Props) {
  const [providerKind, setProviderKind] = useState<"text" | "speech">("text");
  const [activeSection, setActiveSection] =
    useState<SettingsSectionId>("profile");
  const { providers, setProviders, providerLoadError, reload } = mascotSettings;

  useEffect(() => {
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      if (target.providerKind) setProviderKind(target.providerKind);
      jumpTo(target.section);
      onSectionOpened();
    });
    return () => cancelAnimationFrame(frame);
  }, [target, onSectionOpened]);

  function openProviders(kind: "text" | "speech") {
    setProviderKind(kind);
    jumpTo("llm-providers");
  }

  function jumpTo(id: SettingsSectionId) {
    setActiveSection(id);
    const el = document.getElementById(`settings-sec-${id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function exportPlans() {
    try {
      const data = await request<unknown>("/api/export");
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `四格计划-${beijingDate()}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify("计划已导出");
    } catch (error) {
      onNotify((error as Error).message, true);
    }
  }

  const navigationItems = SECTIONS.map(({ id, label, icon: Icon }) => {
    const active = activeSection === id;
    return (
      <Button
        variant="ghost"
        key={id}
        type="button"
        className={`settings-nav-item${active ? " is-active" : ""}`}
        aria-current={active ? "location" : undefined}
        onClick={() => jumpTo(id)}
      >
        <Icon size={15} aria-hidden="true" />
        <span>{label}</span>
      </Button>
    );
  });

  return (
    <div className="settings-page">
      <header className="settings-heading">
        <h1>
          个人设置<span className="heading-dot">.</span>
        </h1>
      </header>

      {navigationContainer &&
        createPortal(navigationItems, navigationContainer)}

      <div className="settings-shell">
        <nav className="settings-nav-inline" aria-label="设置分组">
          {navigationItems}
        </nav>

        <div className="settings-content">
          <section
            id="settings-sec-profile"
            className="settings-section"
            aria-labelledby="account-profile-title"
          >
            <div className="settings-section-head">
              <h2 id="account-profile-title">个人资料</h2>
            </div>
            <AccountProfilePanel
              user={user}
              onSaved={onProfileSaved}
              onNotify={onNotify}
              onUnauthorized={onUnauthorized}
            />
            <div className="settings-list">
              <div className="settings-row">
                <span>
                  计划数据<small>JSON 格式</small>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={exportPlans}
                >
                  <ArrowDownToLine size={14} />
                  导出计划
                </Button>
              </div>
            </div>
          </section>

          {/* 外观与体验 */}
          <section
            id="settings-sec-appearance"
            className="settings-section"
            aria-label="外观与体验"
          >
            <div className="settings-section-head">
              <h2>外观与体验</h2>
            </div>
            <ThemeSettings {...appearance} />
            <div className="settings-list">
              <Label className="settings-row">
                <span>计划总览侧栏组件</span>
                <NativeSelect
                  className="sidebar-widget-select"
                  value={sidebarWidget}
                  onChange={(event) => {
                    const widget = event.currentTarget.value;
                    if (isSidebarWidgetId(widget))
                      onChangeSidebarWidget(widget);
                  }}
                >
                  {Object.entries(sidebarWidgetOptions).map(
                    ([value, label]) => (
                      <NativeSelectOption key={value} value={value}>
                        {label}
                      </NativeSelectOption>
                    ),
                  )}
                </NativeSelect>
              </Label>
              <div className="settings-row">
                <span>
                  自动播放热力图波纹<small>每 10 秒一次</small>
                </span>
                <Switch
                  checked={autoRipple}
                  onCheckedChange={onChangeAutoRipple}
                  aria-label="自动播放热力图波纹"
                />
              </div>
              <div className="settings-row">
                <span>
                  鼓励语录<small>万象 · 每天一句</small>
                </span>
                <a
                  href="https://api.vsaa.cn/detail/19"
                  target="_blank"
                  rel="noreferrer"
                >
                  来源
                </a>
              </div>
            </div>
          </section>

          <section
            id="settings-sec-llm-providers"
            className="settings-section"
            aria-labelledby="settings-llm-title"
          >
            <div className="settings-section-head">
              <h2 id="settings-llm-title">模型供应商</h2>
              <p>配置可供 AI 功能选用的模型和 API Key。</p>
            </div>
            {providers !== null ? (
              <LlmProvidersPanel
                kind={providerKind}
                onKindChange={setProviderKind}
                providers={providers}
                onPickVoice={onPickVoice}
                onChange={(next) => {
                  setProviders(next);
                  onAdviceChanged();
                }}
                onNotify={onNotify}
                onUnauthorized={onUnauthorized}
              />
            ) : (
              <div className="settings-reminder-fallback" role="status">
                <p>{providerLoadError || "正在读取模型供应商…"}</p>
                {providerLoadError && (
                  <Button variant="outline" type="button" onClick={reload}>
                    重新读取
                  </Button>
                )}
              </div>
            )}
          </section>

          <section
            id="settings-sec-mascot-chat"
            className="settings-section"
            aria-labelledby="settings-chat-title"
          >
            <div className="settings-section-head">
              <h2 id="settings-chat-title">AI 聊天设置</h2>
            </div>
            <ChatSettingsPanel
              config={mascotSettings}
              onOpenProviders={() => openProviders("text")}
            />
          </section>

          <section
            id="settings-sec-ai-advice"
            className="settings-section"
            aria-label="AI 动态戒烟劝告"
          >
            <div className="settings-section-head">
              <h2>AI 动态戒烟劝告</h2>
            </div>
            <AiAdviceSettingsPanel
              providers={providers}
              onOpenProviders={() => openProviders("text")}
              onNotify={onNotify}
              onChanged={onAdviceChanged}
              onUnauthorized={onUnauthorized}
            />
          </section>

          {/* 飞书机器人提醒 */}
          <section
            id="settings-sec-reminders"
            className="settings-section"
            aria-label="飞书机器人提醒"
          >
            <div className="settings-section-head">
              <h2>飞书机器人提醒偏好</h2>
              <p>配置自定义机器人 Webhook 地址与默认提前提醒时间。</p>
            </div>
            {reminderSettings ? (
              <ReminderSettingsPanel
                initialSettings={reminderSettings}
                onSaved={onReminderSaved}
                onNotify={onNotify}
                onUnauthorized={onUnauthorized}
              />
            ) : (
              <div className="settings-reminder-fallback" role="status">
                <p>
                  {loadingBoard
                    ? "正在读取飞书提醒设置…"
                    : "暂时无法读取飞书提醒设置，请重试。"}
                </p>
                <Button
                  variant="outline"
                  type="button"
                  disabled={loadingBoard}
                  onClick={onReloadBoard}
                >
                  重新读取设置
                </Button>
              </div>
            )}
          </section>

          {/* 运行资源用量 */}
          <section
            id="settings-sec-resources"
            className="settings-section is-last"
            aria-label="资源用量"
          >
            <div className="settings-section-head">
              <h2>运行资源用量</h2>
              <p>实时查看 Cloudflare Workers 与 D1 数据库存储占用状态。</p>
            </div>
            <ResourcePanel />
          </section>
        </div>
      </div>
    </div>
  );
}
