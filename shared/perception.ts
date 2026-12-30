import { productPages, type ProductPage } from "./productContext.ts";
import { productSkillName } from "./systemSkills.ts";

export type PerceptionScope = "global" | ProductPage;
export type PerceptionScopes = Partial<Record<PerceptionScope, string[]>>;

export function perceptionScopeName(scope: PerceptionScope) {
  return scope === "global" ? "全局感知" : productPages[scope];
}

export function perceptionScopeCrumb(scope: PerceptionScope) {
  return perceptionScopeName(scope).split(" → ").pop()!;
}

export const defaultGlobalPerception = [
  `builtin:${productSkillName}`,
  "context:runtime",
];
