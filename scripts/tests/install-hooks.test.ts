import { expect, test } from "bun:test";
import { exclusive } from "../../src/tests/lock.test.ts";
import { gitSpawn, installHooks, main, type Spawn } from "../install-hooks.ts";

test("a git checkout gets core.hooksPath set to githooks", async () => {
  const argv: string[][] = [];
  const spawn: Spawn = async (args) => {
    argv.push([...args]);
    if (args[1] === "rev-parse") return [0, ".git\n", ""];
    return [7, "", ""];
  };
  expect(await installHooks(spawn)).toBe(7);
  expect(argv).toEqual([
    ["git", "rev-parse", "--git-dir"],
    ["git", "config", "core.hooksPath", "githooks"],
  ]);
});

test("outside a git checkout the hook path is left alone", async () => {
  let calls = 0;
  const spawn: Spawn = async () => {
    calls += 1;
    return [3, "", "not a git repository\n"];
  };
  expect(await installHooks(spawn)).toBe(0);
  expect(calls).toBe(1);
});

test("main points core.hooksPath at githooks", async () => {
  await exclusive(async () => {
    expect(await main()).toBe(0);
  });
});

test("gitSpawn returns the process status", async () => {
  const [code, stdout] = await gitSpawn(["git", "--version"]);
  expect(code).toBe(0);
  expect(stdout.startsWith("git version")).toBe(true);
  const [failed, , stderr] = await gitSpawn(["git", "not-a-real-subcommand"]);
  expect(failed).not.toBe(0);
  expect(stderr).not.toBe("");
});
