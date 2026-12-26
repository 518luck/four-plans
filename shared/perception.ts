import type { ProductPage } from "./productContext.ts";
import { productSkillName } from "./systemSkills.ts";

export type PerceptionScope = "global" | ProductPage;
export type PerceptionScopes = Partial<Record<PerceptionScope, string[]>>;

export const defaultGlobalPerception = [
  `builtin:${productSkillName}`,
  "context:runtime",
];
