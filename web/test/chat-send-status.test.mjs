import assert from "node:assert/strict";
import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { act } from "react";
import { test, vi } from "vitest";
import AiChatPage from "../src/AiChatPage.tsx";
import * as runs from "../src/chatRuns.ts";

vi.mock("../src/chatPlugins/ChatPlugins.tsx", () => ({
  ChatPlugins: () => null,
}));

vi.mock("../src/chatFileImport.ts", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    importChatFile: async (file) => {
      if (file.type === "image/png")
        return {
          name: file.name,
          text: "",
          images: [{ mimeType: "image/png", data: "AA==" }],
        };
      return actual.importChatFile(file);
    },
  };
});

function unreadList() {
  const session = {
    id: "d".repeat(24),
    space: "chat",
    title: "未读会话",
    pinned: false,
    updatedAt: "2026-10-13T01:00:00.000Z",
  };
  const pending = Promise.withResolvers();
  const unread = (id, session) => ({
    id: id.repeat(32),
    state: "complete",
    unread: true,
    startedAt: Date.now(),
    session,
  });
  const job = unread("b", session);
  const other = unread("c", {
    ...session,
    id: "e".repeat(24),
    title: "另一条会话",
  });
  const resolveRuns = () => pending.resolve(Response.json([job, other]));
  const changes = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
    if (url.startsWith("/api/chat/sessions?")) {
      const query = new URL(url, "https://example.test").searchParams.get("q");
      return Response.json({
        sessions: query ? [] : [session],
        nextCursor: null,
      });
    }
    if (url === "/api/chat/runs") return pending.promise;
    if (
      options.method === "PATCH" &&
      url === "/api/chat/sessions/" + session.id
    ) {
      const patch = JSON.parse(options.body);
      changes.push(patch);
      return Response.json({ ...session, ...patch });
    }
    return Response.json([]);
  });
  render(
    createElement(AiChatPage, {
      username: "unread",
      config: { available: [], settings: session, roles: [] },
      onMascotChange: () => {},
    }),
  );
  return { session, job, resolveRuns, changes };
}

test.each(["置顶前", "置顶后"])(
  "未读列表在%s返回，保留置顶和其他未读会话",
  async (arrival) => {
    const { resolveRuns, changes } = unreadList();
    if (arrival === "置顶前") {
      resolveRuns();
      await screen.findByText("另一条会话");
    }
    fireEvent.click(await screen.findByLabelText("置顶：未读会话"));
    await screen.findByLabelText("取消置顶：未读会话");
    if (arrival === "置顶后") {
      resolveRuns();
      await screen.findByText("另一条会话");
    }
    assert.equal(screen.getAllByLabelText("未读回复").length, 2);
    fireEvent.click(screen.getByLabelText("取消置顶：未读会话"));
    await screen.findByLabelText("置顶：未读会话");
    assert.deepEqual(changes, [{ pinned: true }, { pinned: false }]);
    assert.equal(screen.getAllByLabelText("未读回复").length, 2);
  },
);

async function openWithDelayedDetail(t) {
  t.onTestFinished(() => runs.lastChat("unread", null));
  const { session } = unreadList();
  const detail = Promise.withResolvers();
  vi.spyOn(runs, "restoreChatRun").mockReturnValue(detail.promise);
  fireEvent.click(await screen.findByText(session.title));
  return () =>
    act(async () => {
      detail.resolve({ loaded: { session, messages: [] }, follow: false });
    });
}

test("打开会话时，迟到的详情不会撤销置顶", async (t) => {
  const finish = await openWithDelayedDetail(t);
  fireEvent.click(screen.getByLabelText("置顶：未读会话"));
  await screen.findByLabelText("取消置顶：未读会话");
  await finish();
  assert.equal(screen.getAllByText("未读会话").length, 2);
  assert.ok(screen.queryByLabelText("取消置顶：未读会话"));
});

test("打开会话时删除，迟到的详情不会重新选中或显示这条会话", async (t) => {
  const finish = await openWithDelayedDetail(t);
  fireEvent.click(screen.getByLabelText("更多：未读会话"));
  fireEvent.click(await screen.findByRole("menuitem", { name: "删除" }));
  fireEvent.click(await screen.findByRole("button", { name: "删除" }));
  await screen.findByText("暂无历史对话");
  await finish();
  assert.equal(screen.queryAllByText("未读会话").length, 0);
  assert.equal(runs.lastChat("unread"), null);
});

