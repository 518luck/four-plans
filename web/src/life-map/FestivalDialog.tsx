import { useState } from "react";
import { Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
  FieldError,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  festivalScenes,
  festivalEffects,
  type LifeMapFestival,
} from "../../../shared/contracts";
import { ApiError, jsonBody, request } from "../api";
import DatePicker from "../DatePicker";
import SelectField from "../SelectField";
import { SceneryPrint, assetName } from "./SceneryPrint";
import type { Asset } from "./sky";

type Props = {
  day: string;
  festival?: LifeMapFestival;
  disabled: ReadonlySet<Asset>;
  dark: boolean;
  onClose: () => void;
  onSaved: (festival: LifeMapFestival | null) => void;
  onReload: () => void;
  onUnauthorized: () => void;
};

export default function FestivalDialog({
  day,
  festival,
  disabled,
  dark,
  onClose,
  onSaved,
  onReload,
  onUnauthorized,
}: Props) {
  const [name, setName] = useState(festival?.name ?? "");
  const [date, setDate] = useState(festival?.date ?? day);
  const [valid, setValid] = useState(true);
  const [yearly, setYearly] = useState(festival?.yearly ?? false);
  const [scene, setScene] = useState<(typeof festivalScenes)[number] | "">(
    festival?.scene ?? "",
  );
  const [effect, setEffect] = useState<(typeof festivalEffects)[number] | "">(
    festival?.effect ?? "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error>();
  const invalid = busy || !name.trim() || !valid;
  const off =
    (scene && disabled.has(scene)) || (effect && disabled.has(effect));

  async function submit(remove: boolean) {
    if (busy || (!remove && invalid)) return;
    setBusy(true);
    setError(undefined);
    try {
      const version = festival?.version;
      const saved = await request<LifeMapFestival>(
        "/api/life-map/festivals" + (festival ? "/" + festival.id : ""),
        {
          method: remove ? "DELETE" : festival ? "PUT" : "POST",
          body: jsonBody(
            remove
              ? { version }
              : {
                  name,
                  date,
                  yearly,
                  scene: scene || null,
                  effect: effect || null,
                  version,
                },
          ),
        },
      );
      onSaved(remove ? null : saved);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError(cause as Error);
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="map-flag-dialog">
        <DialogHeader>
          <DialogTitle>{festival ? "编辑节日" : "添加节日"}</DialogTitle>
        </DialogHeader>
        <form
          className="map-flag-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(false);
          }}
        >
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="festival-name">节日名称</FieldLabel>
              <Input
                id="festival-name"
                placeholder="如元旦、生日、旅行纪念日"
                required
                maxLength={32}
                disabled={busy}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <DatePicker
              label="节日日期"
              value={date}
              onChange={setDate}
              disabled={busy}
              onValidityChange={setValid}
            />
            <Field orientation="horizontal">
              <FieldLabel htmlFor="festival-repeat">
                从这天起，每年公历同日重复
              </FieldLabel>
              <Switch
                id="festival-repeat"
                disabled={busy}
                checked={yearly}
                onCheckedChange={setYearly}
              />
            </Field>
            {yearly && date.endsWith("-02-29") && (
              <FieldDescription>只在闰年的 2 月 29 日显示。</FieldDescription>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field className="min-w-0">
                <FieldLabel htmlFor="festival-scene">景物</FieldLabel>
                <SelectField
                  id="festival-scene"
                  disabled={busy}
                  value={scene}
                  onValueChange={setScene}
                  items={[
                    { value: "", label: "无" },
                    ...festivalScenes.map((value) => ({
                      value,
                      label: assetName(value),
                    })),
                  ]}
                />
                {scene && <SceneryPrint id={scene} dark={dark} />}
              </Field>
              <Field className="min-w-0">
                <FieldLabel htmlFor="festival-effect">动效</FieldLabel>
                <SelectField
                  id="festival-effect"
                  disabled={busy}
                  value={effect}
                  onValueChange={setEffect}
                  items={[
                    { value: "", label: "无" },
                    ...festivalEffects.map((value) => ({
                      value,
                      label: assetName(value),
                    })),
                  ]}
                />
                {effect && <SceneryPrint id={effect} dark={dark} />}
              </Field>
            </div>
            <FieldDescription>
              {off
                ? "所选素材有已关闭的项目，在素材库开启后才会出现在画卷上。"
                : "素材会出现在节日当天的画卷上，也可以留空。"}
            </FieldDescription>
            {error && (
              <FieldError>
                {error.message}
                {error instanceof ApiError && error.status === 409 && (
                  <Button type="button" variant="link" onClick={onReload}>
                    重新读取
                  </Button>
                )}
              </FieldError>
            )}
          </FieldGroup>
          <DialogFooter>
            {festival && (
              <AlertDialog>
                <AlertDialogTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      className="sm:mr-auto"
                    />
                  }
                >
                  <Trash2 data-icon="inline-start" />
                  删除
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>删除节日？</AlertDialogTitle>
                    <AlertDialogDescription className="wrap-anywhere">
                      将移除「{festival.name}」
                      {festival.yearly ? "的所有重复日期" : ""}
                      和对应布景，保留当天的小旗。
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>取消</AlertDialogCancel>
                    <AlertDialogAction onClick={() => void submit(true)}>
                      确认删除
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={onClose}
            >
              取消
            </Button>
            <Button type="submit" disabled={invalid}>
              {busy ? "处理中…" : "保存节日"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
