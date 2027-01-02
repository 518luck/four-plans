#!/usr/bin/env node
/**
 * Ensures the long-lived Open Artifacts MCP token used internally by the portal.
 *
 * The portal and the Host are both operated by the same owner on one machine.
 * Instead of asking every portal user to approve an OAuth client in a browser,
 * the Host issues one agent token for the portal's MCP client. The token file
 * stays beside the Host data (0600) and the Worker receives it as
 * OPEN_ARTIFACTS_MCP_TOKEN. A local helper can run it explicitly:
 *
 *     node scripts/open-artifacts-mcp-token.mjs [--user <email>] [--print]
 *
 * `--print` writes the access token to stdout for setting a deployment secret;
 * otherwise the token file path is printed.
 */
import { existsSync, readFileSync } from "node:fs";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lock = JSON.parse(
  readFileSync(path.join(root, "open-artifacts-host.lock.json"), "utf8"),
);
const source = path.join(root, ".cache/open-artifacts-host", lock.commit);
const tokenName = "four-plans-mcp-token.json";
const scopes = ["artifacts.read", "artifacts.write"];
const tenYears = 10 * 365 * 24 * 60 * 60 * 1000;

export function mcpTokenPath(dataDir) {
  return path.join(dataDir, tokenName);
}

/**
 * Returns `{ token, tokenId, file }`, reusing the stored token when it is still
 * valid. Returns null when the pinned Host source has not been built.
 */
export async function ensureOpenArtifactsMcpToken({
  env = process.env,
  log = () => {},
} = {}) {
  if (!existsSync(path.join(source, "packages/host/src/node/main.ts")))
    return null;
  const { withSigningKeys } = await import(
    pathToFileURL(path.join(source, "packages/host/src/node/main.ts")).href
  );
  const { parseNodeEnv } = await import(
    pathToFileURL(path.join(source, "packages/host/src/node/env.ts")).href
  );
  const { parseConfig } = await import(
    pathToFileURL(path.join(source, "packages/host/src/core/config.ts")).href
  );
  const { openCatalog } = await import(
    pathToFileURL(path.join(source, "packages/host/src/node/host.ts")).href
  );

  const node = parseNodeEnv(env);
  const filled = await withSigningKeys(env, node.dataDir);
  const config = parseConfig(filled);
  const resource = config.appOrigin.replace(/\/+$/, "") + "/mcp";
  const file = mcpTokenPath(node.dataDir);
  let stored = null;
  try {
    stored = JSON.parse(await readFile(file, "utf8"));
  } catch {
    stored = null;
  }
  const { catalog, driver } = await openCatalog(
    node.dataDir,
    config,
    node.database,
  );
  try {
    if (stored?.tokenId && stored?.accessToken) {
      const existing = await catalog.getAgentToken(stored.tokenId);
      const expires = existing?.expiresAt ? Date.parse(existing.expiresAt) : 0;
      const grant = existing
        ? await driver.get(
            "SELECT resource FROM oauth_grants WHERE token_id = ? AND user_id = ?",
            [existing.id, existing.userId],
          )
        : null;
      if (
        existing &&
        !existing.revokedAt &&
        existing.harness === "mcp" &&
        grant?.resource === resource &&
        expires > Date.now() + 24 * 60 * 60 * 1000 &&
        scopes.every((scope) => existing.scopes.includes(scope))
      )
        return { token: stored.accessToken, tokenId: existing.id, file };
    }

    const ownerEmail = env.OA_OWNERS?.split(",")[0]?.trim();
    let user = ownerEmail ? await catalog.findUserByEmail(ownerEmail) : null;
    if (!user) {
      const users = await catalog.listUsers();
      if (users.length === 1) user = users[0];
      else if (ownerEmail) user = await catalog.provisionUser(ownerEmail);
      else if (!users.length)
        user = await catalog.provisionUser("you@example.com");
      else
        throw new Error(
          "Host 里有多个用户，请用 --user 指定内部 MCP 令牌归属的账号。",
        );
    }

    if (stored?.tokenId) {
      const previous = await catalog.getAgentToken(stored.tokenId);
      if (previous) {
        if (!previous.revokedAt) await catalog.revokeAgentToken(previous.id);
        await driver.run("DELETE FROM oauth_grants WHERE token_id = ?", [
          previous.id,
        ]);
      }
    }
    const issued = await catalog.issueAgentToken({
      userId: user.id,
      label: "Four Plans MCP",
      // The Host's /mcp accepts only tokens recorded as MCP grants for its resource.
      harness: "mcp",
      scopes,
      accessTtlMs: tenYears,
    });
    await driver.run(
      "INSERT INTO oauth_grants (token_id, client_id, user_id, resource, created_at) VALUES (?, ?, ?, ?, ?)",
      [
        issued.token.id,
        "four-plans-internal",
        user.id,
        resource,
        new Date().toISOString(),
      ],
    );
    await mkdir(node.dataDir, { recursive: true, mode: 0o700 });
    await writeFile(
      file,
      JSON.stringify(
        {
          tokenId: issued.token.id,
          accessToken: issued.accessToken,
          userId: user.id,
        },
        null,
        2,
      ) + "\n",
      { mode: 0o600 },
    );
    await chmod(file, 0o600);
    log(
      `Issued internal Open Artifacts MCP token ${issued.token.id} for ${
        user.email ?? user.id
      }`,
    );
    return { token: issued.accessToken, tokenId: issued.token.id, file };
  } finally {
    await driver.close();
  }
}

function arg(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const user = arg("--user");
  const env = { ...process.env, ...(user ? { OA_OWNERS: user } : {}) };
  const result = await ensureOpenArtifactsMcpToken({
    env,
    log: (line) => console.error(line),
  });
  if (!result) {
    console.error(
      "尚未准备 Host 源码，请先运行 node scripts/open-artifacts-host.mjs setup",
    );
    process.exit(1);
  }
  if (process.argv.includes("--print")) console.log(result.token);
  else console.log(result.file);
}
