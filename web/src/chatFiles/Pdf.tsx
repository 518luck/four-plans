import { errorFields, logger } from "../../../shared/logger.ts";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
  type RenderTask,
} from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Button } from "@/components/ui/button";
import { failed, type ViewerProps } from "./Viewer";

GlobalWorkerOptions.workerSrc = worker;

export default function Pdf({ data }: ViewerProps) {
  const [doc, setDoc] = useState<PDFDocumentProxy>();
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const task = getDocument({
      data: data.slice(0),
      cMapUrl: "/pdfjs/cmaps/",
      standardFontDataUrl: "/pdfjs/standard_fonts/",
      wasmUrl: "/pdfjs/wasm/",
    });
    task.promise.then(setDoc, (error) => {
      if (task.destroyed) return;
      logger.warn({ event: "chat.pdf_open_failed", ...errorFields(error) });
      setError(true);
    });
    return () => {
      void task.destroy();
    };
  }, [data]);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !doc) return;
    let cancelled = false;
    let task: RenderTask | undefined;
    doc
      .getPage(page)
      .then((p) => {
        if (cancelled) return;
        const size = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({
          scale: 2400 / Math.max(size.width, size.height),
        });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.parentElement?.scrollTo(0, 0);
        task = p.render({ canvas, viewport });
        return task.promise;
      })
      .catch((error) => {
        if (cancelled) return;
        logger.warn({
          event: "chat.pdf_render_failed",
          page,
          ...errorFields(error),
        });
        setError(true);
      });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, page]);
  if (error) return failed;
  return (
    <>
      {doc && (
        <div className="chat-file-tools justify-center text-sm">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="上一页"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft />
          </Button>
          {page} / {doc.numPages}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="下一页"
            disabled={page >= doc.numPages}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
      )}
      <div className="chat-file-canvas p-3">
        <canvas ref={ref} className="mx-auto w-full max-w-5xl shadow-sm" />
      </div>
    </>
  );
}
