import { motion, useReducedMotion } from "motion/react";

export default function SidebarActivePill() {
  const reduceMotion = useReducedMotion();
  return (
    <motion.span
      layoutId="sidebar-active-pill"
      className="nav-active-pill"
      transition={
        reduceMotion
          ? { duration: 0 }
          : { type: "spring", stiffness: 460, damping: 32 }
      }
    />
  );
}
