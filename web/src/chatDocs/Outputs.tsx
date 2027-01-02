import { useMemo } from "react";
import { FileSpreadsheet, FileText, Presentation } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AiChatMessage } from "../../../shared/contracts";
import { replyFiles, type ChatArtifact } from "../chatFiles/artifacts";

/** Distinct files produced in the session, newest first. */
export function sessionOutputs(
  messages: readonly Pick<AiChatMessage, "id" | "role" | "content">[],
) {
  const seen = new Set<string>();
  const outputs: ChatArtifact[] = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    for (const file of replyFiles(messages[i]).reverse()) {
      if (seen.has(file.name)) continue;
      seen.add(file.name);
      outputs.push(file);
    }
  }
  return outputs;
}

function OutputIcon({ format }: { format: ChatArtifact["format"] }) {
  const Icon =
    format === "xlsx"
      ? FileSpreadsheet
      : format === "pptx"
        ? Presentation
        : FileText;
  return <Icon aria-hidden="true" className="size-4" />;
}

/** Generated documents sit above the creation entries, like Claude's sidebar. */
export function SessionOutputs({
  messages,
  editing,
  onOpen,
}: {
  messages: readonly Pick<AiChatMessage, "id" | "role" | "content">[];
  editing: boolean;
  onOpen: (file: ChatArtifact) => void;
}) {
  const outputs = useMemo(() => sessionOutputs(messages), [messages]);
  if (!outputs.length) return null;
  return (
    <section aria-label="输出" className="mb-6">
      <h3 className="px-2.5 text-xs text-muted-foreground">输出</h3>
      <ul className="mt-2.5 grid gap-0.5">
        {outputs.map((file) => (
          <li key={file.name}>
            <Button
              variant="ghost"
              size="lg"
              className="h-10 w-full justify-start gap-2.5 px-2.5 font-normal"
              disabled={editing}
              title={file.name}
              onClick={() => onOpen(file)}
            >
              <span className="rounded-md bg-muted p-1.5 text-muted-foreground">
                <OutputIcon format={file.format} />
              </span>
              <span className="min-w-0 truncate">{file.name}</span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
