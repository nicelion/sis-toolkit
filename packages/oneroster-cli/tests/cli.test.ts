import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createOneRoster } from "@nicelion/oneroster";
import AdmZip from "adm-zip";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../src/cli.js";

describe("CLI", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("generates a bulk ZIP and validates both the ZIP and its extracted directory", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "oneroster-cli-"));
    const zipPath = path.join(dir, "out", "sample.zip");

    const config = path.join(dir, "config.json");
    await writeFile(config, JSON.stringify({
      systemName: "Example SIS",
      systemCode: "example-sis",
      defaults: { counts: { students: 5 } }
    }));

    await expect(
      runCli([
        "generate",
        "--config",
        config,
        "--out",
        zipPath,
        "--students-per-school",
        "1",
        "--teachers-per-school",
        "1",
        "--admins-per-school",
        "0",
        "--parents-per-student",
        "1",
        "--courses-per-school",
        "1",
        "--classes-per-school",
        "1",
        "--schools-per-district",
        "1"
      ])
    ).resolves.toBe(0);

    const result = createOneRoster({ version: "1.2" }).parse(zipPath);
    expect(result.valid, JSON.stringify(result.diagnostics)).toBe(true);
    if (!result.valid) return;
    expect(result.data.manifest).toMatchObject({
      "source.systemName": "Example SIS",
      "source.systemCode": "example-sis",
      "file.users": "bulk"
    });
    expect(result.data.files["users.csv"]?.rows).toHaveLength(3);
    await expect(runCli(["validate", zipPath])).resolves.toBe(0);
    const extracted = path.join(dir, "extracted");
    new AdmZip(zipPath).extractAllTo(extracted);
    await expect(runCli(["validate", extracted])).resolves.toBe(0);
  });

  it("reports the library diagnostic and fails for a corrupt ZIP", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "oneroster-cli-"));
    const zipPath = path.join(dir, "broken.zip");
    await writeFile(zipPath, "corrupt");
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(runCli(["validate", zipPath])).resolves.toBe(1);
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("error [invalid_zip]"));
  });

  it("generates selected partial delta files from CLI flags", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "oneroster-cli-partial-"));
    const zipPath = path.join(dir, "partial.zip");
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    const warning = expect.stringContaining(
      "warning [unresolved_reference] users.csv:record 2:primaryOrgSourcedId"
    );

    await expect(
      runCli([
        "generate",
        "--mode",
        "delta",
        "--files",
        "users,enrollments",
        "--out",
        zipPath,
        "--students-per-school",
        "2",
        "--teachers-per-school",
        "1",
        "--admins-per-school",
        "0",
        "--parents-per-student",
        "0",
        "--courses-per-school",
        "1",
        "--classes-per-school",
        "1",
        "--schools-per-district",
        "1"
      ])
    ).resolves.toBe(0);

    expect(stderr).toHaveBeenCalledWith(warning);
    stderr.mockClear();
    const entries = new AdmZip(zipPath).getEntries().map((entry) => entry.entryName).sort();
    expect(entries).toEqual(["enrollments.csv", "manifest.csv", "users.csv"]);
    await expect(runCli(["validate", zipPath])).resolves.toBe(0);
    expect(stderr).toHaveBeenCalledWith(warning);
  });
});

it("can disable family contacts from the command line", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "oneroster-cli-family-"));
  const zip = path.join(dir, "none.zip");
  expect(await runCli(["generate", "--family-mode", "none", "--out", zip])).toBe(0);
  const parsed = createOneRoster({ version: "1.2" }).parse(zip);
  if (!parsed.valid) throw Error(JSON.stringify(parsed.diagnostics));
  expect(parsed.data.files["roles.csv"]!.rows.some(row => row.role === "parent")).toBe(false);
});
