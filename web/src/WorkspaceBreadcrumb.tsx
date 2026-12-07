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
            四格计划
          </Button>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        {parent && (
          <>
            <BreadcrumbItem>
              <Button variant="ghost" size="sm" onClick={onOpenParent}>
                {parent}
              </Button>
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
