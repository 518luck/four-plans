import { useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  Bell,
  Bot,
  Cpu,
  KeyRound,
  MessageCircle,
  SlidersHorizontal,
} from "lucide-react";
import type { ReminderSettings } from "./api";
import { LiquidToggle } from "./interactions";
import PasswordSettingsPanel from "./PasswordSettingsPanel";
import ReminderSettingsPanel from "./ReminderSettingsPanel";
import AiAdviceSettingsPanel from "./AiAdviceSettingsPanel";
import LlmProvidersPanel from "./LlmProvidersPanel";
import MascotSettingsPanel from "./MascotSettingsPanel";
import type { MascotSettingsState } from "./useMascotSettings";
import ResourcePanel from "./ResourcePanel";
import "./settings.css";

interface Props {
  username?: string | null;
  mascotSettings: MascotSettingsState;
  targetSection?: SettingsSectionId;
  onSectionOpened: () => void;
  themeToggle: ReactNode;
  autoRipple: boolean;
  onChangeAutoRipple: (checked: boolean) => void;
  reminderSettings?: ReminderSettings | null;
  loadingBoard: boolean;
  onReloadBoard: () => void;
  onReminderSaved: (settings: ReminderSettings) => void;
  onAdviceChanged: () => void;
  onNotify: (msg: string, error?: boolean) => void;
  onUnauthorized: () => void;
}

const SECTIONS = [
  { id: "appearance", label: "外观与体验", icon: SlidersHorizontal },
  { id: "security", label: "账号密码", icon: KeyRound },
  { id: "llm-providers", label: "模型供应商", icon: Cpu },
  { id: "mascot-chat", label: "AI 聊天设置", icon: MessageCircle },
  { id: "ai-advice", label: "AI 动态劝告", icon: Bot },
  { id: "reminders", label: "飞书提醒", icon: Bell },
  { id: "resources", label: "资源用量", icon: Activity },
] as const;

export type SettingsSectionId = (typeof SECTIONS)[number]["id"];

/** 极简平铺分栏式个人设置页（参考 GitHub / Vercel Settings 布局） */
export default function SettingsPage({
  username,
  mascotSettings,
  targetSection,
  onSectionOpened,
  themeToggle,
  autoRipple,
  onChangeAutoRipple,
  reminderSettings,
  loadingBoard,
  onReloadBoard,
  onReminderSaved,
  onAdviceChanged,
  onNotify,
  onUnauthorized,
}: Props) {
  const [activeSection, setActiveSection] =
    useState<SettingsSectionId>("appearance");
  const { providers, setProviders, providerLoadError, reload } = mascotSettings;

  useEffect(() => {
    if (!targetSection) return;
    const frame = requestAnimationFrame(() => {
      jumpTo(targetSection);
      onSectionOpened();
    });
    return () => cancelAnimationFrame(frame);
  }, [targetSection, onSectionOpened]);

  function jumpTo(id: SettingsSectionId) {
    setActiveSection(id);
    const el = document.getElementById(`settings-sec-${id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="settings-page">
      <header className="settings-heading">
        <div>
          <h1>
            个人设置<span className="heading-dot">.</span>
          </h1>
          <p className="settings-heading-sub">
            管理外观偏好、账号密码、模型供应商、AI
            劝告、飞书提醒与运行资源状态。
          </p>
        </div>

        <div className="settings-user-meta">
          <span className="avatar">{username?.slice(0, 1) || "U"}</span>
          <div>
            <strong>{username || "用户"}</strong>
            <small>个人计划空间</small>
          </div>
        </div>
      </header>

      <div className="settings-shell">
        <nav className="settings-nav" aria-label="设置分组">
          {SECTIONS.map(({ id, label, icon: Icon }) => {
            const active = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                className={`settings-nav-item${active ? " is-active" : ""}`}
                onClick={() => jumpTo(id)}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="settings-content">
          {/* 外观与体验 */}
          <section
            id="settings-sec-appearance"
            className="settings-section"
            aria-label="外观与体验"
          >
            <div className="settings-section-head">
              <h2>外观与体验</h2>
              <p>切换界面明暗主题、热力图动效与首页鼓励语录来源。</p>
            </div>
            <div className="settings-list">
              <div className="settings-row">
                <span>外观主题</span>
                {themeToggle}
              </div>
              <div className="settings-row">
                <span>
                  自动播放热力图波纹<small>每 10 秒一次</small>
                </span>
                <LiquidToggle
                  checked={autoRipple}
                  onChange={onChangeAutoRipple}
                  ariaLabel="自动播放热力图波纹"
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

          {/* 账号密码 */}
          <section
            id="settings-sec-security"
            className="settings-section"
            aria-label="账号密码"
          >
            <div className="settings-section-head">
              <h2>账号密码</h2>
              <p>修改当前登录密码，支持 1–72 位任意长度字符。</p>
            </div>
            <PasswordSettingsPanel
              onNotify={onNotify}
              onUnauthorized={onUnauthorized}
            />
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
                providers={providers}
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
                  <button
                    type="button"
                    className="button secondary"
                    onClick={reload}
                  >
                    重新读取
                  </button>
                )}
              </div>
            )}
          </section>

          <section
            id="settings-sec-mascot-chat"
            className="settings-section"
            aria-labelledby="settings-mascot-title"
          >
            <div className="settings-section-head">
              <h2 id="settings-mascot-title">AI 聊天设置</h2>
            </div>
            <MascotSettingsPanel
              config={mascotSettings}
              onOpenProviders={() => jumpTo("llm-providers")}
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
              onOpenProviders={() => jumpTo("llm-providers")}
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
                <button
                  type="button"
                  className="button secondary"
                  disabled={loadingBoard}
                  onClick={onReloadBoard}
                >
                  重新读取设置
                </button>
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
