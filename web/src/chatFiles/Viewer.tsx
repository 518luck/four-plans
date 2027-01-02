import { Button } from "@/components/ui/button";
import PageLoading from "../PageLoading";

export type ViewerProps = {
  data: ArrayBuffer;
  name: string;
  editing: boolean;
  readOnly?: boolean;
  edit: () => void;
  cancel: () => void;
  save: (exportBytes: () => Promise<ArrayBuffer>) => void;
  onEditableChange?: (editable: boolean) => void;
  onExporterChange?: (
    exportBytes: (() => Promise<ArrayBuffer>) | undefined,
  ) => void;
};
export const loading = <PageLoading>正在打开文件…</PageLoading>;
export const failed = (
  <div className="chat-file-message" role="alert">
    <p className="text-sm">无法预览此文件，请下载后查看。</p>
  </div>
);

export function ViewerFailure({ cancel }: { cancel?: () => void }) {
  return (
    <div className="chat-file-message" role="alert">
      <p className="text-sm">无法预览此文件，请下载后查看。</p>
      {cancel && (
        <Button variant="outline" onClick={cancel}>
          取消编辑
        </Button>
      )}
    </div>
  );
}
