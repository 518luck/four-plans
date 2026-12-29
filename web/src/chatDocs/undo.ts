import type { Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { UndoManager } from "yjs";

// Open Artifacts apps/dashboard/src/viewer/doc/suggestions.ts
export const SUGGESTION_TR_META = "oaSuggesting$";

// OAA bundles a patched y-prosemirror with its own plugin keys. Use its
// actual undo manager to keep adjacent typing out of a review decision.
export function dispatchUndoStep(view: EditorView, tr: Transaction) {
  const undo = view.state.plugins
    .map((plugin) => plugin.getState(view.state)?.undoManager)
    .find((manager): manager is UndoManager => manager instanceof UndoManager);
  undo?.stopCapturing();
  view.dispatch(tr);
  undo?.stopCapturing();
}
