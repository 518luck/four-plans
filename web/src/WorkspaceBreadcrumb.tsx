import { ChevronRight } from "lucide-react";

export default function WorkspaceBreadcrumb({
  page,
  parent,
  onOpenParent,
  onOpenOverview,
}: {
  page: string;
  parent?: string;
  onOpenParent?: () => void;
  onOpenOverview: () => void;
}) {
  return (
    <div className="breadcrumb">
      <button
        type="button"
        className="breadcrumb-home"
        aria-label="四格计划，返回计划总览"
        title="返回计划总览"
        onClick={onOpenOverview}
      >
        <img src="/favicon.svg" alt="" width={18} height={18} />
      </button>
      <span>四格计划</span>
      <ChevronRight size={13} aria-hidden="true" />
      {parent && (
        <>
          <button
            type="button"
            className="breadcrumb-parent"
            onClick={onOpenParent}
          >
            {parent}
          </button>
          <ChevronRight size={13} aria-hidden="true" />
        </>
      )}
      <strong>{page}</strong>
    </div>
  );
}
