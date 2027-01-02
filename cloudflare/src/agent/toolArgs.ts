import type { OutputUnit } from "@cfworker/json-schema";

// Tool schemas use constraints outside dsh-tools' enforced JSON Schema subset
// (for example minLength, pattern, minItems and uniqueItems). Keep validating
// with @cfworker/json-schema, but report violations with the field path and
// reason in the same shape as dsh-tools so ToolArgsError can carry them.
const containers = new Set([
  "$ref",
  "$recursiveRef",
  "$dynamicRef",
  "properties",
  "items",
  "prefixItems",
  "additionalItems",
  "patternProperties",
  "propertyNames",
  "dependentSchemas",
  "allOf",
  "then",
  "else",
]);

function decodeToken(part: string) {
  return decodeURIComponent(part).replace(/~1/g, "/").replace(/~0/g, "~");
}

function pointerTokens(location: string) {
  if (location === "#") return [];
  if (!location.startsWith("#/")) return [];
  return location.slice(2).split("/").map(decodeToken);
}

function dataPath(location: string) {
  let path = "";
  for (const token of pointerTokens(location))
    path += /^\d+$/.test(token) ? `[${token}]` : path ? `.${token}` : token;
  return path;
}

function displayPath(location: string) {
  return dataPath(location) || "arguments";
}

function joinPath(parent: string, key: string) {
  return parent ? `${parent}.${key}` : key;
}

function schemaAt(schema: unknown, location: string): unknown {
  let value: unknown = schema;
  for (const token of pointerTokens(location)) {
    if (Array.isArray(value)) value = value[Number(token)];
    else if (value && typeof value === "object" && Object.hasOwn(value, token))
      value = (value as Record<string, unknown>)[token];
    else return undefined;
  }
  return value;
}

function article(type: string) {
  if (type === "integer" || type === "object" || type === "array")
    return `an ${type}`;
  if (type === "null") return "null";
  return `a ${type}`;
}

function expectedTypes(unit: OutputUnit, schema: unknown) {
  const declared = schemaAt(schema, unit.keywordLocation);
  if (typeof declared === "string") return [declared];
  if (Array.isArray(declared)) {
    const names = declared.filter(
      (item): item is string => typeof item === "string",
    );
    if (names.length) return names;
  }
  return /Expected "(.*)"\.$/s.exec(unit.error)?.[1].split('", "') ?? [];
}

function matchedProperty(unit: OutputUnit, pattern: RegExp) {
  return pattern.exec(unit.error)?.[1];
}

function coveredByAdditionalProperties(
  unit: OutputUnit,
  units: readonly OutputUnit[],
) {
  if (unit.keyword !== "false") return false;
  const target = dataPath(unit.instanceLocation);
  return units.some((other) => {
    if (other.keyword !== "additionalProperties") return false;
    const key = matchedProperty(
      other,
      /^Property "(.*)" does not match additional properties schema\.$/s,
    );
    if (key === undefined) return false;
    return joinPath(dataPath(other.instanceLocation), key) === target;
  });
}

