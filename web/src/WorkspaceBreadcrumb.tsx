import { Fragment } from "react";
import { Button } from "@/components/ui/button";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

export type BreadcrumbTrailItem = {
  label: string;
  onClick?: () => void;
};

export default function WorkspaceBreadcrumb({
  page,
  trail = [],
  onOpenOverview,
}: {
  page: string;
  trail?: BreadcrumbTrailItem[];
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
            <span className={trail.length ? "max-[360px]:sr-only" : undefined}>
              四格计划
            </span>
          </Button>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        {trail.map(({ label, onClick }) => (
          <Fragment key={label}>
            <BreadcrumbItem>
              {onClick ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="breadcrumb-link"
                  onClick={onClick}
                >
                  {label}
                </Button>
              ) : (
                <span className="breadcrumb-parent">{label}</span>
              )}
            </BreadcrumbItem>
            <BreadcrumbSeparator />
          </Fragment>
        ))}
        <BreadcrumbItem>
          <BreadcrumbPage>{page}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}
