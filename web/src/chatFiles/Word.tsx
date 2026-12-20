import { useEffect, useState } from "react";
import {
  DocxEditorViewer,
  setWasmSource,
  useDocxEditor,
} from "@extend-ai/react-docx";
import wasm from "@extend-ai/react-docx/docx_wasm_bg.wasm?url";
import EditorBar from "./EditorBar";
import { ViewerFailure, type ViewerProps } from "./Viewer";

setWasmSource(new URL(wasm, location.href).href);

export default function Word(props: ViewerProps) {
  const { data, name, editing } = props;
  const editor = useDocxEditor({ useWorker: true });
  const [ready, setReady] = useState(false);
  const { importDocxFile } = editor;
  useEffect(() => {
    void importDocxFile(new File([data], name)).then(() => setReady(true));
  }, [data, name, importDocxFile]);
  if (editor.importError)
    return <ViewerFailure cancel={editing ? props.cancel : undefined} />;
  return (
    <>
      {ready && !editor.isImporting && !editor.viewOnlyReason && (
        <EditorBar
          {...props}
          editor={editor}
          bytes={editor.getDocxBytes}
          setFont={editor.setFontFamily}
          setSize={editor.setFontSize}
          font={editor.selectedRunStyle}
          bold={editor.toggleBold}
          italic={editor.toggleItalic}
          underline={editor.toggleUnderline}
          align={editor.setAlignment}
        />
      )}
      <div className="chat-file-canvas">
        <DocxEditorViewer
          editor={editor}
          mode={editing ? "edit" : "read-only"}
          defaultZoom="fit-width"
          style={{ height: "100%" }}
        />
      </div>
    </>
  );
}
