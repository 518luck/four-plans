import { Hono } from "hono";
import { type ApiEnv, positiveId } from "../http";
import { beijingDate } from "../../../shared/planDates.mjs";
import {
  loadSavings,
  deleteEntries,
  postPending,
  saveSalary,
  saveEntry,
  saveAsset,
  saveLoan,
  saveRule,
  deleteSavingsItem,
  applySavingsChange,
} from "../savings";

export const savingsRoutes = new Hono<ApiEnv>();

savingsRoutes.get("/", async (c) => {
  const { db, now } = c.var;
  const today = beijingDate(now);
  const month = c.req.query("month") ?? today.slice(0, 7);
  return c.json(await loadSavings(db, month, today));
});

async function save(change: Promise<D1PreparedStatement>) {
  await applySavingsChange(await change);
  return new Response(null, { status: 204 });
}

savingsRoutes.delete("/entries", (c) =>
  save(deleteEntries(c.var.db, c.req.raw)),
);
savingsRoutes.post("/pending", (c) =>
  save(postPending(c.var.db, c.req.raw, beijingDate(c.var.now))),
);
savingsRoutes.on(["POST", "PUT"], "/salary", (c) =>
  save(saveSalary(c.var.db, c.req.raw)),
);
savingsRoutes.delete("/salary", (c) =>
  save(deleteSavingsItem(c.var.db, c.req.raw, "salary", 1)),
);

for (const [kind, write] of [
  ["entries", saveEntry],
  ["assets", saveAsset],
  ["loans", saveLoan],
  ["rules", saveRule],
] as const) {
  const item = `/${kind}/:id{[1-9][0-9]*}` as const;
  savingsRoutes.post(`/${kind}`, (c) =>
    save(write(c.var.db, c.req.raw, undefined, beijingDate(c.var.now))),
  );
  savingsRoutes.put(item, (c) =>
    save(
      write(
        c.var.db,
        c.req.raw,
        positiveId(c.req.param("id"), "记录"),
        beijingDate(c.var.now),
      ),
    ),
  );
  savingsRoutes.delete(item, (c) =>
    save(
      deleteSavingsItem(
        c.var.db,
        c.req.raw,
        kind,
        positiveId(c.req.param("id"), "记录"),
      ),
    ),
  );
}
