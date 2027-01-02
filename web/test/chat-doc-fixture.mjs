import { getOadSchema } from "@open-agent-artifacts/editor/schema";
import { prosemirrorJSONToYDoc } from "y-prosemirror";
import { markdownContent } from "../src/chatDocs/markdown";

/** Build a Y.Doc snapshot for tests that need formatted document content. */
export function markdownDoc(markdown, title = "") {
  const ydoc = prosemirrorJSONToYDoc(
    getOadSchema(),
    markdownContent(markdown),
    "default",
  );
  if (title) ydoc.getText("title").insert(0, title);
  return ydoc;
}
