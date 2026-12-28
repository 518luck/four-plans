import assert from "node:assert/strict";
import { createChatHost } from "../src/chatPlugins/host.tsx";
import { installSessionClient } from "../src/chatPlugins/sessionClient.ts";
import { followRun } from "../src/chatRuns.ts";
import { watchRuns } from "../src/chatPlugins/observe.ts";

// Miniflare supplies the connected socket asynchronously. Adapt only the
// browser's synchronous constructor and "open" event, not the mux frames.
export async function startClient(f) {
  let host;
  const sockets = [];
  try {
    host = createChatHost();
    host.observing.set(true);
    await installSessionClient(host.ctx, {
      streamBaseUrl: "https://local.test/api/chat/dsh/",
      fetch: (path, init) =>
        f.send("POST", "/api/chat/dsh/" + path, JSON.parse(init.body)),
      createWebSocket(url) {
        const client = Object.assign(new EventTarget(), {
          readyState: 0,
          send(text) {
            this.socket.send(text);
          },
          close() {
            this.socket?.close(1000, "closed");
            this.readyState = 3;
          },
        });
        sockets.push(client);
        void f
          .send("GET", new URL(url).pathname, undefined, {
            Upgrade: "websocket",
          })
          .then((response) => {
            assert.equal(response.status, 101);
            const socket = (client.socket = response.webSocket);
            socket.accept();
            for (const name of ["close", "error", "message"])
              socket.addEventListener(name, (event) => {
                if (name === "close") client.readyState = 3;
                client.dispatchEvent(
                  Object.assign(new Event(name), { data: event.data }),
                );
              });
            if (client.readyState === 3) return client.close();
            client.readyState = 1;
            client.dispatchEvent(new Event("open"));
          });
        return client;
      },
    });
    return { host, sockets, followRun, watchRuns };
  } catch (error) {
    await host?.dispose();
    throw error;
  }
}
