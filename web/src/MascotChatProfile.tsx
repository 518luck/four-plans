import { useId, useState } from "react";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import type { BoopFaceSkin } from "boopface";
import { Box, Brain, PanelRight, SlidersHorizontal, Smile } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  personalities,
  type MascotPersonalityId,
} from "../../shared/mascotPersonalities.mts";
import type { getChatModels } from "./aiChatModels";
import type { chatRoleOptions } from "./aiChatRoles";
import { MascotPreview } from "./MascotSkinPicker";

export default function MascotChatProfile({
  name,
  skin,
  role,
  roleError,
  personality,
  models,
  modelsLoading,
  modelError,
  onConfigure,
}: {
  name: string;
  skin: BoopFaceSkin | null;
  role?: ReturnType<typeof chatRoleOptions>[number];
  roleError: boolean;
  personality?: MascotPersonalityId;
  models: ReturnType<typeof getChatModels>;
  modelsLoading: boolean;
  modelError: boolean;
  onConfigure: () => void;
}) {
  const id = useId();
  const wide = useMediaQuery("(min-width: 1440px) and (min-height: 520px)", {
    noSsr: true,
  });
  const [expanded, setExpanded] = useState(true);
  const roleLabel = roleError
    ? "角色读取失败"
    : (role?.label ?? "正在读取角色…");
  const customRole = role?.value.startsWith("custom_") && !role.disabled;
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
        <CardDescription className="text-balance">
          <span className="sr-only">角色</span>
          {roleLabel}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl>
          {role && personality && (
            <>
              <dt>
                <Smile />
                性格
              </dt>
              <dd>
                {customRole ? "跟随角色" : personalities[personality].label}
              </dd>
            </>
          )}
          <dt>
            <Box />
            模型
          </dt>
          <dd title={models.selected?.model}>
            {modelLabel}
            {models.providerName && <small>{models.providerName}</small>}
          </dd>
          {models.selected && (
            <>
              <dt>
                <Brain />
                思考
              </dt>
              <dd>{models.effortLabel}</dd>
            </>
          )}
        </dl>
      </CardContent>
      <CardFooter>
        <Button
          className="w-full"
          variant="outline"
          size="sm"
          onClick={onConfigure}
        >
          <SlidersHorizontal data-icon="inline-start" />
          助手配置
        </Button>
      </CardFooter>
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
