import { beijingDate } from "../../shared/planDates.mts";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import SelectField from "./SelectField";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ApiError, request, type ReminderSettings } from "./api";
import {
  Activity,
  ArrowDownToLine,
  Bell,
  Cpu,
  MessageCircle,
  SlidersHorizontal,
  UserRound,
} from "./icons";
import type { AccountUser } from "../../shared/contracts";
import AccountProfilePanel from "./AccountProfilePanel";
import ReminderSettingsPanel from "./ReminderSettingsPanel";
import AiAdviceSettingsPanel from "./AiAdviceSettingsPanel";
import LlmProvidersPanel from "./LlmProvidersPanel";
import ChatSettingsPanel from "./ChatSettingsPanel";
import DefaultModelPanel, { TitleModelSettings } from "./DefaultModelPanel";
import MascotSpeechPanel from "./MascotSpeechPanel";
import type { MascotAppearance } from "./useMascotAppearance";
import type { SpeechSettingsState } from "./useSpeechSettings";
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
  mascotAppearance: MascotAppearance;
  speechSettings: SpeechSettingsState;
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
  { id: "reminders", label: "飞书提醒", icon: Bell },
  { id: "resources", label: "资源用量", icon: Activity },
] as const;

export type SettingsSectionId = (typeof SECTIONS)[number]["id"];
export type SettingsTarget = {
  section: SettingsSectionId | "ai-advice";
  providerKind?: "text" | "speech" | "default";
};

export default function SettingsPage({
  user,
  onProfileSaved,
  mascotSettings,
  mascotAppearance,
  speechSettings,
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
  const [showDefaultModel, setShowDefaultModel] = useState(false);
  const [activeSection, setActiveSection] =
    useState<SettingsSectionId>("profile");
  const { providers, setProviders, providerLoadError, reload } = mascotSettings;

  useEffect(() => {
    if (!target) return;
    if (target.section === "ai-advice") {
      if (!showDefaultModel) {
        selectProviderTab("default");
        return;
      }
      if (!providers && !providerLoadError) return;
    }
    const frame = requestAnimationFrame(() => {
      if (target.section === "llm-providers")
        selectProviderTab(target.providerKind ?? "text");
      jumpTo(target.section);
      onSectionOpened();
    });
    return () => cancelAnimationFrame(frame);
  }, [target, onSectionOpened, showDefaultModel, providers, providerLoadError]);

  function selectProviderTab(tab: "text" | "speech" | "default") {
    setShowDefaultModel(tab === "default");
    if (tab !== "default") setProviderKind(tab);
  }

  function openTextProviders() {
    selectProviderTab("text");
    jumpTo("llm-providers");
  }

  function jumpTo(id: SettingsTarget["section"]) {
    const section = id === "ai-advice" ? "llm-providers" : id;
    setActiveSection(section);
    const el =
      document.getElementById(`settings-sec-${id}`) ??
      document.getElementById(`settings-sec-${section}`);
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
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
      else onNotify((error as Error).message, true);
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
                <SelectField
                  className="sidebar-widget-select"
                  value={sidebarWidget}
                  items={Object.entries(sidebarWidgetOptions).map(
                    ([value, label]) => ({ value, label }),
                  )}
                  onValueChange={(widget) => {
                    if (isSidebarWidgetId(widget))
                      onChangeSidebarWidget(widget);
                  }}
                />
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
                showDefaultModel={showDefaultModel}
                onTabChange={selectProviderTab}
                providers={providers}
                onPickVoice={onPickVoice}
                onChange={(next) => {
                  setProviders(next);
                  onAdviceChanged();
                }}
                onNotify={onNotify}
                onUnauthorized={onUnauthorized}
              >
                <DefaultModelPanel
                  config={mascotSettings}
                  onOpenProviders={openTextProviders}
                  onNotify={onNotify}
                  onChanged={onAdviceChanged}
                />
                <TitleModelSettings
                  config={mascotSettings}
                  active={showDefaultModel}
                  onUnauthorized={onUnauthorized}
                />
                <section
                  id="settings-sec-ai-advice"
                  className="model-default-section"
                >
                  <h3>戒烟劝告</h3>
                  <AiAdviceSettingsPanel
                    providers={providers}
                    defaultModel={
                      mascotSettings.settings?.providerId
                        ? mascotSettings.settings
                        : null
                    }
                    onOpenProviders={openTextProviders}
                    onNotify={onNotify}
                    onChanged={onAdviceChanged}
                    onUnauthorized={onUnauthorized}
                  />
                </section>
                <MascotSpeechPanel
                  speech={speechSettings}
                  providers={providers}
                  providerError={providerLoadError}
                  onReloadProviders={reload}
                  appearance={mascotAppearance}
                  onOpenProviders={() => {
                    selectProviderTab("speech");
                    jumpTo("llm-providers");
                  }}
                />
              </LlmProvidersPanel>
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
            <ChatSettingsPanel config={mascotSettings} />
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
            <ResourcePanel onUnauthorized={onUnauthorized} />
          </section>
        </div>
      </div>
    </div>
  );
}
