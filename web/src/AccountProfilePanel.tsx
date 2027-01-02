import { errorFields, logger } from "../../shared/logger.ts";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { ImagePlus, Pencil } from "lucide-react";
import { MAX_AVATAR_BYTES, type AccountUser } from "../../shared/contracts";
import AccountAvatar from "./AccountAvatar";
import { ApiError, jsonBody, request } from "./api";
import Modal from "./Modal";
import PasswordSettingsPanel from "./PasswordSettingsPanel";
import "./account-profile.css";

type ProfileProps = {
  user: AccountUser;
  onSaved: (user: AccountUser) => void;
  onNotify: (message: string, error?: boolean) => void;
  onUnauthorized: () => void;
};

const imageTypes = ["image/png", "image/jpeg", "image/webp"];

async function prepareAvatar(file: File): Promise<string> {
  if (!imageTypes.includes(file.type)) {
    throw new Error("请选择 PNG、JPEG 或 WebP 图片。");
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch (cause) {
      throw new Error("无法读取这张图片，请重新选择。", { cause });
    }

    const canvas = document.createElement("canvas");
    const side = 192;
    canvas.width = canvas.height = side;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法处理头像图片，请重新选择。");
    const crop = Math.min(image.naturalWidth, image.naturalHeight);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, side, side);
    context.drawImage(
      image,
      (image.naturalWidth - crop) / 2,
      (image.naturalHeight - crop) / 2,
      crop,
      crop,
      0,
      0,
      side,
      side,
    );
    for (const quality of [0.86, 0.65, 0.45]) {
      const result = canvas.toDataURL("image/jpeg", quality);
      const prefix = "data:image/jpeg;base64,";
      if (
        result.startsWith(prefix) &&
        atob(result.slice(prefix.length)).length <= MAX_AVATAR_BYTES
      ) {
        return result;
      }
    }
    throw new Error("头像压缩后仍超过 64 KiB，请换一张图片。");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function ProfileEditor({
  user,
  onSaved,
  onNotify,
  onUnauthorized,
  onClose,
}: ProfileProps & { onClose: () => void }) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio);
  const [avatar, setAvatar] = useState(user.avatar);
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const nameLength = Array.from(displayName.trim()).length;
  const bioLength = Array.from(bio.trim()).length;
  const validation =
    nameLength > 32
      ? "昵称最多 32 个字符。"
      : bioLength > 160
        ? "个人简介最多 160 个字符。"
        : "";
  const changed =
    displayName.trim() !== user.displayName ||
    bio.trim() !== user.bio ||
    avatar !== user.avatar;

  async function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setPreparing(true);
    setError("");
    try {
      setAvatar(await prepareAvatar(file));
    } catch (cause) {
      if (cause instanceof Error && cause.cause)
        logger.warn({
          event: "account.avatar_decode_failed",
          ...errorFields(cause, [file.name]),
        });
      setError(
        cause instanceof Error ? cause.message : "头像处理失败，请重新选择。",
      );
    } finally {
      setPreparing(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || preparing || validation || !changed) return;
    setSaving(true);
    setError("");
    try {
      const updated = await request<AccountUser>("/api/account/profile", {
        method: "PUT",
        body: jsonBody({
          displayName: displayName.trim(),
          bio: bio.trim(),
          avatar,
        }),
      });
      onSaved(updated);
      onNotify("个人资料已保存");
      onClose();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else
        onNotify(
          cause instanceof Error ? cause.message : "保存失败，请重试。",
          true,
        );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title="编辑个人资料"
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <form className="editor-form account-profile-form" onSubmit={save}>
        <div className="account-profile-photo">
          <AccountAvatar
            user={{ ...user, displayName, avatar }}
            className="account-profile-avatar"
          />
          <div>
            <span className="account-profile-field-title">头像</span>
            <div className="account-profile-photo-actions">
              <Input
                ref={fileInput}
                type="file"
                accept={imageTypes.join(",")}
                onChange={selectImage}
                hidden
              />
              <Button
                variant="outline"
                size="sm"
                type="button"
                disabled={saving || preparing}
                onClick={() => fileInput.current?.click()}
              >
                <ImagePlus size={15} aria-hidden="true" />
                {preparing ? "正在处理…" : "选择图片"}
              </Button>
              {avatar && (
                <Button
                  variant="ghost"
                  type="button"
                  className="account-profile-remove"
                  disabled={saving || preparing}
                  onClick={() => {
                    setError("");
                    setAvatar("");
                  }}
                >
                  移除头像
                </Button>
              )}
            </div>
          </div>
        </div>
        <Label>
          昵称
          <Input
            name="displayName"
            data-autofocus
            autoComplete="nickname"
            placeholder={user.username}
            value={displayName}
            disabled={saving}
            onChange={(event) => {
              setDisplayName(event.target.value);
              setError("");
            }}
          />
        </Label>
        <Label>
          个人简介 <span className="optional">可选</span>
          <Textarea
            value={bio}
            rows={3}
            disabled={saving}
            onChange={(event) => {
              setBio(event.target.value);
              setError("");
            }}
          />
        </Label>
        {(validation || error) && (
          <p className="form-error" role="alert">
            {validation || error}
          </p>
        )}
        <div className="modal-footer">
          <Button
            variant="outline"
            type="button"
            disabled={saving}
            onClick={onClose}
          >
            取消
          </Button>
          <Button
            type="submit"
            disabled={saving || preparing || !!validation || !changed}
          >
            {saving ? "保存中…" : "保存资料"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function AccountProfilePanel(props: ProfileProps) {
  const { user, onNotify, onUnauthorized } = props;
  const [editing, setEditing] = useState(false);
  return (
    <>
      <div className="account-profile-summary">
        <AccountAvatar user={user} className="account-profile-avatar" />
        <div className="account-profile-details">
          <strong>{user.displayName || user.username}</strong>
          <p className="account-profile-account">
            登录账号 <span>{user.username}</span>
          </p>
          {user.bio && <p className="account-profile-bio">{user.bio}</p>}
        </div>
        <div className="account-profile-actions">
          <Button
            variant="outline"
            size="sm"
            type="button"
            aria-haspopup="dialog"
            onClick={() => setEditing(true)}
          >
            <Pencil size={14} aria-hidden="true" /> 编辑资料
          </Button>
          <PasswordSettingsPanel
            onNotify={onNotify}
            onUnauthorized={onUnauthorized}
          />
        </div>
      </div>
      {editing && (
        <ProfileEditor {...props} onClose={() => setEditing(false)} />
      )}
    </>
  );
}
