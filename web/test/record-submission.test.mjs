import assert from "node:assert/strict";
import { createElement, createRef } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { test, vi } from "vitest";
import HealthEditor from "../src/HealthEditor.tsx";
import HealthPage from "../src/HealthPage.tsx";
import SavingsEditor from "../src/SavingsEditor.tsx";
import SavingsPage from "../src/SavingsPage.tsx";
import SavingsQuickEntry from "../src/SavingsQuickEntry.tsx";
import { beijingDate } from "../../shared/planDates.mts";

vi.mock("@number-flow/react", () => ({ default: ({ value }) => value }));

const date = "2026-10-13";
const success = () => new Response(null, { status: 204 });
const failure = (status) =>
  Response.json({ error: "请核对后重试", code: "conflict" }, { status });

for (const [name, Component, target, label, value] of [
  ["快速记账", SavingsQuickEntry, undefined, "金额（元）", "15"],
  [
    "工资入账",
    SavingsEditor,
    { type: "entries", date, salaryCents: 300000 },
    "金额（元）",
    "3000",
  ],
  ["饮水记录", HealthEditor, { kind: "water", date }, "饮水量（ml）", "250"],
]) {
  test(name + "失败重试沿用编号，成功后另记一笔使用新编号", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(failure(503))
      .mockImplementation(async () => success());
    const onSaved = vi.fn();
    const form = () =>
      render(
        createElement(Component, {
          target,
          today: date,
          date,
          amountRef: createRef(),
          onSaved,
          onClose: vi.fn(),
          onUnauthorized: vi.fn(),
          onConflict: vi.fn(),
        }),
      );
    const view = form();
    const input = await screen.findByLabelText(label);
    fireEvent.change(input, { target: { value } });
    fireEvent.submit(input.form);
    await screen.findByText("请核对后重试");
    assert.equal(input.value, value);
    fireEvent.submit(input.form);
    await waitFor(() => assert.equal(onSaved.mock.calls.length, 1));
    if (target) {
      view.unmount();
      form();
    }
    const next = await screen.findByLabelText(label);
    fireEvent.change(next, { target: { value } });
    fireEvent.submit(next.form);
    await waitFor(() => assert.equal(onSaved.mock.calls.length, 2));
    const [first, retry, another] = fetch.mock.calls.map(([, init]) =>
      JSON.parse(init.body),
    );
    assert.match(first.requestId, /^[a-f0-9]{32}$/);
    assert.deepEqual(retry, first);
    assert.match(another.requestId, /^[a-f0-9]{32}$/);
    assert.notEqual(another.requestId, first.requestId);
  });
}

for (const savings of [true, false]) {
  test(
    (savings ? "收支" : "健康") + "冲突后保留草稿，手动载入新版本再提交",
    async () => {
      const today = beijingDate();
      const initial = savings ? "15.00" : "250";
      const latest = savings ? "25.00" : "350";
      const version = savings ? "new" : 2;
      const page = (updated) => {
        const row = {
          id: 1,
          date: today,
          version: updated ? version : savings ? "old" : 1,
        };
        return savings
          ? {
              month: today.slice(0, 7),
              entries: [
                {
                  ...row,
                  kind: "variable",
                  category: "餐饮",
                  note: "午饭",
                  amountCents: updated ? 2500 : 1500,
                },
              ],
              pending: [],
              rules: [],
              monthlyExpenses: [],
            }
          : {
              end: today,
              records: [
                {
                  ...row,
                  time: "09:00",
                  kind: "water",
                  values: { amount: updated ? 350 : 250 },
                },
              ],
            };
      };
      const writes = [];
      vi.spyOn(globalThis, "fetch").mockImplementation(async (_, init) => {
        if (init.method !== "PUT")
          return Response.json(page(writes.length > 0));
        writes.push(JSON.parse(init.body));
        return writes.length === 1 ? failure(409) : success();
      });
      const onNotify = vi.fn();
      render(
        createElement(savings ? SavingsPage : HealthPage, {
          view: savings ? "savings" : "health-physical",
          onNotify,
          onUnauthorized: vi.fn(),
        }),
      );
      fireEvent.click(
        await screen.findByText(savings ? "午饭" : "饮水量 250 ml"),
      );
      const original = await screen.findByDisplayValue(initial);
      fireEvent.change(original, { target: { value: "500" } });
      await act(async () => {
        fireEvent.submit(original.form);
      });
      const reload = screen.getByRole("button", {
        name: /载入最新记录/,
      });
      assert.equal(original.value, "500");
      assert.equal(writes.length, 1);
      fireEvent.click(reload);
      const fresh = await screen.findByDisplayValue(latest);
      fireEvent.change(fresh, { target: { value: "600" } });
      fireEvent.submit(fresh.form);
      await waitFor(() => assert.equal(onNotify.mock.calls.length, 1));
      assert.equal(writes[1].version, version);
      if (savings) assert.equal(writes[1].amountCents, 60000);
      else assert.equal(writes[1].values.amount, 600);
    },
  );
}
