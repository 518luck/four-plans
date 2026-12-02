import { useState, type FormEvent } from "react";
import { KeyRound, LoaderCircle } from "lucide-react";
import { ApiError, jsonBody, request } from "./api";
import Modal from "./Modal";

export default function PasswordSettingsPanel({
  onNotify,
  onUnauthorized,
}: {
  onNotify: (msg: string, error?: boolean) => void;
  onUnauthorized: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function close() {
    if (!saving) setOpen(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const currentPassword = String(form.get("currentPassword") ?? "");
    const newPassword = String(form.get("newPassword") ?? "");
    if (newPassword !== form.get("confirmPassword")) {
      setError("两次输入的新密码不一致");
      return;
    }
    setError("");
    setSaving(true);
    try {
      await request<{ status: string }>("/api/account/password", {
        method: "PUT",
        body: jsonBody({ currentPassword, newPassword }),
      });
      setOpen(false);
      onNotify("密码已修改");
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 401 &&
        err.message === "请先登录"
      ) {
        onUnauthorized();
        return;
      }
      setError(err instanceof Error ? err.message : "修改密码失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="button secondary small"
        aria-haspopup="dialog"
        onClick={() => {
          setError("");
          setOpen(true);
        }}
      >
        <KeyRound size={14} aria-hidden="true" /> 修改密码
      </button>
      {open && (
        <Modal title="修改密码" onClose={close}>
          <form
            className="editor-form"
            onSubmit={handleSubmit}
            onChange={() => setError("")}
          >
            <label>
              当前密码
              <input
                type="password"
                name="currentPassword"
                data-autofocus
                autoComplete="current-password"
                disabled={saving}
                required
              />
            </label>
            <label>
              新密码
              <input
                type="password"
                name="newPassword"
                autoComplete="new-password"
                placeholder="1–72 个字节"
                minLength={1}
                maxLength={72}
                disabled={saving}
                required
              />
            </label>
            <label>
              确认新密码
              <input
                type="password"
                name="confirmPassword"
                autoComplete="new-password"
                minLength={1}
                maxLength={72}
                disabled={saving}
                required
              />
            </label>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="modal-footer">
              <button
                type="button"
                className="button secondary"
                disabled={saving}
                onClick={close}
              >
                取消
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={saving}
              >
                {saving && (
                  <LoaderCircle className="spin" size={15} aria-hidden="true" />
                )}
                {saving ? "正在保存" : "保存密码"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
