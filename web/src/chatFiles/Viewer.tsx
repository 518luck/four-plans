import { Button } from "@/components/ui/button";

export type ViewerProps = {
  data: ArrayBuffer;
  name: string;
  editing: boolean;
  readOnly?: boolean;
  edit: () => void;
  cancel: () => void;
  save: (exportBytes: () => Promise<ArrayBuffer>) => void;
};
export const loading = (
  <p className="m-auto text-sm" role="status">
    正在打开文件…
  </p>
);
export const failed = (
  <p className="m-auto p-5 text-sm" role="alert">
    无法预览此文件，请下载后查看。
  </p>
);

export function ViewerFailure({ cancel }: { cancel?: () => void }) {
  return (
    <>
      {failed}
      {cancel && (
        <Button variant="outline" onClick={cancel}>
          取消编辑
        </Button>
      )}
    </>
  );
}
