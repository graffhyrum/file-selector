import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { selectionFiles } from "../name-status.ts";
import { selectPaths, stripTerminatingNewline } from "../select.ts";

test("selectPaths reads the repository it is given", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "file-selector-"));
  try {
    await runGit(["init", "-q", "-b", "main"], dir);
    await runGit(["config", "user.email", "file-selector@example.com"], dir);
    await runGit(["config", "user.name", "file-selector"], dir);
    await Bun.write(path.join(dir, "a.ts"), "export const a = 1;\n");
    await runGit(["add", "a.ts"], dir);
    const selection = await selectPaths(dir, { kind: "staged" });
    expect(selectionFiles(selection)).toEqual(["a.ts"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

async function runGit(args: readonly string[], cwd: string): Promise<void> {
  const proc = Bun.spawn(["git", ...args], {
    cwd,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const stderr = await new Response(proc.stderr).text();
  const code = await proc.exited;
  if (code !== 0) throw new Error(stderr);
}

test("a terminating newline is removed and a trailing space stays", () => {
  expect(stripTerminatingNewline("repo \r\n")).toBe("repo ");
  expect(stripTerminatingNewline("repo \n")).toBe("repo ");
  expect(stripTerminatingNewline("repo")).toBe("repo");
});
