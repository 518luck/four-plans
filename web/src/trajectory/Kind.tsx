import {
  Heading,
  Info,
  Minimize2,
  Settings,
  Sparkles,
  User,
  Wrench,
} from "lucide-react";
import { kinds, type TrajectoryCellProps as Cell } from "./layout";
import css from "./TrajectoryTable.module.css";
const icons = {
  system: Settings,
  user: User,
  tool: Wrench,
  subtool: Wrench,
  message: Sparkles,
  context: Info,
  generate_title: Heading,
  compacted: Minimize2,
};
const colors = {
  system: css.systemNeutral,
  context: css.contextGreen,
  user: css.user,
  tool: css.toolAmber,
  subtool: css.subtoolAmber,
  message: css.assistantVioletBright,
  generate_title: css.contextGreen,
  compacted: css.compacted,
};
export function Kind({ cell }: { cell: Cell }) {
  const Icon = icons[cell.kind];
  return (
    <span
      className={css.kindTag + " " + colors[cell.kind]}
      title={kinds[cell.kind]}
    >
      <span aria-hidden className={css.kindTagIcon}>
        <Icon size={13} />
      </span>
      <span className={css.kindTagLabel}>{kinds[cell.kind]}</span>
    </span>
  );
}
