export function isOpenAiReasoningModel(model: string): boolean {
  return /^(?:openai\/)?o\d+(?:-|$)/.test(model);
}

export function sameLlmOrigin(first: string, second: string): boolean {
  try {
    const url = new URL(first);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.origin === new URL(second).origin
    );
  } catch {
    return false;
  }
}
