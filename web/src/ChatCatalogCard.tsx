import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { SearchX } from "lucide-react";
import type { ReactNode } from "react";

export function ChatCatalogKind({ kind }: { kind: string }) {
  return (
    <Badge
      variant="outline"
      className="pointer-events-none h-auto min-h-5 max-w-full text-center font-mono text-[11px] leading-tight whitespace-normal text-muted-foreground"
    >
      {kind}
    </Badge>
  );
}

export function ChatCatalogCard({
  trigger,
  icon,
  title,
  kind,
  toggle,
  children,
  footer,
}: {
  trigger?: ReactNode;
  icon: ReactNode;
  title: ReactNode;
  kind: string;
  toggle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <li>
      <Card
        size="sm"
        className="ai-chat-catalog-card relative h-full gap-3 ring-0"
      >
        {trigger}
        <CardHeader className="flex items-center justify-between gap-3">
          <CardTitle className="flex min-w-0 items-center gap-3 wrap-anywhere">
            <span className="ai-chat-catalog-icon">{icon}</span>
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              {title}
              <ChatCatalogKind kind={kind} />
            </div>
          </CardTitle>
          {toggle && (
            <CardAction className="flex self-center">{toggle}</CardAction>
          )}
        </CardHeader>
        <CardContent>
          <CardDescription>{children}</CardDescription>
        </CardContent>
        {footer && (
          <CardFooter className="mt-auto justify-between gap-2.5">
            {footer}
          </CardFooter>
        )}
      </Card>
    </li>
  );
}

export function ChatCatalogNoResults() {
  return (
    <Empty className="border" role="status">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <SearchX />
        </EmptyMedia>
        <EmptyTitle>没有匹配的结果</EmptyTitle>
        <EmptyDescription>试试其他关键词或清空搜索。</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
