// Apply the same field policy to both the UI trajectory and durable tool records.
export function displayJsonValue(value: unknown) {
  return JSON.stringify(value, (key, field) =>
    /^(?:api[_-]?key|authorization|cookie|set-cookie|password|(?:access|refresh|auth)[_-]?token|(?:client[_-]?)?secret|headers|token)$/i.test(
      key,
    )
      ? "[已隐藏]"
      : field,
  );
}

export function displayToolText(text: string) {
  if (/^\s*[\[{]/.test(text)) {
    try {
      const safe = displayJsonValue(JSON.parse(text));
      if (safe.includes("[已隐藏]")) return safe;
    } catch {
      // The tool also returns Markdown and incomplete JSON.
    }
  }
  return text;
}
