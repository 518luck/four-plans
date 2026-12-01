import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture } from "./fixture.mjs";

const profilePath = "/api/account/profile";
const empty = { displayName: "", bio: "", avatar: "" };
const username = "测试账号";
const password = "test-password-42";
const jpegPrefix = "data:image/jpeg;base64,";
// A 2 × 2 white JPEG.
const jpeg = Buffer.from(
  "/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYzLjEuMTAyAP/bAEMACAQEBAQEBQUFBQUFBgYGBgYGBgYGBgYGBgYGBgcHBwgICAcHBwYGBwcICAgICQkJCAgICAkJCgoKDAwLCw4ODhERFP/EAEsAAQEAAAAAAAAAAAAAAAAAAAAHAQEAAAAAAAAAAAAAAAAAAAAAEAEAAAAAAAAAAAAAAAAAAAAAEQEAAAAAAAAAAAAAAAAAAAAA/8AAEQgAAgACAwEiAAIRAAMRAP/aAAwDAQACEQMRAD8Av4AP/9k=",
  "base64",
);

function paddedJpeg(bytes) {
  const comment = Buffer.alloc(bytes - jpeg.length);
  comment.writeUInt16BE(0xfffe, 0);
  comment.writeUInt16BE(comment.length - 2, 2);
  return (
    jpegPrefix +
    Buffer.concat([jpeg.subarray(0, 2), comment, jpeg.subarray(2)]).toString(
      "base64",
    )
  );
}

test("profile is private, persists independently of login name, and can be cleared", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.send("PUT", profilePath, empty)).status, 401);
  const setup = await f.send("POST", "/api/setup", {
    username,
    password,
    accessKey: "fixture-init-key",
  });
  assert.equal(setup.status, 201);
  assert.deepEqual(await setup.json(), { username, ...empty });

  const session = async () =>
    (await (await f.send("GET", "/api/session")).json()).user;
  assert.deepEqual(await session(), { username, ...empty });

  const profile = {
    displayName: "🌱".repeat(32),
    bio: "💭".repeat(160),
    avatar: paddedJpeg(64 * 1024),
  };
  const saved = await f.send("PUT", profilePath, {
    ...profile,
    displayName: ` ${profile.displayName} `,
    bio: ` ${profile.bio} `,
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { username, ...profile });
  assert.deepEqual(await session(), { username, ...profile });

  for (const [patch, status] of [
    [{ displayName: "🌱".repeat(33) }, 400],
    [{ bio: "💭".repeat(161) }, 400],
    [{ avatar: paddedJpeg(64 * 1024 + 1) }, 413],
    [{ avatar: "data:image/png;base64," + jpeg.toString("base64") }, 400],
    [{ avatar: jpegPrefix + "%%%%" }, 400],
    [
      { avatar: jpegPrefix + Buffer.from("plain text").toString("base64") },
      400,
    ],
    [{ avatar: jpegPrefix + jpeg.subarray(0, -2).toString("base64") }, 400],
    [{ avatar: "https://example.test/avatar.jpg" }, 400],
    [{ avatar: null }, 400],
    [{ username: "其他账号" }, 400],
  ]) {
    assert.equal(
      (await f.send("PUT", profilePath, { ...empty, ...patch })).status,
      status,
    );
  }
  assert.equal(
    (await f.send("PUT", profilePath, { displayName: "资料不完整" })).status,
    400,
  );
  assert.deepEqual(await session(), { username, ...profile });

  assert.equal((await f.send("POST", "/api/logout")).status, 204);
  assert.equal(await session(), null);
  const displayNameLogin = await f.send("POST", "/api/login", {
    username: profile.displayName,
    password,
  });
  assert.equal(displayNameLogin.status, 401);
  assert.equal((await displayNameLogin.json()).error, "登录账号或密码不正确");
  const login = await f.send("POST", "/api/login", { username, password });
  assert.equal(login.status, 200);
  assert.deepEqual(await login.json(), { username, ...profile });

  const cleared = await f.send("PUT", profilePath, empty);
  assert.equal(cleared.status, 200);
  assert.deepEqual(await cleared.json(), { username, ...empty });
  assert.deepEqual(await session(), { username, ...empty });
});
