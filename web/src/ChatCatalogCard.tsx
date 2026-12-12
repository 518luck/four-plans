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

export function ChatCatalogCard({
  trigger,
  icon,
  title,
  toggle,
  children,
  footer,
}: {
  trigger?: ReactNode;
  icon: ReactNode;
  title: ReactNode;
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
            <div>{title}</div>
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
