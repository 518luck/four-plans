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
import { cn } from "cn";
import { isInOpenSelect } from "./interactions";

export default function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (
          !open &&
          !(
            details.reason === "escape-key" &&
            isInOpenSelect(details.event.target)
          )
        ) {
          onClose();
        }
      }}
    >
      <DialogContent
        className={cn("modal", wide && "wide")}
        ref={panel}
        initialFocus={() =>
          panel.current?.querySelector<HTMLElement>("[data-autofocus]") ?? true
        }
        showCloseButton={false}
      >
        <DialogHeader className="modal-header">
          <DialogTitle>{title}</DialogTitle>
          <DialogClose
            render={
              <Button variant="ghost" size="icon-sm" aria-label="关闭弹窗" />
            }
          >
            <X />
          </DialogClose>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
