export const TOOL_LABEL_LIMIT = 40;
export const TOOL_DESCRIPTION_LIMIT = 4000;
export const TOOL_PARAMETERS_LIMIT = 16000;

export type ToolDefinition = {
  label: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type ToolDefinitionResult =
  { ok: true; definition: ToolDefinition } | { ok: false; error: string };
export type ToolLabelResult =
  { ok: true; label: string } | { ok: false; error: string };
export type ToolDescriptionResult =
  { ok: true; description: string } | { ok: false; error: string };
export type ToolParametersResult =
  | { ok: true; parameters: Record<string, unknown> }
  | { ok: false; error: string };

const schemaTypes = new Set([
  "object",
  "array",
  "string",
  "number",
  "integer",
  "boolean",
  "null",
]);

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function schemaError(
  value: unknown,
  path: string,
  depth: number,
): string | undefined {
  if (typeof value === "boolean") return;
  if (!isObject(value)) return `${path} 必须是 JSON Schema 对象或布尔值`;
  if (depth > 12) return `参数定义 ${path} 嵌套过深`;
  for (const key of ["$ref", "$dynamicRef", "$defs", "definitions", "$id"]) {
    if (Object.hasOwn(value, key)) return `参数定义暂不支持 ${key}`;
  }
  const { type, properties, required, additionalProperties, items, pattern } =
    value;
  if (type !== undefined) {
    const list = Array.isArray(type) ? type : [type];
    if (
      !list.length ||
      list.some((item) => typeof item !== "string" || !schemaTypes.has(item))
    )
      return `${path}.type 应为有效的 JSON Schema 类型`;
    if (new Set(list).size !== list.length) return `${path}.type 存在重复类型`;
  }
  if (properties !== undefined) {
    if (!isObject(properties)) return `${path}.properties 必须是对象`;
    for (const [key, child] of Object.entries(properties)) {
      const problem = schemaError(
        child,
        `${path}.properties.${key}`,
        depth + 1,
      );
      if (problem) return problem;
    }
  }
  if (value.patternProperties !== undefined) {
    if (!isObject(value.patternProperties))
      return `${path}.patternProperties 必须是对象`;
    for (const [key, child] of Object.entries(value.patternProperties)) {
      try {
        new RegExp(key, "u");
      } catch {
        return `${path}.patternProperties 中的「${key}」不是有效的正则表达式`;
      }
      const problem = schemaError(
        child,
        `${path}.patternProperties.${key}`,
        depth + 1,
      );
      if (problem) return problem;
    }
  }
  if (required !== undefined) {
    if (
      !Array.isArray(required) ||
      required.some((item) => typeof item !== "string")
    )
      return `${path}.required 必须是字段名数组`;
    if (new Set(required).size !== required.length)
      return `${path}.required 存在重复字段`;
    if (properties !== undefined && isObject(properties)) {
      const missing = required.find((key) => !Object.hasOwn(properties, key));
      if (missing)
        return `${path}.required 中的「${missing}」未在 properties 中定义`;
    }
  }
  if (
    additionalProperties !== undefined &&
    typeof additionalProperties !== "boolean"
  ) {
    const problem = schemaError(
      additionalProperties,
      `${path}.additionalProperties`,
      depth + 1,
    );
    if (problem) return problem;
  }
  if (value.dependencies !== undefined) {
    if (!isObject(value.dependencies)) return `${path}.dependencies 必须是对象`;
    for (const [key, dependency] of Object.entries(value.dependencies)) {
      if (Array.isArray(dependency)) {
        if (dependency.some((item) => typeof item !== "string"))
          return `${path}.dependencies.${key} 必须是字段名数组或 JSON Schema`;
        continue;
      }
      const problem = schemaError(
        dependency,
        `${path}.dependencies.${key}`,
        depth + 1,
      );
      if (problem) return problem;
    }
  }
  if (value.dependentRequired !== undefined) {
    if (!isObject(value.dependentRequired))
      return `${path}.dependentRequired 必须是对象`;
    for (const [key, dependency] of Object.entries(value.dependentRequired)) {
      if (
        !Array.isArray(dependency) ||
        dependency.some((item) => typeof item !== "string")
      )
        return `${path}.dependentRequired.${key} 必须是字段名数组`;
    }
  }
  if (value.dependentSchemas !== undefined) {
    if (!isObject(value.dependentSchemas))
      return `${path}.dependentSchemas 必须是对象`;
    for (const [key, child] of Object.entries(value.dependentSchemas)) {
      const problem = schemaError(
        child,
        `${path}.dependentSchemas.${key}`,
        depth + 1,
      );
      if (problem) return problem;
    }
  }
  if (items !== undefined) {
    const list = Array.isArray(items) ? items : [items];
    if (!list.length) return `${path}.items 不能为空`;
    for (const [index, child] of list.entries()) {
      const problem = schemaError(
        child,
        `${path}.items${Array.isArray(items) ? `[${index}]` : ""}`,
        depth + 1,
      );
      if (problem) return problem;
    }
  }
  if (value.prefixItems !== undefined) {
    if (!Array.isArray(value.prefixItems))
      return `${path}.prefixItems 必须是数组`;
    for (const [index, child] of value.prefixItems.entries()) {
      const problem = schemaError(
        child,
        `${path}.prefixItems[${index}]`,
        depth + 1,
      );
      if (problem) return problem;
    }
  }
  for (const key of [
    "if",
    "then",
    "else",
    "contains",
    "propertyNames",
    "unevaluatedProperties",
    "unevaluatedItems",
  ]) {
    if (value[key] === undefined) continue;
    const problem = schemaError(value[key], `${path}.${key}`, depth + 1);
    if (problem) return problem;
  }
  if (
    value.enum !== undefined &&
    (!Array.isArray(value.enum) || !value.enum.length)
  )
    return `${path}.enum 必须是非空数组`;
  if (pattern !== undefined) {
    if (typeof pattern !== "string") return `${path}.pattern 必须是字符串`;
    try {
      new RegExp(pattern, "u");
    } catch {
      return `${path}.pattern 不是有效的正则表达式`;
    }
  }
  for (const key of [
    "minLength",
    "maxLength",
    "minItems",
    "maxItems",
    "minProperties",
    "maxProperties",
    "minimum",
    "maximum",
    "multipleOf",
    "minContains",
    "maxContains",
  ]) {
    const limit = value[key];
    if (
      limit !== undefined &&
      (typeof limit !== "number" || !Number.isFinite(limit))
    )
      return `${path}.${key} 必须是数字`;
  }
  for (const key of ["exclusiveMinimum", "exclusiveMaximum"]) {
    const limit = value[key];
    if (
      limit !== undefined &&
      typeof limit !== "number" &&
      typeof limit !== "boolean"
    )
      return `${path}.${key} 必须是数字或布尔值`;
  }
  for (const key of ["allOf", "anyOf", "oneOf"]) {
    const list = value[key];
    if (list === undefined) continue;
    if (!Array.isArray(list) || !list.length)
      return `${path}.${key} 必须是非空数组`;
    for (const [index, child] of list.entries()) {
      const problem = schemaError(child, `${path}.${key}[${index}]`, depth + 1);
      if (problem) return problem;
    }
  }
  if (value.not !== undefined) {
    const problem = schemaError(value.not, `${path}.not`, depth + 1);
    if (problem) return problem;
  }
  for (const key of ["description", "title", "format"]) {
    if (value[key] !== undefined && typeof value[key] !== "string")
      return `${path}.${key} 必须是字符串`;
  }
  for (const key of ["contentEncoding", "contentMediaType"]) {
    if (value[key] !== undefined && typeof value[key] !== "string")
      return `${path}.${key} 必须是字符串`;
  }
  for (const key of ["readOnly", "writeOnly", "deprecated"]) {
    if (value[key] !== undefined && typeof value[key] !== "boolean")
      return `${path}.${key} 必须是布尔值`;
  }
  if (value.examples !== undefined && !Array.isArray(value.examples))
    return `${path}.examples 必须是数组`;
  return;
}

export function validateToolLabel(value: unknown): ToolLabelResult {
  if (typeof value !== "string" || !value.trim())
    return { ok: false, error: "请填写工具显示名称" };
  const label = value.trim();
  if (label.length > TOOL_LABEL_LIMIT)
    return {
      ok: false,
      error: `工具显示名称最多 ${TOOL_LABEL_LIMIT} 个字符`,
    };
  return { ok: true, label };
}

export function validateToolDescription(value: unknown): ToolDescriptionResult {
  if (typeof value !== "string" || !value.trim())
    return { ok: false, error: "请填写函数说明" };
  const description = value.trim();
  if (description.length > TOOL_DESCRIPTION_LIMIT)
    return {
      ok: false,
      error: `函数说明最多 ${TOOL_DESCRIPTION_LIMIT} 个字符`,
    };
  return { ok: true, description };
}

export function validateToolParameters(value: unknown): ToolParametersResult {
  if (!isObject(value))
    return { ok: false, error: "parameters 必须是 JSON 对象" };
  if (value.type !== "object")
    return { ok: false, error: "parameters.type 必须是 object" };
  if (JSON.stringify(value).length > TOOL_PARAMETERS_LIMIT)
    return {
      ok: false,
      error: `参数定义最多 ${TOOL_PARAMETERS_LIMIT} 个字符`,
    };
  const problem = schemaError(value, "parameters", 0);
  if (problem) return { ok: false, error: problem };
  return { ok: true, parameters: value };
}

export function validateToolDefinition(value: {
  label?: unknown;
  description?: unknown;
  parameters?: unknown;
}): ToolDefinitionResult {
  const label = validateToolLabel(value.label);
  if (!label.ok) return label;
  const description = validateToolDescription(value.description);
  if (!description.ok) return description;
  const parameters = validateToolParameters(value.parameters);
  if (!parameters.ok) return parameters;
  return {
    ok: true,
    definition: {
      label: label.label,
      description: description.description,
      parameters: parameters.parameters,
    },
  };
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value))
    return "[" + value.map((item) => canonicalJson(item)).join(",") + "]";
  if (isObject(value))
    return (
      "{" +
      Object.keys(value)
        .filter((key) => value[key] !== undefined)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key]))
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
}
