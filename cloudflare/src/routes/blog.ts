import { Hono } from "hono";
import { type ApiEnv, positiveId } from "../http";
import {
  listBlogFolders,
  writeBlogFolder,
  deleteBlogFolder,
  moveBlogPost,
  listBlogPosts,
  listBlogRevisions,
  loadBlogRevision,
  loadBlogPost,
  writeBlogPost,
  deleteBlogPost,
} from "../blog";
import { integer } from "../domain";
import { listTags } from "../tags";

export const blogRoutes = new Hono<ApiEnv>();

blogRoutes.get("/", async (c) => {
  return c.json(await listBlogPosts(c.var.db, c.req.query("q") ?? ""));
});

blogRoutes.post("/", async (c) => {
  const { db, stamp } = c.var;
  return c.json(await writeBlogPost(db, c.req.raw, stamp), 201);
});

blogRoutes.get("/folders", async (c) =>
  c.json(await listBlogFolders(c.var.db)),
);

blogRoutes.get("/tags", async (c) => c.json(await listTags(c.var.db, "blog")));

blogRoutes.post("/folders", async (c) =>
  c.json(await writeBlogFolder(c.var.db, c.req.raw), 201),
);

blogRoutes.patch("/folders/:id{[0-9]+}", async (c) => {
  const id = integer(Number(c.req.param("id")));
  return c.json(await writeBlogFolder(c.var.db, c.req.raw, id));
});

blogRoutes.delete("/folders/:id{[0-9]+}", async (c) => {
  const id = integer(Number(c.req.param("id")));
  await deleteBlogFolder(c.var.db, id);
  return c.body(null, 204);
});

blogRoutes.get("/:id{[0-9]+}/revisions", async (c) =>
  c.json(await listBlogRevisions(c.var.db, integer(Number(c.req.param("id"))))),
);

blogRoutes.get("/:id{[0-9]+}/revisions/:revision{[0-9]+}", async (c) =>
  c.json(
    await loadBlogRevision(
      c.var.db,
      integer(Number(c.req.param("id"))),
      integer(Number(c.req.param("revision"))),
    ),
  ),
);

blogRoutes.get("/:id{[0-9]+}", async (c) => {
  const id = positiveId(c.req.param("id"), "文章");
  return c.json(await loadBlogPost(c.var.db, id));
});

blogRoutes.patch("/:id{[0-9]+}", async (c) => {
  const id = positiveId(c.req.param("id"), "文章");
  await moveBlogPost(c.var.db, c.req.raw, id);
  return c.body(null, 204);
});

blogRoutes.put("/:id{[0-9]+}", async (c) => {
  const { db, stamp } = c.var;
  const id = positiveId(c.req.param("id"), "文章");
  return c.json(await writeBlogPost(db, c.req.raw, stamp, id));
});

blogRoutes.delete("/:id{[0-9]+}", async (c) => {
  const id = positiveId(c.req.param("id"), "文章");
  await deleteBlogPost(c.var.db, c.req.raw, id);
  return c.body(null, 204);
});