test("打开会话的已读回执先到，随后返回的列表仍显示其他未读会话", async (t) => {
  t.onTestFinished(() => runs.lastChat("unread", null));
  const { session, job, resolveRuns } = unreadList();
  const latest = { ...session, title: "已更新的标题" };
  vi.spyOn(runs, "restoreChatRun").mockResolvedValue({
    job,
    loaded: { session: latest, messages: [] },
    follow: false,
  });
  const seen = vi.spyOn(runs, "markSeen").mockResolvedValue(undefined);
  fireEvent.click(await screen.findByText(session.title));
  await waitFor(() => assert.equal(seen.mock.calls.length, 1));
  resolveRuns();
  await screen.findByText("另一条会话");
  assert.equal(screen.getAllByLabelText("未读回复").length, 1);
  assert.equal(seen.mock.calls.length, 1);
  assert.equal(screen.getAllByText(latest.title).length, 2);
  fireEvent.click(screen.getByRole("button", { name: "搜索会话" }));
  fireEvent.change(screen.getByPlaceholderText("搜索会话"), {
    target: { value: "其他标题" },
  });
  await screen.findByText("没有找到匹配的对话");
  assert.ok(screen.getByText(latest.title));
});

test("图片受理后立即与已发送缩略图一致，不再显示发送中", async (t) => {
  const provider = {
    id: "test",
    name: "Test",
    protocol: "openai",
    models: [{ id: "deepseek-flash" }],
  };
  const session = {
    id: "a".repeat(24),
    space: "chat",
    title: "发送状态",
    providerId: provider.id,
    model: "deepseek-flash",
  };
  const requestId = "c".repeat(32);
  const job = {
    id: requestId,
    state: "running",
    startedAt: Date.now(),
    content: "看看这张图",
    session,
  };
  runs.lastChat("test", session.id);
  t.onTestFinished(() => runs.lastChat("test", null));
  vi.spyOn(runs, "restoreChatRun").mockResolvedValue({
    job: null,
    loaded: { session, messages: [] },
    follow: false,
  });
  const admission = Promise.withResolvers();
  const start = vi.spyOn(runs, "startRun").mockReturnValue(admission.promise);
  const follow = vi.spyOn(runs, "followRun").mockImplementation(
    (_, __, signal) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      }),
  );
  vi.spyOn(runs, "newRequestId").mockReturnValue(requestId);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) => {
    if (url.startsWith("/api/chat/sessions?"))
      return Response.json({ sessions: [session] });
    if (!options?.body) return Response.json([]);
    assert.fail(`unexpected request ${url}`);
  });

  render(
    createElement(AiChatPage, {
      username: "test",
      config: { available: [provider], settings: session, roles: [] },
      onMascotChange: () => {},
    }),
  );
  const input = await screen.findByPlaceholderText("询问 AI，@ 选角色");
  const picker = screen.getByLabelText("选择图片或文件");
  fireEvent.change(picker, {
    target: { files: [new File(["x"], "image.png", { type: "image/png" })] },
  });
  await waitFor(() =>
    assert.ok(document.querySelector(".chat-controls .chat-image-tile")),
  );
  fireEvent.change(input, { target: { value: "看看这张图" } });
  fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
  await waitFor(() => assert.equal(start.mock.calls.length, 1));
  const thread = () => document.querySelector(".ai-chat-thread");
  await waitFor(() => assert.ok(thread().querySelector(".chat-image-tile")));
  assert.equal(
    thread().querySelector(".chat-image-status").textContent,
    "发送中…",
  );
  assert.equal(
    thread().querySelector('[data-slot="attachment-trigger"]').disabled,
    true,
  );

  await act(async () => {
    admission.resolve(job);
  });
  await waitFor(() =>
    assert.equal(thread().querySelector(".chat-image-status"), null),
  );
  assert.ok(thread().querySelector(".chat-image-tile"));
  assert.equal(
    thread().querySelector('[data-slot="attachment-trigger"]').disabled,
    false,
  );
  assert.equal(follow.mock.calls.length, 1);
});
