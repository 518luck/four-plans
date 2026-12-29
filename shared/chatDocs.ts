export const CHAT_DOC_MAX_BYTES = 1024 * 1024;
export const CHAT_DOC_MAX_TITLE = 200;
export const CHAT_DOC_MAX_INSTRUCTION = 4000;
export const CHAT_DOC_MAX_TEXT = 100000;
export const CHAT_DOC_MAX_CONTEXT = 4000;

export type ChatDocSummary = {
  id: string;
  title: string;
  revision: number;
  updatedAt: string;
};

// Full Yjs state update, encoded as base64. Lists omit the document payload.
export type ChatDoc = ChatDocSummary & { data: string };
export type ChatDocVersion = ChatDocSummary;

export type ChatDocEdit = {
  instruction: string;
  text: string;
  selection: string;
  before: string;
  after: string;
};
