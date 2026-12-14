import NumberFlow from "@number-flow/react";

export default function ClockNumber({
  value,
  hours = false,
}: {
  value: number;
  hours?: boolean;
}) {
  return (
    <NumberFlow
      value={value}
      format={{ minimumIntegerDigits: 2 }}
      trend={1}
      digits={{ 1: { max: hours ? 2 : 5 } }}
    />
  );
}
