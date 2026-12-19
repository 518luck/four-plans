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
  headerStart,
  onClose,
  children,
  fixedHeight,
}: {
  title: string;
  headerStart?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  fixedHeight?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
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
          {headerStart}
          <DialogTitle>{title}</DialogTitle>
          <DialogClose
            render={
              <Button variant="ghost" size="icon-sm" aria-label="关闭弹窗" />
            }
          >
            <X />
          </DialogClose>
        </DialogHeader>
        {fixedHeight ? <div className="modal-body">{children}</div> : children}
      </DialogContent>
    </Dialog>
  );
}
