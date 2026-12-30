import type {
  ChatHostArtifact,
  ChatHostArtifactType,
} from "../../../shared/chatHostArtifacts";
import { request } from "../api";

const collection = (sessionId: string) =>
  "/api/chat/sessions/" + encodeURIComponent(sessionId) + "/host-artifacts";

export const item = (sessionId: string, artifactId: string) =>
  collection(sessionId) + "/" + encodeURIComponent(artifactId);

export function listHostArtifacts(sessionId: string, signal?: AbortSignal) {
  return request<{ artifacts: ChatHostArtifact[] }>(collection(sessionId), {
    signal,
  });
}

export function createHostArtifact(
  sessionId: string,
  type: ChatHostArtifactType,
  title?: string,
) {
  return request<{ artifact: ChatHostArtifact }>(collection(sessionId), {
    method: "POST",
    body: JSON.stringify(title ? { type, title } : { type }),
  });
}

export function updateHostArtifactTitle(
  sessionId: string,
  artifactId: string,
  title: string,
) {
  return request<{ artifact: ChatHostArtifact }>(item(sessionId, artifactId), {
    method: "PATCH",
    body: JSON.stringify({ title }),
  });
}
