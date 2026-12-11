import { expect, test } from "bun:test";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { exclusive } from "../../src/tests/lock.test.ts";
import {
  exitCodeOf,
  gitText,
  insideWorkTree,
  main,
  setupHooks,
} from "../setup-hooks.ts";

test("exit codes and git text are normalized", () => {
  expect(exitCodeOf(null)).toBe(1);
  expect(exitCodeOf(0)).toBe(0);
  expect(exitCodeOf(4)).toBe(4);
  expect(gitText("true\n")).toBe("true");
  expect(gitText("true\r\n")).toBe("true");
  expect(gitText("true")).toBe("true");
  expect(gitText(Buffer.from("false\n"))).toBe("false");
});

test("a git checkout gets core.hooksPath set to .githooks", async () => {
  await withRepo(async (dir) => {
    expect(insideWorkTree(dir)).toBe(true);
    expect(setupHooks(dir)).toBe(0);
    expect(await hooksPath(dir)).toBe(".githooks");
  });
});

test("outside a git checkout the hook path is left alone", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "file-selector-hooks-"));
  try {
    expect(insideWorkTree(dir)).toBe(false);
    expect(insideWorkTree(path.join(dir, "missing"))).toBe(false);
    expect(setupHooks(dir)).toBe(0);
    expect(setupHooks(path.join(dir, "missing"))).toBe(0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("main points core.hooksPath at .githooks", async () => {
  await withRepo(async (dir) => {
    await exclusive(async () => {
      const cwd = process.cwd();
      process.chdir(dir);
      try {
        expect(main()).toBe(0);
      } finally {
        process.chdir(cwd);
      }
    });
    expect(await hooksPath(dir)).toBe(".githooks");
  });
});

test("a read-only git config returns the git failure", async () => {
  await withRepo(async (dir) => {
    const gitDir = path.join(dir, ".git");
    await chmod(gitDir, 0o555);
    try {
      expect(setupHooks(dir)).not.toBe(0);
    } finally {
      await chmod(gitDir, 0o755);
    }
  });
});

test("hook entrypoints invoke the bun scripts", async () => {
  const preCommit = await Bun.file(".githooks/pre-commit").text();
  const prePush = await Bun.file(".githooks/pre-push").text();
  const preMerge = await Bun.file(".githooks/pre-merge-commit").text();
  expect(preCommit).toContain('["bun", "scripts/pre-commit.ts"]');
  expect(prePush).toContain('["bun", "scripts/pre-push.ts", "pre-push"]');
  expect(preMerge).toContain(
    '["bun", "scripts/pre-push.ts", "pre-merge-commit"]',
  );
});

async function withRepo(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), "file-selector-hooks-"));
  try {
    await runGit(["init", "-q", "-b", "main"], dir);
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function hooksPath(dir: string): Promise<string> {
  const proc = Bun.spawn(["git", "config", "--get", "core.hooksPath"], {
    cwd: dir,
    stdout: "pipe",
    stderr: "pipe",
  });
  const stdout = await new Response(proc.stdout).text();
  expect(await proc.exited).toBe(0);
  return stdout.trim();
}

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
