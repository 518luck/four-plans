import {
  MAX_AVATAR_BYTES,
  type AccountProfile,
  type AccountUser,
} from "../../shared/contracts";
import { input } from "./auth";
import { bad, HttpError, text } from "./domain";

type DB = Pick<D1Database, "prepare">;
const JPEG_PREFIX = "data:image/jpeg;base64,";

export async function loadAccountUser(
  db: DB,
  username: string,
): Promise<AccountUser> {
  const value = await db
    .prepare("SELECT value FROM settings WHERE key='account_profile'")
    .first<string>("value");
  const profile: AccountProfile = value
    ? JSON.parse(value)
    : { displayName: "", bio: "", avatar: "" };
  return { ...profile, username };
}

function validateAvatar(avatar: string): void {
  if (avatar === "") return;
  if (!avatar.startsWith(JPEG_PREFIX)) bad("头像需为 JPEG 格式");
  const encoded = avatar.slice(JPEG_PREFIX.length);
  let image: string;
  try {
    image = atob(encoded);
  } catch {
    throw new HttpError(400, "头像数据格式不正确");
  }
  if (image.length > MAX_AVATAR_BYTES)
    throw new HttpError(413, "头像大小不能超过 64 KiB");
  if (
    btoa(image) !== encoded ||
    !image.startsWith("\xff\xd8\xff") ||
    !image.includes("\xff\xda") ||
    !image.endsWith("\xff\xd9")
  )
    bad("头像数据格式不正确");
}

export async function saveAccountProfile(
  db: DB,
  username: string,
  request: Request,
  stamp: string,
): Promise<AccountUser> {
  // Allow base64 expansion and JSON encoding of the profile text.
  const maxBodyBytes = 4 * Math.ceil(MAX_AVATAR_BYTES / 3) + 4096;
  const body = await input(
    request,
    ["displayName", "bio", "avatar"],
    maxBodyBytes,
  );
  const displayName = text(body.displayName).trim();
  const bio = text(body.bio).trim();
  const avatar = text(body.avatar);
  if ([...displayName].length > 32) bad("昵称最多 32 个字");
  if ([...bio].length > 160) bad("简介最多 160 个字");
  validateAvatar(avatar);
  const profile: AccountProfile = { displayName, bio, avatar };
  await db
    .prepare(
      "INSERT INTO settings(key,value,updated_at) VALUES('account_profile',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
    )
    .bind(JSON.stringify(profile), stamp)
    .run();
  return { ...profile, username };
}
