import { Switch } from "@/components/ui/switch";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import Modal from "./Modal";
import ReminderAdvanceSelect from "./ReminderAdvanceSelect";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useId, useState, type FormEvent } from "react";
import { Check, LoaderCircle, Send } from "lucide-react";
import { ApiError, jsonBody, request, type ReminderSettings } from "./api";

export default function ReminderSettingsPanel({
  initialSettings,
  onSaved,
  title,
  onClose,
  onUnauthorized,
}: {
  initialSettings: ReminderSettings;
  onSaved: (settings: ReminderSettings) => void;
  title: string;
  onClose: () => void;
  onUnauthorized: () => void;
}) {
  const id = useId();
  const [error, setError] = useState("");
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
    setError("");
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (usesWebhook && !webhookUrl.trim()) {
      setError("开启提醒时需填写飞书 Webhook 地址");
      return;
    }
    setError("");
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
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else setError(err instanceof Error ? err.message : "保存设置失败");
    } finally {
      setSaving(false);
    }
  }

  async function testWebhook() {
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
    <Modal
      title={title}
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <form className="editor-form" onSubmit={handleSave}>
        <FieldGroup className="gap-5">
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor={id + "-plans"}>计划提醒</FieldLabel>
              <FieldDescription>
                按每条计划设定的时间和提前量推送到飞书。
              </FieldDescription>
            </FieldContent>
            <Switch
              id={id + "-plans"}
              checked={enabled}
              disabled={saving}
              onCheckedChange={(value) => edit("enabled", value)}
            />
          </Field>
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor={id + "-followup"}>戒烟回访</FieldLabel>
              <FieldDescription>
                戒烟救急 15 分钟后推送回访提醒。
              </FieldDescription>
            </FieldContent>
            <Switch
              id={id + "-followup"}
              checked={quitFollowupEnabled}
              disabled={saving}
              onCheckedChange={(value) => edit("quitFollowupEnabled", value)}
            />
          </Field>
          {enabled && (
            <Field>
              <FieldLabel htmlFor={id + "-advance"}>
                默认提前提醒时间
              </FieldLabel>
              <ReminderAdvanceSelect
                id={id + "-advance"}
                value={defaultAdvance}
                disabled={saving}
                onChange={(value) => edit("defaultAdvance", value)}
              />
            </Field>
          )}
          {usesWebhook && (
            <>
              <Field>
                <FieldLabel htmlFor={id + "-url"}>
                  飞书自定义机器人 Webhook 地址
                </FieldLabel>
                <Input
                  id={id + "-url"}
                  type="url"
                  placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
                  value={webhookUrl}
                  disabled={saving}
                  onChange={(e) => edit("webhookUrl", e.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={id + "-secret"}>
                  签名密钥（可选）
                </FieldLabel>
                <Input
                  id={id + "-secret"}
                  type="password"
                  placeholder="机器人开启签名校验时填写 Secret"
                  value={webhookSecret}
                  disabled={saving}
                  onChange={(e) => edit("webhookSecret", e.target.value)}
                />
              </Field>
              {testResult?.webhookUrl === webhookUrl &&
                testResult.webhookSecret === webhookSecret &&
                (testResult.ok ? (
                  <p role="status">{testResult.msg}</p>
                ) : (
                  <FieldError>{testResult.msg}</FieldError>
                ))}
            </>
          )}
          {error && <FieldError>{error}</FieldError>}
        </FieldGroup>
        <footer className="modal-footer">
          {usesWebhook && (
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={saving || testing || !webhookUrl.trim()}
              onClick={testWebhook}
            >
              {testing ? (
                <LoaderCircle className="spin" data-icon="inline-start" />
              ) : (
                <Send data-icon="inline-start" />
              )}
              发送测试消息
            </Button>
          )}
          <Button size="sm" type="submit" disabled={saving}>
            {saving ? (
              <LoaderCircle className="spin" data-icon="inline-start" />
            ) : (
              <Check data-icon="inline-start" />
            )}
            保存设置
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
