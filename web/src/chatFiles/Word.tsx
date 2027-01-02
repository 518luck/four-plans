import { useEffect, useRef, useState } from "react";
import {
  DocxEditorViewer,
  setWasmSource,
  useDocxEditor,
} from "@extend-ai/react-docx";
import wasm from "@extend-ai/react-docx/docx_wasm_bg.wasm?url";
import { errorFields, logger } from "../../../shared/logger.ts";
import EditorBar from "./EditorBar";
import { ViewerFailure, type ViewerProps } from "./Viewer";
import { configureWasmSource } from "./wasm";

configureWasmSource(() =>
  setWasmSource(new URL(wasm, location.href).href),
);

export default function Word(props: ViewerProps) {
  const {
    data,
    name,
    editing,
    readOnly,
    onEditableChange,
    onExporterChange,
  } = props;
  const editor = useDocxEditor({ useWorker: true });
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const importLogged = useRef(false);
  const { importDocxFile } = editor;
  useEffect(() => {
    let active = true;
    void importDocxFile(new File([data], name)).then(
      () => {
        if (active) setReady(true);
      },
      (error) => {
        if (!active || importLogged.current) return;
        importLogged.current = true;
        logger.warn({
          event: "chat.word_open_failed",
          format: "docx",
          stage: "import",
          ...errorFields(error, [name]),
        });
        setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [data, name, importDocxFile]);
  useEffect(() => {
    if (!editor.importError || importLogged.current) return;
    importLogged.current = true;
    logger.warn({
      event: "chat.word_open_failed",
      format: "docx",
      stage: "import",
      ...errorFields(editor.importError, [name]),
    });
  }, [editor.importError, name]);
  const canEdit =
    !readOnly &&
    ready &&
    !editor.isImporting &&
    !editor.viewOnlyReason &&
    !failed &&
    !editor.importError;
  useEffect(() => {
    onEditableChange?.(canEdit);
    return () => onEditableChange?.(false);
  }, [canEdit, onEditableChange]);
  useEffect(() => {
    onExporterChange?.(canEdit ? editor.getDocxBytes : undefined);
    return () => onExporterChange?.(undefined);
  }, [canEdit, editor.getDocxBytes, onExporterChange]);
  if (failed || editor.importError)
    return <ViewerFailure cancel={editing ? props.cancel : undefined} />;
  return (
    <>
      {ready && !editor.isImporting && !editor.viewOnlyReason && (
        <EditorBar
          editing={editing}
          editor={editor}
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
