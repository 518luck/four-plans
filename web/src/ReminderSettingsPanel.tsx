import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import ReminderAdvanceSelect from "./ReminderAdvanceSelect";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useState, type FormEvent } from "react";
import { Check, LoaderCircle, Send } from "lucide-react";
import { ApiError, jsonBody, request, type ReminderSettings } from "./api";

export default function ReminderSettingsPanel({
  initialSettings,
  onSaved,
  onNotify,
  onUnauthorized,
}: {
  initialSettings: ReminderSettings;
  onSaved: (settings: ReminderSettings) => void;
  onNotify: (msg: string, error?: boolean) => void;
  onUnauthorized: () => void;
}) {
  // 看板会自动同步，未编辑的字段始终使用最新设置。
  const [draft, setDraft] = useState<Partial<ReminderSettings>>({});
  const {
    enabled,
    quitFollowupEnabled,
    webhookUrl,
    webhookSecret,
    defaultAdvance,
  } = { ...initialSettings, ...draft };
  const usesWebhook = enabled || quitFollowupEnabled;
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    webhookUrl: string;
    webhookSecret: string;
    ok: boolean;
    msg: string;
  } | null>(null);

  function edit<K extends keyof ReminderSettings>(
    key: K,
    value: ReminderSettings[K],
  ) {
    const next = { ...draft };
    if (value === initialSettings[key]) delete next[key];
    else next[key] = value;
    setDraft(next);
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (usesWebhook && !webhookUrl.trim()) {
      onNotify("开启提醒时需填写飞书 Webhook 地址", true);
      return;
    }
    setSaving(true);
    try {
      const saved = await request<ReminderSettings>("/api/settings/reminder", {
        method: "PUT",
        body: jsonBody({
          enabled,
          webhookUrl: webhookUrl.trim(),
          webhookSecret: webhookSecret.trim(),
          defaultAdvance,
          quitFollowupEnabled,
        }),
      });
      onSaved(saved);
      setDraft({});
      onNotify("飞书提醒偏好已保存");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else onNotify(err instanceof Error ? err.message : "保存设置失败", true);
    } finally {
      setSaving(false);
    }
  }

  async function testWebhook() {
    if (!webhookUrl.trim()) {
      onNotify("请先输入飞书 Webhook 地址", true);
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await request<{ status: string; message: string }>(
        "/api/settings/reminder/test",
        {
          method: "POST",
          body: jsonBody({
            webhookUrl: webhookUrl.trim(),
            webhookSecret: webhookSecret.trim(),
          }),
        },
      );
      setTestResult({
        webhookUrl,
        webhookSecret,
        ok: true,
        msg: res.message || "测试消息发送成功！",
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      setTestResult({
        webhookUrl,
        webhookSecret,
        ok: false,
        msg: err instanceof Error ? err.message : "发送失败，请检查配置",
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="reminder-settings-section">
      <div className="settings-row">
        <span>
          启用飞书定时提醒<small>到达设定时间后推送到飞书自定义机器人</small>
        </span>
        <Switch
          checked={enabled}
          disabled={saving}
          onCheckedChange={(value) => edit("enabled", value)}
          aria-label="启用飞书定时提醒"
        />
      </div>
      <div className="settings-row">
        <span>戒烟 15 分钟回访推送到飞书</span>
        <Switch
          checked={quitFollowupEnabled}
          disabled={saving}
          onCheckedChange={(value) => edit("quitFollowupEnabled", value)}
          aria-label="戒烟 15 分钟回访推送到飞书"
        />
      </div>
      <form className="settings-field-group" onSubmit={handleSave}>
        {enabled && (
          <Label>
            默认提前提醒偏好
            <ReminderAdvanceSelect
              value={defaultAdvance}
              disabled={saving}
              onChange={(value) => edit("defaultAdvance", value)}
            />
          </Label>
        )}
        {usesWebhook && (
          <>
            <Label>
              飞书自定义机器人 Webhook 地址
              <Input
                type="url"
                placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
                value={webhookUrl}
                disabled={saving}
                onChange={(e) => edit("webhookUrl", e.target.value)}
                required
              />
            </Label>
            <Label>
              签名密钥 Secret <span className="optional">可选</span>
              <Input
                type="password"
                placeholder="若机器人开启了安全设置中的签名校验请填写"
                value={webhookSecret}
                disabled={saving}
                onChange={(e) => edit("webhookSecret", e.target.value)}
              />
            </Label>
          </>
        )}
        <div className="settings-reminder-actions">
          {usesWebhook && (
            <Button
              variant="outline"
              type="button"
              disabled={testing || !webhookUrl.trim()}
              onClick={testWebhook}
            >
              {testing ? (
                <LoaderCircle className="spin" size={13} />
              ) : (
                <Send size={13} />
              )}
              发送测试消息
            </Button>
          )}
          <Button type="submit" disabled={saving}>
            {saving ? (
              <LoaderCircle className="spin" size={13} />
            ) : (
              <Check size={13} />
            )}
            保存设置
          </Button>
        </div>
        {usesWebhook &&
          testResult?.webhookUrl === webhookUrl &&
          testResult.webhookSecret === webhookSecret && (
            <div
              className={`reminder-test-status ${testResult.ok ? "success" : "error"}`}
            >
              {testResult.msg}
            </div>
          )}
      </form>
    </div>
  );
}
