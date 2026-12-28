// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import {
  addDays,
  beijingDate,
  inclusiveDays,
  taskDeadline,
} from "../../shared/planDates.mts";
import { timeLabel } from "../src/dateLabels.ts";

test("the board date and reminder clock roll over together at Beijing midnight", () => {
  const before = "2026-12-31T15:59:59Z";
  const midnight = "2026-12-31T16:00:00Z";
  assert.equal(beijingDate(new Date(before)), "2026-12-31");
  assert.equal(timeLabel(before), "23:59");
  assert.equal(beijingDate(new Date(midnight)), "2027-01-01");
  assert.equal(timeLabel(midnight), "00:00");
});

test("plan durations count both endpoints across leap days and year boundaries", () => {
  const date = "2028-02-28";
  const deadline = taskDeadline({ bucket: "three", date });
  assert.equal(deadline, "2028-03-01");
  assert.equal(inclusiveDays(date, deadline), 3);
  assert.equal(addDays(deadline, -1), "2028-02-29");
  assert.equal(
    taskDeadline({ bucket: "week", date: "2026-12-29" }),
    "2027-01-04",
  );
  assert.equal(
    taskDeadline({ bucket: "month", date: "2026-12-31" }),
    "2027-01-29",
  );
});

test("only multi-day plans can override the default deadline", () => {
  const date = "2026-12-10";
  const deadline = "2026-12-20";
  assert.equal(taskDeadline({ bucket: "today", date, deadline }), date);
  assert.equal(inclusiveDays(date, date), 1);
  assert.equal(taskDeadline({ bucket: "week", date, deadline }), deadline);
});
