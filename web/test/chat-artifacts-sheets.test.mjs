// @vitest-environment node
/**
 * 原生 Sheets 的最小类型接入与真实上游验收。
 *
 * 需要固定版本 Open Artifacts 源码的验收用
 * describe.skipIf 跳过，准备方式：
 *   node scripts/open-artifacts-host.mjs setup
 * 或用 OPEN_ARTIFACTS_SOURCE 指向已安装依赖的上游源码目录。
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { describe, expect, test } from "vitest";
import pin from "../../open-artifacts-host.lock.json";

const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL("../../", import.meta.url));

function upstreamSource() {
  const candidates = [
    process.env.OPEN_ARTIFACTS_SOURCE,
    join(root, ".cache", "open-artifacts-host", pin.commit),
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const source = resolve(root, candidate);
    if (
      existsSync(join(source, "packages/host/src/node/host.ts")) &&
      existsSync(join(source, "artifact-types/sheets/artifact-type.json")) &&
      existsSync(join(source, "node_modules"))
    )
      return source;
  }
  return null;
}

const upstream = upstreamSource();
if (!upstream)
  console.info(
    "未找到已安装依赖的 Open Artifacts 上游源码，跳过原生 Sheets 真实 Host 验收；运行 node scripts/open-artifacts-host.mjs setup 或设置 OPEN_ARTIFACTS_SOURCE 后重跑。",
  );

describe.skipIf(!upstream)("固定版本的原生 Sheets 契约", () => {
  test("类型清单、存储、导出与检测标记和本地参数一致", async () => {
    const manifest = JSON.parse(
      await readFile(
        join(upstream, "artifact-types/sheets/artifact-type.json"),
        "utf8",
      ),
    );
    expect(manifest.slug).toBe("sheets");
    expect(manifest.openArtifacts.style).toBe("sheet");
    expect(manifest.openArtifacts.store).toBe("workbook");
    expect(manifest.openArtifacts.exports).toEqual(["xlsx", "csv"]);
    expect(manifest.titleFrom).toBe("sheet/sheet.json#/title");
    expect(manifest.detect).toContain("sheet/sheet.json");
  });

  test("新建、求和、改值重算、关闭重开、过期 base 拒绝与 XLSX 导出", async () => {
    const runner = fileURLToPath(
      new URL("./chat-artifacts-sheets.host.mjs", import.meta.url),
    );
    const { stdout } = await execFileAsync(
      process.execPath,
      [runner, upstream],
      { cwd: root, timeout: 170_000, maxBuffer: 4 * 1024 * 1024 },
    );
    const summary = JSON.parse(stdout);
    expect(summary.artifactId).toMatch(/^art_[a-z0-9]{10,40}$/);
    expect(summary.title).toBe("验收表格");
    expect(summary.sheetNames).toEqual(["Sheet1"]);
    expect(summary.revision).toBe(3);
    expect(summary.sum).toEqual({ formula: "=SUM(A1:B1)", value: 5 });
    expect(summary.recalculated).toEqual({
      formula: "=SUM(A1:B1)",
      value: 13,
    });
    expect(summary.rowsAfterReopen).toEqual([
      10,
      3,
      { formula: "=SUM(A1:B1)", value: 13 },
    ]);
    expect(summary.staleBaseRefusal.code).toBe("refused");
    expect(summary.staleBaseRefusal.refusal).toBe("baseIsNotTheRevision");
    expect(summary.export.file).toBe("验收表格.xlsx");
    expect(summary.export.bytes).toBeGreaterThan(0);
    expect(summary.export.entries).toEqual(
      expect.arrayContaining(["xl/workbook.xml", "xl/worksheets/sheet1.xml"]),
    );
    expect(summary.export.formulaCell).toBe(
      '<c r="C1"><f>SUM(A1:B1)</f><v>13</v></c>',
    );
  }, 180_000);
});
