import { expect, test } from "bun:test";
import { exclusive } from "../../src/tests/lock.test.ts";
import { bunSpawn, main, quietSpawn, type Spawn } from "../vet.ts";

test("help and unknown arguments do not run gates", async () => {
  await exclusive(async () => {
    const out: string[] = [];
    const err: string[] = [];
    const stdout = process.stdout.write.bind(process.stdout);
    const stderr = process.stderr.write.bind(process.stderr);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      out.push(String(chunk));
      return true;
    }) as typeof process.stdout.write;
    process.stderr.write = ((chunk: string | Uint8Array) => {
      err.push(String(chunk));
      return true;
    }) as typeof process.stderr.write;
    try {
      let calls = 0;
      const run = async () => {
        calls += 1;
        return 0;
      };
      expect(await main(["bun", "vet.ts", "--help"], run)).toBe(0);
      expect(await main(["bun", "vet.ts", "-h"], run)).toBe(0);
      expect(out.join("")).toContain("bun run vet");
      expect(out.join("")).toContain("--quiet");
      expect(calls).toBe(0);
      expect(await main(["bun", "vet.ts", "--nope"], run)).toBe(2);
      expect(err.join("")).toContain("unknown argument --nope");
      expect(calls).toBe(0);
    } finally {
      process.stdout.write = stdout;
      process.stderr.write = stderr;
    }
  });
});

test("quiet selects quietSpawn and the default selects bunSpawn", async () => {
  const seen: Spawn[] = [];
  const run = async (spawn: Spawn) => {
    seen.push(spawn);
    return 0;
  };
  expect(await main(["bun", "vet.ts", "--quiet"], run)).toBe(0);
  expect(await main(["bun", "vet.ts"], run)).toBe(0);
  expect(seen).toEqual([quietSpawn, bunSpawn]);
});

test("quietSpawn hides a passing command and shows a failing one", async () => {
  await exclusive(async () => {
    const out: string[] = [];
    const err: string[] = [];
    const stdout = process.stdout.write.bind(process.stdout);
    const stderr = process.stderr.write.bind(process.stderr);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      out.push(String(chunk));
      return true;
    }) as typeof process.stdout.write;
    process.stderr.write = ((chunk: string | Uint8Array) => {
      err.push(String(chunk));
      return true;
    }) as typeof process.stderr.write;
    try {
      expect(
        await quietSpawn(
          ["bun", "-e", "process.stdout.write('hidden')"],
          undefined,
        ),
      ).toBe(0);
      expect(out).toEqual([]);
      expect(err).toEqual([]);
      expect(
        await quietSpawn(
          ["bun", "-e", "process.stdout.write('shown'); process.exit(4)"],
          undefined,
        ),
      ).toBe(4);
      expect(out.join("")).toContain("shown");
      expect(
        await quietSpawn(
          ["bun", "-e", "process.stderr.write('bad'); process.exit(5)"],
          undefined,
        ),
      ).toBe(5);
      expect(err.join("")).toContain("bad");
      const before = out.length;
      expect(
        await quietSpawn(["bun", "-e", "process.exit(3)"], undefined),
      ).toBe(3);
      expect(out).toHaveLength(before);
    } finally {
      process.stdout.write = stdout;
      process.stderr.write = stderr;
    }
  });
});
