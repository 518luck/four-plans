import { ReactPptxViewer, setWasmSource } from "@extend-ai/react-pptx";
import wasm from "@extend-ai/react-pptx/pptx_wasm_bg.wasm?url";
import "@extend-ai/react-pptx/styles.css";
import { failed, type ViewerProps } from "./Viewer";

setWasmSource(new URL(wasm, location.href).href);

export default function Slides({ data }: ViewerProps) {
  return (
    <div className="chat-file-canvas">
      <ReactPptxViewer
        source={data}
        defaultZoom="fit-width"
        showToolbar
        showThumbnails
        style={{ height: "100%" }}
        renderError={() => failed}
      />
    </div>
  );
}