function violation(
  unit: OutputUnit,
  schema: unknown,
  units: readonly OutputUnit[],
): string | undefined {
  const path = displayPath(unit.instanceLocation);
  const constraint = schemaAt(schema, unit.keywordLocation);
  switch (unit.keyword) {
    case "false":
      if (coveredByAdditionalProperties(unit, units)) return undefined;
      return `"${path}" is not allowed by the schema`;
    case "required": {
      const key = matchedProperty(
        unit,
        /^Instance does not have required property "(.*)"\.$/s,
      );
      if (key === undefined) return `"${path}" is missing a required property`;
      return `missing required property "${joinPath(dataPath(unit.instanceLocation), key)}"`;
    }
    case "type": {
      const names = expectedTypes(unit, schema);
      return names.length
        ? `"${path}" must be ${names.map(article).join(" or ")}`
        : `"${path}" does not match the required type`;
    }
    case "enum": {
      const allowed = Array.isArray(constraint)
        ? JSON.stringify(constraint)
        : matchedProperty(unit, /^Instance does not match any of (.*)\.$/s);
      return allowed
        ? `"${path}" must be one of ${allowed}`
        : `"${path}" is not an allowed value`;
    }
    case "const": {
      const allowed =
        constraint !== undefined
          ? JSON.stringify(constraint)
          : matchedProperty(unit, /^Instance does not match (.*)\.$/s);
      return allowed
        ? `"${path}" must be ${allowed}`
        : `"${path}" is not an allowed value`;
    }
    case "pattern":
      return typeof constraint === "string"
        ? `"${path}" must match pattern ${JSON.stringify(constraint)}`
        : `"${path}" must match the required pattern`;
    case "format":
      return typeof constraint === "string"
        ? `"${path}" must match format ${JSON.stringify(constraint)}`
        : `"${path}" does not match the required format`;
    case "minimum":
      return typeof constraint === "number"
        ? `"${path}" must be at least ${constraint}`
        : `"${path}" is below the minimum`;
    case "maximum":
      return typeof constraint === "number"
        ? `"${path}" must be at most ${constraint}`
        : `"${path}" is above the maximum`;
    case "exclusiveMinimum":
      return typeof constraint === "number"
        ? `"${path}" must be greater than ${constraint}`
        : `"${path}" must be greater than the minimum`;
    case "exclusiveMaximum":
      return typeof constraint === "number"
        ? `"${path}" must be less than ${constraint}`
        : `"${path}" must be less than the maximum`;
    case "multipleOf":
      return typeof constraint === "number"
        ? `"${path}" must be a multiple of ${constraint}`
        : `"${path}" must be a multiple of the required value`;
    case "minLength":
      return typeof constraint === "number"
        ? `"${path}" must have at least ${constraint} character${constraint === 1 ? "" : "s"}`
        : `"${path}" is too short`;
    case "maxLength":
      return typeof constraint === "number"
        ? `"${path}" must have at most ${constraint} character${constraint === 1 ? "" : "s"}`
        : `"${path}" is too long`;
    case "minItems":
      return typeof constraint === "number"
        ? `"${path}" must have at least ${constraint} item${constraint === 1 ? "" : "s"}`
        : `"${path}" has too few items`;
    case "maxItems":
      return typeof constraint === "number"
        ? `"${path}" must have at most ${constraint} item${constraint === 1 ? "" : "s"}`
        : `"${path}" has too many items`;
    case "uniqueItems": {
      const duplicate = /Duplicate items at indexes (\d+) and (\d+)/.exec(
        unit.error,
      );
      return `"${path}" items must be unique${
        duplicate
          ? ` (duplicate at indexes ${duplicate[1]} and ${duplicate[2]})`
          : ""
      }`;
    }
    case "minProperties":
      return typeof constraint === "number"
        ? `"${path}" must have at least ${constraint} propert${constraint === 1 ? "y" : "ies"}`
        : `"${path}" has too few properties`;
    case "maxProperties":
      return typeof constraint === "number"
        ? `"${path}" must have at most ${constraint} propert${constraint === 1 ? "y" : "ies"}`
        : `"${path}" has too many properties`;
    case "additionalProperties": {
      const key = matchedProperty(
        unit,
        /^Property "(.*)" does not match additional properties schema\.$/s,
      );
      const child =
        key === undefined
          ? path
          : joinPath(dataPath(unit.instanceLocation), key);
      return constraint === false
        ? `"${child}" is not a declared property (additionalProperties: false)`
        : `"${child}" does not match the additional properties schema`;
    }
    case "oneOf": {
      const matched = /\((\d+) match(?:es)?\)/.exec(unit.error)?.[1];
      return `"${path}" must match exactly one oneOf branch${
        matched === undefined ? "" : ` (matched ${matched})`
      }`;
    }
    case "anyOf":
      return `"${path}" must match at least one allowed schema`;
    case "not":
      return `"${path}" must not match the disallowed schema`;
    case "contains":
      return `"${path}" must contain a matching item`;
    case "minContains":
      return typeof constraint === "number"
        ? `"${path}" must contain at least ${constraint} matching item${constraint === 1 ? "" : "s"}`
        : `"${path}" does not contain enough matching items`;
    case "maxContains":
      return typeof constraint === "number"
        ? `"${path}" must contain at most ${constraint} matching item${constraint === 1 ? "" : "s"}`
        : `"${path}" contains too many matching items`;
    case "dependentRequired":
    case "dependencies": {
      const pair = /^Instance has "(.*)" but does not have "(.*)"\.$/s.exec(
        unit.error,
      );
      if (pair)
        return `"${path}" requires property "${pair[2]}" when "${pair[1]}" is present`;
      return `"${path}" has a missing dependent property`;
    }
    default:
      return `"${path}" does not satisfy ${unit.keyword}`;
  }
}

/**
 * Turn @cfworker/json-schema errors into dsh-tools-style violations. Every
 * violation names the field path and the failed constraint; argument values are
 * never included.
 */
export function formatToolArgumentViolations(
  schema: unknown,
  errors: readonly OutputUnit[],
) {
  const messages: string[] = [];
  const seen = new Set<string>();
  for (const unit of errors) {
    if (containers.has(unit.keyword)) continue;
    const message = violation(unit, schema, errors);
    if (!message || seen.has(message)) continue;
    seen.add(message);
    messages.push(message);
  }
  return messages;
}
