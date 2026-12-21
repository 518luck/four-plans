import type {
  ResourceProvider,
  UseResource,
} from "@deepseek-ai/dsh-client-resources/client";
import {
  RemoteError,
  type RemoteResult,
} from "@deepseek-ai/dsh-typert-protocol";
import { request } from "../api";

declare module "@deepseek-ai/dsh-client-ui-slots/client" {
  interface ResourceProtocolMap {
    "chat-artifact": ArrayBuffer;
  }
}

export type FileResources = {
  useResource: UseResource;
  saveArtifact: (address: string, data: ArrayBuffer) => Promise<void>;
};

const root = "/api/chat/artifacts/";
const original =
  /^\/api\/chat\/sessions\/[a-f0-9]{24}\/originals\/[a-f0-9]{16}$/;
const prefix = "dsh-resource://chat-artifact/";

export function artifactAddress(url: string) {
  if (original.test(url)) return prefix + "original" + url;
  if (!url.startsWith(root)) throw new Error("文件地址无效");
  return prefix + url.slice(root.length);
}

// Only resolve canonical, single-file delivery links. Never fetch a caller-supplied URL.
function artifactUrl(address: string) {
  if (!address.startsWith(prefix)) return;
  if (address.startsWith(prefix + "original/")) {
    const url = address.slice(prefix.length + "original".length);
    return original.test(url) ? url : undefined;
  }
  const [id, encoded, versions, revision, extra] = address
    .slice(prefix.length)
    .split("/");
  if (
    versions !== undefined &&
    (versions !== "versions" || !/^[1-9][0-9]{0,14}$/.test(revision ?? ""))
  )
    return;
  if (!/^[a-f0-9]+$/i.test(id) || !encoded || extra !== undefined) return;
  try {
    const name = decodeURIComponent(encoded);
    if (
      /^[\p{L}\p{N}_.-]+\.(docx|xlsx|pptx|pdf)$/iu.test(name) &&
      encodeURIComponent(name) === encoded
    )
      return (
        root + id + "/" + encoded + (revision ? "/versions/" + revision : "")
      );
  } catch {
    return;
  }
}

type Frame = RemoteResult<ArrayBuffer>;

export function createArtifactResources() {
  // The registry owns subscriptions and pins. Only its currently open streams
  // need a destination for successful saves made in this host.
  const streams = new Map<string, (value: ArrayBuffer) => void>();
  const provider: ResourceProvider<"chat-artifact"> = {
    protocol: "chat-artifact",
    open(address, { signal }) {
      return new ReadableStream<Frame>({
        start(stream) {
          const url = artifactUrl(address);
          if (!url) {
            stream.enqueue({
              ok: false,
              error: new RemoteError("gateway/bad-request", "文件地址无效", {}),
            });
            stream.close();
            return;
          }
          // Reopening during a save can start a GET that still sees the old bytes.
          let saved = false;
          streams.set(url, (value) => {
            saved = true;
            stream.enqueue({ ok: true, value });
          });
          signal.addEventListener(
            "abort",
            () => {
              streams.delete(url);
              stream.close();
            },
            { once: true },
          );
          request(url, { signal }, (response) => response.arrayBuffer()).then(
            (value) => {
              if (!signal.aborted && !saved)
                stream.enqueue({ ok: true, value });
            },
            (cause) => {
              if (signal.aborted || saved) return;
              stream.enqueue({
                ok: false,
                error: new RemoteError(
                  "gateway/internal",
                  cause instanceof Error ? cause.message : "读取文件失败",
                  {},
                  { cause },
                ),
              });
            },
          );
        },
      });
    },
  };
  async function saveArtifact(address: string, data: ArrayBuffer) {
    const url = artifactUrl(address);
    if (!url || original.test(url) || url.includes("/versions/"))
      throw new Error("文件地址无效");
    await request(url, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: data,
    });
    streams.get(url)?.(data);
  }
  return { provider, saveArtifact };
}
