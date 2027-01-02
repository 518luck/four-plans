import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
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
      if (
        err instanceof ApiError &&
        (err.code === "credentials" || err.status === 400)
      )
        setError(err.message);
      else onNotify(err instanceof Error ? err.message : "修改密码失败", true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setError("");
          setOpen(true);
        }}
      >
        <KeyRound size={14} aria-hidden="true" /> 修改密码
      </Button>
      {open && (
        <Modal title="修改密码" onClose={close}>
          <form
            className="editor-form"
            onSubmit={handleSubmit}
            onChange={() => setError("")}
          >
            <Label>
              当前密码
              <Input
                type="password"
                name="currentPassword"
                data-autofocus
                autoComplete="current-password"
                disabled={saving}
                required
              />
            </Label>
            <Label>
              新密码
              <Input
                type="password"
                name="newPassword"
                autoComplete="new-password"
                placeholder="1–72 个字节"
                minLength={1}
                maxLength={72}
                disabled={saving}
                required
              />
            </Label>
            <Label>
              确认新密码
              <Input
                type="password"
                name="confirmPassword"
                autoComplete="new-password"
                minLength={1}
                maxLength={72}
                disabled={saving}
                required
              />
            </Label>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="modal-footer">
              <Button
                variant="outline"
                type="button"
                disabled={saving}
                onClick={close}
              >
                取消
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && (
                  <LoaderCircle className="spin" size={15} aria-hidden="true" />
                )}
                {saving ? "正在保存" : "保存密码"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
