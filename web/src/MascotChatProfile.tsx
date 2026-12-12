import { useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import type { BoopFaceSkin } from "boopface";
import {
  Box,
  Brain,
  ChevronDown,
  Coffee,
  Ear,
  Feather,
  Flame,
  Glasses,
  Heart,
  Laugh,
  Leaf,
  MessagesSquare,
  Moon,
  PanelRight,
  Scale,
  Smile,
  Sun,
  Telescope,
  Zap,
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
  DropdownMenuLabel,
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
  type MascotPersonalityId,
} from "../../shared/mascotPersonalities.mts";
import { effortLabels } from "./aiChatModels";
import { chatRoleOptions } from "./aiChatRoles";
import {
  ChatModelMenuItems,
  type ChatModelSelectProps,
} from "./ChatModelSelect";
import { MascotPreview } from "./MascotSkinPicker";
import type { MascotSettingsState } from "./useMascotSettings";

const personalityIcons: Record<MascotPersonalityId, LucideIcon> = {
  easygoing: Leaf,
  chatty: MessagesSquare,
  quiet: Moon,
  cheerful: Sun,
  playful: Laugh,
  curious: Telescope,
  energetic: Flame,
  gentle: Heart,
  listener: Ear,
  rational: Scale,
  direct: Zap,
  dry: Glasses,
  dreamy: Feather,
  shy: Coffee,
};

const personalityChoices = Object.keys(personalities)
  .filter(isPersonality)
  .map((value) => ({
    value,
    label: personalities[value].label,
    Icon: personalityIcons[value],
  }));

function ProfileMenu({
  anchor,
  compact,
  label,
  icon: Icon,
  value,
  detail,
  disabled,
  children,
}: {
  anchor?: RefObject<HTMLDivElement | null>;
  compact?: boolean;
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
          <Button
            variant="ghost"
            size="sm"
            className="mascot-profile-choice"
            data-compact={compact}
          />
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
        {!compact && <ChevronDown data-icon="inline-end" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        anchor={anchor}
        align="end"
        sideOffset={8}
        className="mascot-profile-menu"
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
  const card = useRef<HTMLDivElement>(null);
  // On short screens anchor to the button so the menu can flip above it.
  const anchor = useMediaQuery("(min-height: 520px)", { noSsr: true })
    ? card
    : undefined;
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
          <MascotPreview skin={skin} size={56} />
        </div>
        <CardTitle className="truncate" title={name}>
          {name}
        </CardTitle>
        <CardDescription>
          <ProfileMenu
            anchor={anchor}
            label="助手角色"
            value={roleLabel}
            detail={customRole ? "回复口吻跟随角色" : undefined}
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
      <CardContent className="mascot-profile-controls flex-row flex-wrap gap-2">
        {role && personality && (
          <ProfileMenu
            anchor={anchor}
            compact
            label="性格"
            icon={Smile}
            value={personalities[personality].label}
            disabled={settingsDisabled}
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="max-[900px]:sr-only">
                选择性格
              </DropdownMenuLabel>
              <DropdownMenuRadioGroup
                className="mascot-personalities"
                value={personality}
                onValueChange={(next) => {
                  if (isPersonality(next))
                    void config.save({ personality: next }, "personality");
                }}
              >
                {personalityChoices.map(({ value, label, Icon }) => (
                  <DropdownMenuRadioItem key={value} value={value} closeOnClick>
                    <Icon aria-hidden="true" />
                    {label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </ProfileMenu>
        )}
        {models.selected && (
          <ProfileMenu
            anchor={anchor}
            compact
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
        <ProfileMenu
          anchor={anchor}
          label="模型"
          icon={Box}
          value={modelLabel}
          detail={models.providerName}
          disabled={busy || modelsLoading || !models.groups.length}
        >
          <ChatModelMenuItems models={models} onChange={modelPicker.onChange} />
        </ProfileMenu>
        {(saveError?.field === "mascotRole" ||
          saveError?.field === "personality") && (
          <Alert variant="destructive" className="px-2 py-1">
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
            ref={card}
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
        ref={card}
        render={<Card size="sm" />}
        align="end"
        aria-label="助手信息"
        className="mascot-chat-profile px-0"
      >
        {content}
      </PopoverContent>
    </Popover>
  );
}
