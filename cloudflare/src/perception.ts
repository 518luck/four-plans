import {
  defaultGlobalPerception,
  type PerceptionScopes,
} from "../../shared/perception";
import { productPages } from "../../shared/productContext";
import { bad } from "./domain";

type DB = Pick<D1Database, "prepare">;

const itemId =
  /^(builtin|skill|tool|mcp|extension|context):[\p{L}\p{M}\p{N}_.-]{1,128}$/u;

function scopes(value: string | null): PerceptionScopes {
  return {
    global: defaultGlobalPerception,
    ...(value ? JSON.parse(value) : {}),
  };
}

export async function loadPerception(db: DB) {
  const value = await db
    .prepare("SELECT value FROM settings WHERE key = 'perception_scopes'")
    .first<string>("value");
  return scopes(value);
}

export async function savePerception(
  db: DB,
  { scope, items }: Record<string, unknown>,
  stamp: string,
) {
  if (
    typeof scope !== "string" ||
    (scope !== "global" && !Object.hasOwn(productPages, scope))
  )
    return bad("请选择有效的感知范围");
  if (
    !Array.isArray(items) ||
    items.some((item) => typeof item !== "string" || !itemId.test(item))
  )
    return bad("感知范围条目标识不正确");

  // Removing a page restores the shared list. An empty global list is explicit.
  const patch = {
    [scope]: scope === "global" || items.length ? [...new Set(items)] : null,
  };
  const value = await db
    .prepare(
      `INSERT INTO settings(key, value, updated_at)
       VALUES('perception_scopes', json_patch('{}', ?1), ?2)
       ON CONFLICT(key) DO UPDATE SET value = json_patch(settings.value, ?1),
         updated_at = excluded.updated_at RETURNING value`,
    )
    .bind(JSON.stringify(patch), stamp)
    .first<string>("value");
  return scopes(value);
}
