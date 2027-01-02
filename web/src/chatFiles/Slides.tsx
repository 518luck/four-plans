import { ReactPptxViewer, setWasmSource } from "@extend-ai/react-pptx";
import wasm from "@extend-ai/react-pptx/pptx_wasm_bg.wasm?url";
import "@extend-ai/react-pptx/styles.css";
import { errorFields, logger } from "../../../shared/logger.ts";
import { failed, type ViewerProps } from "./Viewer";
import { configureWasmSource } from "./wasm";

configureWasmSource(() =>
  setWasmSource(new URL(wasm, location.href).href),
);

export default function Slides({ data, name }: ViewerProps) {
  return (
    <div className="chat-file-canvas">
      <ReactPptxViewer
        source={data}
        defaultZoom="fit-width"
        showToolbar
        showThumbnails
        style={{ height: "100%" }}
        renderError={() => failed}
        onError={(error) => {
          if (error.code === "aborted") return;
          logger.warn({
            event: "chat.pptx_open_failed",
            format: "pptx",
            ...errorFields(error, [name]),
          });
        }}
      />
    </div>
  );
}
