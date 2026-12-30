import { useRef, useState, type ReactNode } from "react";
import { ChevronDown, CodeXml } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import Modal from "./Modal";

export function PrincipleModal({
  title,
  onClose,
  principle,
  backLabel = "返回配置",
  extraAction,
  children,
}: {
  title: string;
  onClose: () => void;
  principle: ReactNode;
  backLabel?: string;
  extraAction?: ReactNode;
  children: ReactNode;
}) {
  const [showPrinciple, setShowPrinciple] = useState(false);
  const action = useRef<HTMLButtonElement>(null);

  function back() {
    setShowPrinciple(false);
    action.current?.focus();
  }

  if (!principle)
    return (
      <Modal title={title} onClose={onClose} headerAction={extraAction}>
        {children}
      </Modal>
    );

  return (
    <Modal
      title={title}
      onClose={onClose}
      onEscapeKey={showPrinciple ? back : onClose}
      fixedHeight
      headerAction={
        <>
          {!showPrinciple && extraAction}
          <Button
            ref={action}
            type="button"
            variant="outline"
            size="sm"
            className="w-17"
            aria-label={showPrinciple ? backLabel : undefined}
            onClick={showPrinciple ? back : () => setShowPrinciple(true)}
          >
            {showPrinciple ? "返回" : "原理"}
          </Button>
        </>
      }
    >
      {showPrinciple && (
        <div className="modal-body flex flex-col gap-5 p-5 text-sm leading-relaxed wrap-anywhere sm:p-6">
          {principle}
        </div>
      )}
      <div className="modal-body" hidden={showPrinciple}>
        {children}
      </div>
    </Modal>
  );
}

declare const __CHAT_EXTENSION_SOURCE__: typeof import("../scripts/chatExtensionSource").chatExtensionSource;

export function Step({
  step,
  title,
  guide,
  children,
}: {
  step: keyof typeof __CHAT_EXTENSION_SOURCE__;
  title: string;
  guide: string;
  children: ReactNode;
}) {
  return (
    <Collapsible>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{title}</h3>
        <CollapsibleTrigger
          aria-label={"查看源码 · " + title}
          render={<Button variant="outline" size="sm" />}
        >
          <CodeXml data-icon="inline-start" />
          源码
          <ChevronDown data-icon="inline-end" />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <p className="text-muted-foreground">{guide}</p>
        {__CHAT_EXTENSION_SOURCE__[step].map(({ file, start, end, code }) => (
          <figure
            key={file + start}
            className="grid min-w-0 gap-1.5 pt-3 last:pb-3"
          >
            <figcaption className="font-mono text-xs wrap-anywhere text-muted-foreground">
              {file} · L{start}
              {end !== start && "–" + end}
            </figcaption>
            <pre className="rounded-lg bg-muted p-3 text-xs leading-5 wrap-anywhere whitespace-pre-wrap">
              <code>{code}</code>
            </pre>
          </figure>
        ))}
      </CollapsibleContent>
      <div className="flex flex-col gap-2">{children}</div>
    </Collapsible>
  );
}
