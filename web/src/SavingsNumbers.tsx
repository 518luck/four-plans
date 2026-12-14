import NumberFlow from "@number-flow/react";
import { moneyParts } from "./savings";

export function AnimatedMoney({
  cents,
  precision = 2,
}: {
  cents: number;
  precision?: number;
}) {
  return <NumberFlow locales="zh-CN" {...moneyParts(cents, precision)} />;
}

export function AnimatedShare({ share }: { share: string }) {
  // 保留不足 0.1%、接近 100% 和没有支出时的特殊提示。
  const value = Number.parseFloat(share);
  return Number.isFinite(value) ? (
    <NumberFlow value={value} suffix="%" />
  ) : (
    share
  );
}
