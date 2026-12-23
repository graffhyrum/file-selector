import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { exclusive } from "../../src/tests/lock.test.ts";
import {
  bunSpawn,
  isProjectSource,
  runVet,
  vetCommand,
  vetCount,
  vetLabel,
  type Spawn,
} from "../vet.ts";

const labels = [
  "fmt",
  "audit",
  "check",
  "lint",
  "test",
  "stepdown-rule",
  "rule-validator",
  "crap4ts",
  "deslop-please-ts",
  "mutate4ts",
];

test("vet runs the ten gates in order", () => {
  expect(vetCount()).toBe(labels.length);
  expect(labels.map((_, index) => vetLabel(index))).toEqual(labels);
  expect(vetCommand(0)).toEqual(["bun", "fmt", "--no-script", "--check"]);
  expect(vetCommand(1)).toEqual(["bun", "audit"]);
  expect(vetCommand(2)).toEqual(["bun", "check", "--no-script"]);
  expect(vetCommand(3)).toEqual(["bun", "lint", "--type-aware"]);
  expect(vetCommand(4)).toEqual(["bun", "test", "--coverage"]);
  expect(vetCommand(5)).toEqual([
    "stepdown-rule",
    "analyze",
    "src/**/*.ts",
    "scripts/**/*.ts",
  ]);
  expect(vetCommand(6)).toEqual(["rule-validator"]);
  expect(vetCommand(7)).toEqual([
    "crap4ts",
    "-c",
    "coverage/lcov.info",
    "-f",
    "lcov",
    "--exclude",
    "**/*.test.ts",
  ]);
  expect(vetCommand(8)).toEqual(["deslop-please-ts"]);
  const mutate = vetCommand(9);
  expect(mutate[0]).toBe("mutate4ts");
  expect(mutate).toContain("src/cli.ts");
  expect(mutate).toContain("scripts/vet.ts");
  expect(mutate).toContain("scripts/pre-commit.ts");
  expect(mutate).toContain("scripts/setup-hooks.ts");
  expect(mutate).toContain("scripts/pre-push.ts");
  expect(mutate).toContain("scripts/staged.ts");
  expect(mutate).toContain("scripts/lib/metrics.ts");
  expect(mutate).toContain("scripts/lib/subprocess.ts");
  expect(mutate.some((part) => part.endsWith(".test.ts"))).toBe(false);
  expect(mutate.some((part) => part.includes("node_modules"))).toBe(false);
  expect(() => vetLabel(labels.length)).toThrow("no step");
});

test("project source filter keeps sources and drops tests and docs", () => {
  expect(isProjectSource("src/cli.ts")).toBe(true);
  expect(isProjectSource("scripts/vet.ts")).toBe(true);
  expect(isProjectSource("src/cli.test.ts")).toBe(false);
  expect(isProjectSource("README.md")).toBe(false);
});

test("a zero exit continues and a later failure is the vet result", async () => {
  const seen: string[] = [];
  const spawn: Spawn = async (argv, env) => {
    seen.push(argv.join(" "));
    if (argv[1] === "test") {
      expect(env?.AGENT).toBe("1");
      expect(env?.VET_SENTINEL).toBe("kept");
      return 0;
    }
    expect(env).toBeUndefined();
    if (argv[0] === "crap4ts") return 4;
    return 0;
  };
  process.env.VET_SENTINEL = "kept";
  expect(await runVet(spawn)).toBe(4);
  expect(seen).toEqual([
    "bun fmt --no-script --check",
    "bun audit",
    "bun check --no-script",
    "bun lint --type-aware",
    "bun test --coverage",
    "stepdown-rule analyze src/**/*.ts scripts/**/*.ts",
    "rule-validator",
    "crap4ts -c coverage/lcov.info -f lcov --exclude **/*.test.ts",
  ]);
});

test("bunSpawn inherits the environment when none is passed", async () => {
  process.env.VET_SPAWN_SENTINEL = "kept";
  const code = await bunSpawn(
    [
      "bun",
      "-e",
      "process.exit(process.env.VET_SPAWN_SENTINEL === 'kept' ? 0 : 3)",
    ],
    undefined,
  );
  expect(code).toBe(0);
  const replaced = await bunSpawn(
    [
      "bun",
      "-e",
      "process.exit(process.env.VET_SPAWN_SENTINEL === 'replaced' ? 0 : 5)",
    ],
    { VET_SPAWN_SENTINEL: "replaced", PATH: process.env.PATH ?? "" },
  );
  expect(replaced).toBe(0);
});

test("every gate exiting zero is a passing vet", async () => {
  let calls = 0;
  const spawn: Spawn = async () => {
    calls += 1;
    return 0;
  };
  expect(await runVet(spawn)).toBe(0);
  expect(calls).toBe(vetCount());
});

test("source discovery follows this file, not the process cwd", async () => {
  await exclusive(async () => {
    const cwd = process.cwd();
    process.chdir(tmpdir());
    try {
      expect(vetCommand(9)).toContain("src/cli.ts");
    } finally {
      process.chdir(cwd);
    }
  });
});

test("an exit code of 1 stops the remaining gates", async () => {
  let calls = 0;
  const spawn: Spawn = async () => {
    calls += 1;
    return 1;
  };
  expect(await runVet(spawn)).toBe(1);
  expect(calls).toBe(1);
});
