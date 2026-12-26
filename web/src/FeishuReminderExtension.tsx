import { useState } from "react";
import { Bell, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ReminderSettings } from "./api";
import { ChatCatalogCard } from "./ChatCatalogCard";
import { matchesCatalog } from "./chatCatalog";
import ReminderSettingsPanel from "./ReminderSettingsPanel";

const title = "飞书机器人提醒";
const description =
  "通过飞书自定义机器人推送计划提醒和戒烟 15 分钟回访。两类提醒可分别开启。";
export const reminderExtension = { title, description };

export function matchesReminderExtension(search: string) {
  return matchesCatalog(
    search,
    title,
    description,
    "飞书提醒",
    "戒烟回访",
    "Webhook",
    "默认提前提醒",
    "签名密钥",
  );
}

export type ReminderExtensionState = {
  settings?: ReminderSettings;
  loading: boolean;
  onRetry: () => void;
  onSaved: (settings: ReminderSettings) => void;
};

function reminderStatus(settings: ReminderSettings) {
  if (!settings.webhookUrl) return "未配置";
  if (settings.enabled && settings.quitFollowupEnabled) return "全部启用";
  if (settings.enabled) return "仅计划提醒";
  if (settings.quitFollowupEnabled) return "仅戒烟回访";
  return "已停用";
}

export default function FeishuReminderExtension({
  settings,
  loading,
  onRetry,
  onSaved,
  onUnauthorized,
}: ReminderExtensionState & { onUnauthorized: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ChatCatalogCard
        icon={<Bell size={19} aria-hidden="true" />}
        kind="Webhook"
        title={<h3>{title}</h3>}
        trigger={
          settings && (
            <Button
              type="button"
              variant="link"
              className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
              aria-label={`扩展详情：${title}`}
              aria-haspopup="dialog"
              onClick={() => setOpen(true)}
            />
          )
        }
        toggle={
          settings && (
            <Badge variant="secondary">
              {reminderStatus(settings)}
              <ChevronRight data-icon="inline-end" aria-hidden="true" />
            </Badge>
          )
        }
      >
        <p>{description}</p>
        {!settings &&
          (loading ? (
            <p role="status">正在读取飞书提醒设置…</p>
          ) : (
            <div
              role="alert"
              className="mt-2 flex flex-wrap items-center gap-2"
            >
              暂时无法读取飞书提醒设置
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={onRetry}
              >
                重新读取
              </Button>
            </div>
          ))}
      </ChatCatalogCard>
      {open && settings && (
        <ReminderSettingsPanel
          title={title}
          initialSettings={settings}
          onClose={() => setOpen(false)}
          onSaved={(saved) => {
            onSaved(saved);
            setOpen(false);
          }}
          onUnauthorized={onUnauthorized}
        />
      )}
    </>
  );
}
