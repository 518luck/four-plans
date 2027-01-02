import { useEffect, useRef } from "react";
import {
  useXlsxViewerController,
  XlsxViewer,
  setWasmSource,
  type XlsxCellStyleInput,
} from "@extend-ai/react-xlsx";
import wasm from "@extend-ai/react-xlsx/duke_sheets_wasm_bg.wasm?url";
import { Input } from "@/components/ui/input";
import { errorFields, logger } from "../../../shared/logger.ts";
import EditorBar from "./EditorBar";
import { ViewerFailure, type ViewerProps } from "./Viewer";
import { configureWasmSource } from "./wasm";

configureWasmSource(() =>
  setWasmSource(new URL(wasm, location.href).href),
);

const formats: Record<string, string> = {
  数字: "#,##0.00",
  人民币: '"¥"#,##0.00',
  百分比: "0.00%",
  日期: "yyyy-mm-dd",
};

export default function Excel(props: ViewerProps) {
  const {
    data,
    name,
    editing,
    readOnly,
    onEditableChange,
    onExporterChange,
  } = props;
  const editor = useXlsxViewerController({
    file: data,
    fileName: name,
    readOnly: !editing,
    locale: "zh-CN",
  });
  const {
    activeCellAddress: address,
    activeSheet: sheet,
    selectedCellFormula,
    selectedValue,
  } = editor;
  const loggedError = useRef<unknown>(undefined);
  useEffect(() => {
    if (!editor.error || loggedError.current === editor.error) return;
    loggedError.current = editor.error;
    logger.warn({
      event: "chat.xlsx_open_failed",
      format: "xlsx",
      ...errorFields(editor.error, [name]),
    });
  }, [editor.error, name]);
  const canEdit = !!sheet && !readOnly && !editor.error;
  useEffect(() => {
    onEditableChange?.(canEdit);
    return () => onEditableChange?.(false);
  }, [canEdit, onEditableChange]);
  const id = address && sheet?.cellStyleIds?.[address];
  const font = typeof id === "number" ? sheet?.styleById[id]?.font : undefined;
  function style(patch: XlsxCellStyleInput) {
    if (editor.selection) editor.setRangeStyle(editor.selection, patch);
    else editor.setSelectedCellStyle(patch);
  }
  async function bytes() {
    const file = await editor.getXlsxBytes();
    if (!file) throw Error();
    return new Uint8Array(file).buffer;
  }
  useEffect(() => {
    onExporterChange?.(canEdit ? bytes : undefined);
    return () => onExporterChange?.(undefined);
  }, [canEdit, bytes, onExporterChange]);
  if (editor.error)
    return <ViewerFailure cancel={editing ? props.cancel : undefined} />;
  const value = selectedCellFormula
    ? "=" + selectedCellFormula.replace(/^=/, "")
    : selectedValue;
  return (
    <>
      {sheet && (
        <EditorBar
          editing={editing}
          editor={editor}
          font={font}
          setFont={(name) => style({ font: { name } })}
          setSize={(size) => style({ font: { size } })}
          setNumberFormat={(label) =>
            style({
              numberFormat:
                label === "常规"
                  ? { formatType: "general" }
                  : { formatType: "custom", formatString: formats[label] },
            })
          }
          bold={() => style({ font: { bold: !font?.bold } })}
          italic={() => style({ font: { italic: !font?.italic } })}
          underline={() =>
            style({
              font: {
                underline:
                  font?.underline && font.underline !== "none"
                    ? "none"
                    : "single",
              },
            })
          }
          align={(horizontal) => style({ alignment: { horizontal } })}
        />
      )}
      {editing && (
        <div className="chat-file-formula">
          <span>{address}</span>
          <Input
            key={address + "-" + value}
            aria-label="单元格内容或公式"
            disabled={!address}
            defaultValue={value}
            placeholder="输入值或公式后按 Enter 应用"
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") event.currentTarget.value = value;
              if (event.key === "Enter" || event.key === "Escape")
                event.currentTarget.blur();
            }}
            onBlur={(event) => {
              const text = event.currentTarget.value;
              if (text === value) return;
              if (text.startsWith("=")) editor.setSelectedCellFormula(text);
              else editor.setSelectedCellValue(text);
            }}
          />
        </div>
      )}
      <div className="chat-file-canvas">
        <XlsxViewer
          controller={editor}
          height="100%"
          showDefaultToolbar={false}
        />
      </div>
    </>
  );
}
