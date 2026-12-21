import {
  ChevronDown,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  PencilLine,
  Redo2,
  Underline,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ViewerProps } from "./Viewer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function FormatMenu({
  label,
  options,
  apply,
}: {
  label: string;
  options: string[];
  apply: (value: string) => void;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />}>
        {label}
        <ChevronDown />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {options.map((option) => (
          <DropdownMenuItem key={option} onClick={() => apply(option)}>
            {option}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function EditorBar({
  readOnly,
  editing,
  edit,
  cancel,
  save,
  bytes,
  editor,
  bold,
  italic,
  underline,
  align,
  font,
  setFont,
  setSize,
  setNumberFormat,
}: ViewerProps & {
  bytes: () => Promise<ArrayBuffer>;
  editor: {
    undo: () => void;
    redo: () => void;
    canUndo: boolean;
    canRedo: boolean;
  };
  bold: () => void;
  italic: () => void;
  underline: () => void;
  align: (value: "left" | "center" | "right") => void;
  setFont: (name: string) => void;
  setSize: (pt: number) => void;
  setNumberFormat?: (format: string) => void;
  font?: { bold?: unknown; italic?: unknown; underline?: unknown };
}) {
  const actions = [
    { label: "撤销", Icon: Undo2, run: editor.undo, disabled: !editor.canUndo },
    { label: "重做", Icon: Redo2, run: editor.redo, disabled: !editor.canRedo },
    { label: "加粗", Icon: Bold, run: bold, pressed: !!font?.bold },
    { label: "斜体", Icon: Italic, run: italic, pressed: !!font?.italic },
    {
      label: "下划线",
      Icon: Underline,
      run: underline,
      pressed: !!font?.underline && font.underline !== "none",
    },
    { label: "左对齐", Icon: AlignLeft, run: () => align("left") },
    { label: "居中", Icon: AlignCenter, run: () => align("center") },
    { label: "右对齐", Icon: AlignRight, run: () => align("right") },
  ];
  return (
    <div className="chat-file-tools flex-wrap">
      {editing ? (
        <>
          <Button size="sm" onClick={() => save(bytes)}>
            保存
          </Button>
          <Button size="sm" variant="outline" onClick={cancel}>
            取消
          </Button>
          <span className="ml-2 text-xs text-muted-foreground">
            保存将替换原文件
          </span>
          <div className="chat-file-list">
            <FormatMenu
              label="字体"
              options={[
                "微软雅黑",
                "宋体",
                "黑体",
                "楷体",
                "Arial",
                "Calibri",
                "Times New Roman",
              ]}
              apply={setFont}
            />
            <FormatMenu
              label="字号"
              options={[
                "9",
                "10",
                "10.5",
                "11",
                "12",
                "14",
                "16",
                "18",
                "20",
                "22",
                "24",
                "28",
                "32",
                "36",
                "48",
              ]}
              apply={(size) => setSize(Number(size))}
            />
            {actions.map(({ label, Icon, run, disabled, pressed }) => (
              <Button
                key={label}
                size="icon-sm"
                variant="ghost"
                aria-label={label}
                title={label}
                aria-pressed={pressed}
                disabled={disabled}
                onMouseDown={(event) => event.preventDefault()}
                onClick={run}
              >
                <Icon />
              </Button>
            ))}
            {setNumberFormat && (
              <FormatMenu
                label="数字格式"
                options={["常规", "数字", "人民币", "百分比", "日期"]}
                apply={setNumberFormat}
              />
            )}
          </div>
        </>
      ) : (
        <Button size="sm" variant="outline" disabled={readOnly} onClick={edit}>
          <PencilLine />
          编辑
        </Button>
      )}
    </div>
  );
}
