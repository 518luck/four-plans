import { useState, type FormEvent } from "react";
import { Check, KeyRound, LoaderCircle } from "lucide-react";
import { ApiError, jsonBody, request } from "./api";

export default function PasswordSettingsPanel({
  onNotify,
  onUnauthorized,
}: {
  onNotify: (msg: string, error?: boolean) => void;
  onUnauthorized: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!currentPassword) {
      onNotify("请输入当前密码", true);
      return;
    }
    if (!newPassword) {
      onNotify("请输入新密码", true);
      return;
    }
    if (newPassword !== confirmPassword) {
      onNotify("两次输入的新密码不一致", true);
      return;
    }
    setSaving(true);
    try {
      await request<{ status: string }>("/api/account/password", {
        method: "PUT",
        body: jsonBody({ currentPassword, newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onNotify("密码已修改");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && err.message === "请先登录") {
        onUnauthorized();
        return;
      }
      onNotify(err instanceof Error ? err.message : "修改密码失败", true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="reminder-settings-section">
      <div className="settings-section-title">
        <KeyRound size={15} />
        <span>账号密码</span>
      </div>
      <form className="settings-field-group" onSubmit={handleSubmit}>
        <label>
          当前密码
          <input
            type="password"
            autoComplete="current-password"
            placeholder="输入当前密码"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
        </label>
        <label>
          新密码
          <input
            type="password"
            autoComplete="new-password"
            placeholder="输入新密码（1–72 位）"
            minLength={1}
            maxLength={72}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
        </label>
        <label>
          确认新密码
          <input
            type="password"
            autoComplete="new-password"
            placeholder="再次输入新密码"
            minLength={1}
            maxLength={72}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />
        </label>
        <div className="settings-reminder-actions">
          <button type="submit" className="button primary" disabled={saving}>
            {saving ? (
              <LoaderCircle className="spin" size={13} />
            ) : (
              <Check size={13} />
            )}
            修改密码
          </button>
        </div>
      </form>
    </div>
  );
}
