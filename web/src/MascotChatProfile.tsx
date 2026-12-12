import { useId, useState, type ReactNode } from "react";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import type { BoopFaceSkin } from "boopface";
import {
  Box,
  Brain,
  ChevronDown,
  PanelRight,
  Smile,
  type LucideIcon,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  isPersonality,
  personalities,
} from "../../shared/mascotPersonalities.mts";
import { effortLabels } from "./aiChatModels";
import { chatRoleOptions } from "./aiChatRoles";
import {
  ChatModelMenuItems,
  type ChatModelSelectProps,
} from "./ChatModelSelect";
import { MascotPreview } from "./MascotSkinPicker";
import type { MascotSettingsState } from "./useMascotSettings";

function ProfileMenu({
  label,
  icon: Icon,
  value,
  detail,
  disabled,
  children,
}: {
  label: string;
  icon?: LucideIcon;
  value: string;
  detail?: string;
  disabled: boolean;
  children: ReactNode;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <Button variant="ghost" size="sm" className="mascot-profile-choice" />
        }
        aria-label={`${label}：${value}`}
        aria-description={detail}
      >
        {Icon && (
          <span className="mascot-profile-label">
            <Icon data-icon="inline-start" />
            {label}
          </span>
        )}
        <span className="mascot-profile-value">
          <span className="line-clamp-2" title={value}>
            {value}
          </span>
          {detail && (
            <small className="truncate" title={detail}>
              {detail}
            </small>
          )}
        </span>
        <ChevronDown data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="chat-model-list"
        aria-label={label}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function MascotChatProfile({
  name,
  skin,
  role,
  roleError,
  config,
  modelPicker,
  modelError,
}: {
  name: string;
  skin: BoopFaceSkin | null;
  role?: ReturnType<typeof chatRoleOptions>[number];
  roleError: boolean;
  config: MascotSettingsState;
  modelPicker: ChatModelSelectProps;
  modelError: boolean;
}) {
  const id = useId();
  const wide = useMediaQuery("(min-width: 1440px) and (min-height: 520px)", {
    noSsr: true,
  });
  const [expanded, setExpanded] = useState(true);
  const { models, loading: modelsLoading, disabled: busy } = modelPicker;
  const {
    selectedPersonality: personality,
    selectedMascotPersona,
    saveError,
  } = config;
  const settingsDisabled = busy || config.saving || !config.settings;
  const roleOptions = chatRoleOptions(
    config.roles ?? [],
    selectedMascotPersona,
  );
  const roleLabel = roleError
    ? "角色读取失败"
    : (role?.label ?? "正在读取角色…");
  const customRole = role?.value.startsWith("custom_") && !role.disabled;
  const { reasoning } = models;
  const modelLabel =
    models.selectedLabel ??
    (modelError
      ? "读取失败"
      : modelsLoading
        ? "加载中…"
        : models.groups.length
          ? "待选择"
          : "未配置");

  const trigger = (
    <Button
      variant="ghost"
      size="icon"
      className="ms-auto"
      aria-label="助手信息"
      title="助手信息"
      aria-controls={wide && expanded ? id : undefined}
      aria-expanded={wide ? expanded : undefined}
      onClick={wide ? () => setExpanded(!expanded) : undefined}
    >
      <PanelRight />
    </Button>
  );
  const content = (
    <>
      <CardHeader className="grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3">
        <div className="row-span-2 pointer-events-none">
          <MascotPreview skin={skin} size={42} />
        </div>
        <CardTitle className="truncate" title={name}>
          {name}
        </CardTitle>
        <CardDescription>
          <ProfileMenu
            label="助手角色"
            value={roleLabel}
            disabled={settingsDisabled || !config.roles}
          >
            <DropdownMenuGroup>
              <DropdownMenuRadioGroup
                value={selectedMascotPersona}
                onValueChange={config.changeMascotPersona}
              >
                <DropdownMenuRadioItem value="" closeOnClick>
                  跟随 AI 聊天默认角色
                </DropdownMenuRadioItem>
                {roleOptions.map(({ value, label, disabled }) => (
                  <DropdownMenuRadioItem
                    key={value}
                    value={value}
                    disabled={disabled}
                    closeOnClick
                  >
                    {label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </ProfileMenu>
        </CardDescription>
      </CardHeader>
      <CardContent className="gap-0">
        {role && personality && (
          <ProfileMenu
            label="性格"
            icon={Smile}
            value={personalities[personality].label}
            detail={customRole ? "回复口吻跟随角色" : undefined}
            disabled={settingsDisabled}
          >
            <DropdownMenuGroup>
              <DropdownMenuRadioGroup
                value={personality}
                onValueChange={(next) => {
                  if (isPersonality(next))
                    void config.save({ personality: next }, "personality");
                }}
              >
                {Object.entries(personalities).map(([value, preset]) => (
                  <DropdownMenuRadioItem key={value} value={value} closeOnClick>
                    {preset.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </ProfileMenu>
        )}
        <ProfileMenu
          label="模型"
          icon={Box}
          value={modelLabel}
          detail={models.providerName}
          disabled={busy || modelsLoading || !models.groups.length}
        >
          <ChatModelMenuItems models={models} onChange={modelPicker.onChange} />
        </ProfileMenu>
        {models.selected && (
          <ProfileMenu
            label="思考"
            icon={Brain}
            value={models.effortLabel}
            disabled={busy || !reasoning || reasoning.levels.length < 2}
          >
            <DropdownMenuGroup>
              <DropdownMenuRadioGroup value={models.effort}>
                {reasoning?.levels.map((level) => (
                  <DropdownMenuRadioItem
                    key={level}
                    value={level}
                    closeOnClick
                    onClick={() => modelPicker.onEffortChange(level)}
                  >
                    {effortLabels[level]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuItem
                disabled={!models.effortOverride}
                onClick={() => modelPicker.onEffortChange(undefined)}
              >
                恢复模型默认
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </ProfileMenu>
        )}
        {(saveError?.field === "mascotRole" ||
          saveError?.field === "personality") && (
          <Alert variant="destructive" className="mt-1 px-2 py-1">
            <AlertDescription>{saveError.message}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </>
  );

  if (wide)
    return (
      <>
        {trigger}
        {expanded && (
          <Card
            id={id}
            role="region"
            aria-label="助手信息"
            size="sm"
            className="mascot-chat-profile"
          >
            {content}
          </Card>
        )}
      </>
    );
  return (
    <Popover>
      <PopoverTrigger render={trigger} />
      <PopoverContent
        render={<Card size="sm" />}
        align="end"
        aria-label="助手信息"
        className="mascot-chat-profile w-64 max-w-[calc(100vw-2rem)] rounded-xl px-0"
      >
        {content}
      </PopoverContent>
    </Popover>
  );
}
