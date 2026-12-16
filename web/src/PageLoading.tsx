import type { ReactNode } from "react";

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

export default function PageLoading({ children }: { children: ReactNode }) {
  return (
    <div className="page-loading" role="status">
      <BrandMark />
      <span className="page-loading-label">{children}</span>
    </div>
  );
}
