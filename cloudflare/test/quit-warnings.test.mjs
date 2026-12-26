import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";

test("图库并发请求失败时各来源只记录一次，保留不同原因和错误原文", async (t) => {
  const errors = [];
  const warnings = [];
  const f = await fixture(t, {
    outboundService(request) {
      const params = new URL(request.url).searchParams;
      const status = params.has("titles") ? 503 : 200;
      return new Response("Service offline: token=private-body", { status });
    },
    handleStructuredLogs({ level, message }) {
      if (level === "error") errors.push(message);
      if (level === "warn") warnings.push(message);
    },
  });
  await f.setup();
  const response = await f.send("GET", "/api/quit/warnings");
  assert.equal(response.status, 502);
  assert.equal((await response.json()).code, "upstream_unavailable");
  assert.equal(errors.length, 1);
  assert.match(errors[0], /upstreamStatus\W+503/);
  assert.equal(warnings.length, 3);
  for (const [i, warning] of warnings.entries()) {
    assert.match(warning, new RegExp("sourceIndex\\W+" + (i + 1)));
    assert.match(warning, /reason\W+invalid_json/);
    assert.match(warning, /causeType\W+SyntaxError/);
  }
  for (const error of [...errors, ...warnings])
    assert.match(error, /Service offline/);
  assert.doesNotMatch(
    [...errors, ...warnings].join(" "),
    /private-body|wikimedia\.org/,
  );
});

test("quit warnings API fetches Wikimedia pool, caches, deduplicates, and proxies safely", async (t) => {
  const upstreamCalls = [];

  const f = await fixture(t, {
    outboundService: async (request) => {
      upstreamCalls.push(request.url);
      const u = new URL(request.url);
      if (u.hostname === "commons.wikimedia.org") {
        const titleParam =
          u.searchParams.get("gcmtitle") || u.searchParams.get("titles") || "";
        const pages = titleParam.includes("black_lung")
          ? {
              2: {
                pageid: 2,
                title: "File:Anthracosis (4860889071).jpg",
                imageinfo: [
                  {
                    thumburl:
                      "https://thumb.wikimedia.org/wikipedia/commons/2/anthracosis.jpg",
                    mime: "image/jpeg",
                    width: 800,
                    height: 600,
                    extmetadata: {
                      Artist: { value: "Yale Rosen" },
                      LicenseShortName: { value: "CC BY-SA 2.0" },
                    },
                  },
                ],
              },
            }
          : titleParam.includes("emphysema")
            ? {
                3: {
                  pageid: 3,
                  title: "File:Bullous emphysema.jpg",
                  imageinfo: [
                    {
                      thumburl:
                        "https://upload.wikimedia.org/wikipedia/commons/3/emphysema.jpg",
                      mime: "image/jpeg",
                      width: 800,
                      height: 600,
                    },
                  ],
                },
                4: {
                  pageid: 4,
                  title: "File:Emphysema cavity.jpg",
                  imageinfo: [
                    {
                      thumburl:
                        "https://upload.wikimedia.org/wikipedia/commons/4/cavity.jpg",
                      mime: "image/jpeg",
                      width: 800,
                      height: 600,
                    },
                  ],
                },
              }
            : titleParam.includes("squamous")
              ? {
                  5: {
                    pageid: 5,
                    title: "File:Lung cancer.jpg",
                    imageinfo: [
                      {
                        thumburl:
                          "https://upload.wikimedia.org/wikipedia/commons/5/cancer.jpg",
                        mime: "image/jpeg",
                        width: 600,
                        height: 700,
                        extmetadata: {
                          Artist: { value: "Emmanuelm" },
                          LicenseShortName: { value: "CC BY 3.0" },
                        },
                      },
                    ],
                  },
                }
              : {
                  1: {
                    pageid: 1,
                    title: "File:Healthy lung-smokers lung.jpg",
                    imageinfo: [
                      {
                        thumburl:
                          "https://upload.wikimedia.org/wikipedia/commons/1/healthy.jpg",
                        descriptionurl:
                          "https://commons.wikimedia.org/wiki/File:Healthy_lung-smokers_lung.jpg",
                        mime: "image/jpeg",
                        width: 500,
                        height: 400,
                        extmetadata: {
                          ImageDescription: {
                            value: "<p>Healthy vs smoker lung</p>",
                          },
                          Artist: { value: "NIH" },
                          LicenseShortName: { value: "Public domain" },
                        },
                      },
                    ],
                  },
                };
        return Response.json({ query: { pages } });
      }

      if (
        u.hostname === "upload.wikimedia.org" ||
        u.hostname === "thumb.wikimedia.org"
      ) {
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
          status: 200,
          headers: { "Content-Type": "image/jpeg" },
        });
      }

      return new Response("unexpected host", { status: 404 });
    },
  });

  // Unauthenticated requests must be rejected.
  assert.equal((await f.send("GET", "/api/quit/warnings")).status, 401);
  assert.equal(
    (
      await f.send(
        "GET",
        "/api/quit/warning-image?url=https%3A%2F%2Fupload.wikimedia.org%2Fa.jpg",
      )
    ).status,
    401,
  );

  await f.setup();

  // First call fetches 4 Wikimedia sources and balances across categories.
  let r = await f.send("GET", "/api/quit/warnings?limit=4");
  assert.equal(r.status, 200, await r.clone().text());
  const first = await r.json();
  assert.equal(first.totalPoolSize, 5);
  assert.equal(first.items.length, 4);
  assert.equal(upstreamCalls.length, 4);
  assert.equal(new Set(first.items.map((x) => x.category)).size, 4);
  assert.ok(first.items[0].imageUrl.startsWith("/api/quit/warning-image?url="));

  // Second call uses in-memory cache (no new API fetch) and excludes prior IDs.
  const exclude = first.items.map((x) => x.id).join(",");
  r = await f.send(
    "GET",
    `/api/quit/warnings?limit=1&exclude=${encodeURIComponent(exclude)}`,
  );
  assert.equal(r.status, 200);
  const second = await r.json();
  assert.equal(upstreamCalls.length, 4);
  assert.equal(second.items.length, 1);
  assert.ok(!first.items.some((x) => x.id === second.items[0].id));

  // Image proxy succeeds for allowlisted Wikimedia URLs and sets cache header.
  const imgResp = await f.send("GET", first.items[0].imageUrl);
  assert.equal(imgResp.status, 200);
  assert.equal(imgResp.headers.get("Content-Type"), "image/jpeg");
  assert.match(imgResp.headers.get("Cache-Control") || "", /private, max-age=86400/);

  // Non-allowlisted hosts and non-HTTPS schemes are blocked.
  const evilResp = await f.send(
    "GET",
    "/api/quit/warning-image?url=https%3A%2F%2Fevil.example.com%2Fa.jpg",
  );
  assert.equal(evilResp.status, 403);
  const httpResp = await f.send(
    "GET",
    "/api/quit/warning-image?url=http%3A%2F%2Fupload.wikimedia.org%2Fa.jpg",
  );
  assert.equal(httpResp.status, 403);

  // Recovery mode uses independent pool.
  r = await f.send("GET", "/api/quit/warnings?mode=recovery&limit=4");
  assert.equal(r.status, 200);
  const recovery = await r.json();
  assert.equal(recovery.mode, "recovery");
  assert.ok(recovery.items.length >= 1);
});
