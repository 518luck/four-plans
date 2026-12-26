import type { EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import type { Dispatch, SetStateAction } from "react";

export const concepts = ["Tool", "Rule", "Skills", "MCP"] as const;

// 用文中的会议对照表定位示例，文章改名或移动后仍然有效。
export function meetingDecorations(
  setTarget: Dispatch<SetStateAction<HTMLElement | null>>,
) {
  return ({ doc }: EditorState) => {
    let offset = 0;
    for (const block of doc.children) {
      if (
        block.type.name === "table" &&
        block.childCount === concepts.length + 1 &&
        block.firstChild?.textContent.includes("会议") &&
        concepts.every((name, index) => {
          const cell = block.child(index + 1).firstChild;
          return cell?.textContent.split(/[（(\s]/, 1)[0] === name;
        })
      ) {
        // 装饰只存在于视图中，不占用文档位置，也不进入 Markdown 或撤销历史。
        const example = Decoration.widget(
          offset,
          () => {
            const target = document.createElement("div");
            setTarget(target);
            return target;
          },
          {
            key: "meeting-notes",
            stopEvent: () => true,
            ignoreSelection: true,
            destroy(node) {
              setTarget((current) => (current === node ? null : current));
            },
          },
        );
        return DecorationSet.create(doc, [example]);
      }
      offset += block.nodeSize;
    }
    return null;
  };
}
