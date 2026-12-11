import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { exclusive } from "../../src/tests/lock.test.ts";
import { envFor, main } from "../pre-commit.ts";

test("AGENT is set only for bun test", () => {
  expect(envFor(["bun", "test"])?.AGENT).toBe("1");
  expect(envFor(["bun", "fmt"])).toBeUndefined();
  expect(envFor(["rule-validator", "test"])).toBeUndefined();
});

test("main returns zero when the index has no staged paths", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "file-selector-commit-"));
  try {
    await runGit(["init", "-q", "-b", "main"], dir);
    await exclusive(async () => {
      const cwd = process.cwd();
      process.chdir(dir);
      try {
        expect(await main()).toBe(0);
      } finally {
        process.chdir(cwd);
      }
    });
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
  const code = await proc.exited;
  if (code !== 0) throw new Error(await new Response(proc.stderr).text());
}
