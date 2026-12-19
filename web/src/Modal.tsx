import { useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export default function Modal({
  title,
  headerAction,
  onClose,
  onCloseButton = onClose,
  children,
  fixedHeight,
}: {
  title: string;
  headerAction?: ReactNode;
  onClose: () => void;
  onCloseButton?: () => void;
  children: ReactNode;
  fixedHeight?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(open, { reason }) => {
        if (open) return;
        if (reason === "close-press") onCloseButton();
        else onClose();
      }}
    >
      <DialogContent
        className="modal"
        data-fixed-height={fixedHeight || undefined}
        ref={panel}
        initialFocus={() =>
          panel.current?.querySelector<HTMLElement>("[data-autofocus]") ?? true
        }
        showCloseButton={false}
      >
        <DialogHeader className="modal-header">
          <DialogTitle>{title}</DialogTitle>
          <div className="flex items-center gap-1 sm:gap-2">
            {headerAction}
            <DialogClose
              render={
                <Button variant="ghost" size="icon-sm" aria-label="关闭弹窗" />
              }
            >
              <X />
            </DialogClose>
          </div>
        </DialogHeader>
        {fixedHeight ? <div className="modal-body">{children}</div> : children}
      </DialogContent>
    </Dialog>
  );
}
