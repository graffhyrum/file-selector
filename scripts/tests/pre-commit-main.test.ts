import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { exclusive } from "../../src/tests/lock.test.ts";
import { main } from "../pre-commit.ts";

test("main returns zero when the index has no staged paths", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "file-selector-commit-"));
  try {
    await runGit(["init", "-q", "-b", "main"], dir);
    await exclusive(async () => {
      const cwd = process.cwd();
      process.chdir(dir);
      try {
        expect(await main()).toBe(0);
        const text = await Bun.file(
          path.join(dir, ".vet-metrics.jsonl"),
        ).text();
        const record = JSON.parse(text) as {
          hook: string;
          exitCode: number;
          fileCount: number;
          failedStep: string | null;
        };
        expect(record.hook).toBe("pre-commit");
        expect(record.exitCode).toBe(0);
        expect(record.fileCount).toBe(0);
        expect(record.failedStep).toBeNull();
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
