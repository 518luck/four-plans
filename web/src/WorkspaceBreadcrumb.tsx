import { Button } from "@/components/ui/button";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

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
    <Breadcrumb aria-label="当前位置">
      <BreadcrumbList className="breadcrumb">
        <BreadcrumbItem>
          <Button
            variant="ghost"
            size="sm"
            onClick={onOpenOverview}
            aria-label="四格计划，返回计划总览"
          >
            <img src="/favicon.svg" alt="" width={18} height={18} />
            <span className={parent ? "max-[360px]:sr-only" : undefined}>
              四格计划
            </span>
          </Button>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        {parent && (
          <>
            <BreadcrumbItem>
              {onOpenParent ? (
                <Button variant="ghost" size="sm" onClick={onOpenParent}>
                  {parent}
                </Button>
              ) : (
                <span className="breadcrumb-parent">{parent}</span>
              )}
            </BreadcrumbItem>
            <BreadcrumbSeparator />
          </>
        )}
        <BreadcrumbItem>
          <BreadcrumbPage>{page}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}
