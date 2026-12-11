import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exclusive } from "../../src/tests/lock.test.ts";
import {
  bunSpawn,
  extensionOf,
  runPreCommit,
  stepName,
  writeSelectionFiles,
  type Spawn,
} from "../pre-commit.ts";
import { listedFiles, listedRenames, partialPaths } from "../staged.ts";

function selection(
  files: readonly string[],
  renames: readonly (readonly [string, string])[] = [],
): string {
  return `${JSON.stringify({
    schema: "ts-quality/file-selector/v1",
    files,
    renames: renames.map(([from, to]) => ({ from, to })),
    deletes: [],
  })}\n`;
}

function clock(): { readonly now: () => number; readonly at: () => number } {
  let tick = 1_000;
  return {
    now: () => {
      tick += 5;
      return tick;
    },
    at: () => tick,
  };
}

test("porcelain reports only paths that are staged and dirty", () => {
  expect(partialPaths("")).toEqual([]);
  expect(partialPaths("M  src/cli.ts\n")).toEqual([]);
  expect(partialPaths(" M src/cli.ts\n")).toEqual([]);
  expect(partialPaths("?? src/new.ts\n")).toEqual([]);
  expect(partialPaths("MM\n")).toEqual([]);
  expect(partialPaths("MM src/cli.ts\nAM src/new.ts\r\n")).toEqual([
    "src/cli.ts",
    "src/new.ts",
  ]);
  expect(partialPaths("RM old.ts -> src/cli.ts\n")).toEqual(["src/cli.ts"]);
  expect(partialPaths('MM "src/my file.ts"\n')).toEqual(["src/my file.ts"]);
  expect(partialPaths('AD "a\\"b.ts"\n')).toEqual(['a"b.ts']);
  expect(partialPaths("MM x\n")).toEqual(["x"]);
  expect(partialPaths('MM foo"\n')).toEqual(['foo"']);
  expect(partialPaths('MM "foo\n')).toEqual(['"foo']);
  expect(partialPaths('MM ""\n')).toEqual([""]);
});

test("listed files and renames come from the selector document", () => {
  const stdout = selection(
    ["src/cli.ts", "README.md"],
    [["old.ts", "src/cli.ts"]],
  );
  expect(listedFiles(stdout)).toEqual(["src/cli.ts", "README.md"]);
  expect(listedRenames(stdout)).toEqual(["old.ts\tsrc/cli.ts"]);
  expect(listedFiles(selection([]))).toEqual([]);
  expect(listedRenames(selection([]))).toEqual([]);
});

test("a selector document that is not a selection is refused", () => {
  expect(() => listedFiles("not-json")).toThrow(
    'file-selector: selection is not JSON: JSON Parse error: Unexpected identifier "not"',
  );
  expect(() => listedFiles("null")).toThrow("selection is not an object");
  expect(() => listedFiles("[]")).toThrow("selection is not an object");
  expect(() => listedFiles('{"files":"nope"}')).toThrow(
    "selection files is not an array",
  );
  expect(() => listedFiles('{"files":[1]}')).toThrow(
    "selection files entry is not a string",
  );
  expect(() => listedRenames('{"files":[],"renames":"nope"}')).toThrow(
    "selection renames is not an array",
  );
  expect(() => listedRenames('{"files":[],"renames":[1]}')).toThrow(
    "selection rename is not an object",
  );
  expect(() => listedRenames('{"files":[],"renames":[null]}')).toThrow(
    "selection rename is not an object",
  );
  expect(() => listedRenames('{"files":[],"renames":[[]]}')).toThrow(
    "selection rename is not an object",
  );
  expect(() =>
    listedRenames('{"files":[],"renames":[{"from":1,"to":"a.ts"}]}'),
  ).toThrow("selection rename paths are not strings");
});

test("an empty selection does not start a gate", async () => {
  const seen: string[][] = [];
  let writes = 0;
  const spawn: Spawn = async (argv) => {
    seen.push([...argv]);
    if (argv[0] === "git") return [0, "", ""];
    return [0, selection([]), ""];
  };
  expect(
    await runPreCommit(
      spawn,
      async () => {
        writes += 1;
        return ["files", "renames"];
      },
      () => {
        throw new Error("stderr");
      },
    ),
  ).toBe(0);
  expect(writes).toBe(0);
  expect(seen).toHaveLength(2);
  expect(seen[0]).toEqual(["git", "status", "--porcelain=v1"]);
  expect(seen[1]?.includes("--staged")).toBe(true);
  expect(seen[1]?.[1]?.endsWith("cli.ts")).toBe(true);
});

test("staged paths are checked and a failing gate stops", async () => {
  const stdout = selection(
    ["src/cli.ts", "README.md", "docs/assets/banner.svg", "LICENSE"],
    [["old.ts", "src/cli.ts"]],
  );
  const seen: string[][] = [];
  const lists: string[][] = [];
  const spawn: Spawn = async (argv, env) => {
    seen.push([...argv]);
    if (argv[0] === "git") {
      expect(env).toBeUndefined();
      return [0, "", ""];
    }
    if (argv.includes("--staged")) return [0, stdout, ""];
    expect(env).toBeUndefined();
    if (argv[0] === "oxlint") return [1, "out", "bad\n"];
    return [0, "", ""];
  };
  const errors: string[] = [];
  const output: string[] = [];
  const records: {
    timestamp: string;
    hook: string;
    durationMs: number;
    fileCount: number;
    exitCode: number;
    failedStep: string | null;
  }[] = [];
  const ticks = clock();
  expect(
    await runPreCommit(
      spawn,
      async (files, renames) => {
        lists.push([files, renames]);
        return ["list.txt", "renames.txt"];
      },
      (text) => {
        errors.push(text);
      },
      (text) => {
        output.push(text);
      },
      async (entry) => {
        records.push(entry);
      },
      ticks.now,
    ),
  ).toBe(1);
  expect(lists).toEqual([
    [
      "src/cli.ts\nREADME.md\ndocs/assets/banner.svg\nLICENSE\n",
      "old.ts\tsrc/cli.ts\n",
    ],
  ]);
  expect(seen[2]).toEqual([
    "bun",
    "fmt",
    "--no-script",
    "--check",
    "src/cli.ts",
    "README.md",
  ]);
  expect(seen[3]).toEqual(["oxlint", "--type-aware", "src/cli.ts"]);
  expect(seen).toHaveLength(4);
  expect(errors).toEqual(["bad\n"]);
  expect(output).toEqual(["out"]);
  expect(records).toEqual([
    {
      timestamp: new Date(ticks.at()).toISOString(),
      hook: "pre-commit",
      durationMs: 5,
      fileCount: 4,
      exitCode: 1,
      failedStep: "lint",
    },
  ]);
});

test("a path with no formatter or linter still runs the architecture gates", async () => {
  const seen: string[] = [];
  const spawn: Spawn = async (argv) => {
    seen.push(argv[0] ?? "");
    if (argv[0] === "git") return [0, "", ""];
    if (argv.includes("--staged")) {
      return [0, selection(["docs/assets/banner.svg"]), ""];
    }
    return [0, "", ""];
  };
  expect(
    await runPreCommit(
      spawn,
      async () => ["files.txt", "renames.txt"],
      () => {
        throw new Error("stderr");
      },
      () => {
        throw new Error("stdout");
      },
    ),
  ).toBe(0);
  expect(seen).toEqual(["git", "bun", "stepdown-rule", "rule-validator"]);
});

test("stepName names fmt, lint, and the command", () => {
  expect(stepName(["bun", "fmt"])).toBe("fmt");
  expect(stepName(["oxlint"])).toBe("lint");
  expect(stepName(["rule-validator"])).toBe("rule-validator");
  expect(stepName([])).toBe("gate");
});

test("extensionOf keeps the basename suffix", () => {
  expect(extensionOf("a.ts")).toBe(".ts");
  expect(extensionOf("src/cli.ts")).toBe(".ts");
  expect(extensionOf("foo.test.ts")).toBe(".ts");
  expect(extensionOf("README")).toBe("");
  expect(extensionOf(".ts")).toBe("");
  expect(extensionOf("dir/.ts")).toBe("");
  expect(extensionOf("a/.ts")).toBe("");
  expect(extensionOf("/.ts")).toBe("");
});

test("every gate exiting zero finishes the commit hook", async () => {
  const seen: string[] = [];
  const lists: string[][] = [];
  const spawn: Spawn = async (argv) => {
    seen.push(argv[0] ?? "");
    if (argv[0] === "git") return [0, "", ""];
    if (argv.includes("--staged")) return [0, selection(["src/cli.ts"]), ""];
    return [0, "", ""];
  };
  expect(
    await runPreCommit(
      spawn,
      async (files, renames) => {
        lists.push([files, renames]);
        return ["files", "renames"];
      },
      () => {
        throw new Error("stderr");
      },
      () => {
        throw new Error("stdout");
      },
    ),
  ).toBe(0);
  expect(lists).toEqual([["src/cli.ts\n", ""]]);
  expect(seen).toEqual([
    "git",
    "bun",
    "bun",
    "oxlint",
    "stepdown-rule",
    "rule-validator",
  ]);
});

test("a dirty staged path fails before the selector runs", async () => {
  const seen: string[][] = [];
  const errors: string[] = [];
  const records: { failedStep: string | null; fileCount: number }[] = [];
  const spawn: Spawn = async (argv) => {
    seen.push([...argv]);
    return [0, "MM src/cli.ts\n", ""];
  };
  expect(
    await runPreCommit(
      spawn,
      async () => ["files", "renames"],
      (text) => {
        errors.push(text);
      },
      () => {},
      async (entry) => {
        records.push(entry);
      },
    ),
  ).toBe(1);
  expect(seen).toEqual([["git", "status", "--porcelain=v1"]]);
  expect(errors[0]).toContain(
    "pre-commit: src/cli.ts is staged and has unstaged edits",
  );
  expect(errors[0]).toContain("Stage the remaining edits or discard them");
  expect(records[0]?.failedStep).toBe("partial-staging");
  expect(records[0]?.fileCount).toBe(1);
});

test("git status failure is returned without a selector run", async () => {
  const errors: string[] = [];
  const records: {
    failedStep: string | null;
    exitCode: number;
    fileCount: number;
  }[] = [];
  expect(
    await runPreCommit(
      async () => [4, "", "status failed\n"],
      async () => ["files", "renames"],
      (text) => {
        errors.push(text);
      },
      () => {},
      async (entry) => {
        records.push(entry);
      },
    ),
  ).toBe(4);
  expect(errors).toEqual(["status failed\n"]);
  expect(records[0]).toMatchObject({
    failedStep: "status",
    exitCode: 4,
    fileCount: 0,
  });
});

test("git status failure with empty stderr does not write", async () => {
  const errors: string[] = [];
  expect(
    await runPreCommit(
      async () => [4, "", ""],
      async () => ["files", "renames"],
      (text) => {
        errors.push(text);
      },
    ),
  ).toBe(4);
  expect(errors).toEqual([]);
});

test("selector exit 1 is returned without a gate", async () => {
  const errors: string[] = [];
  const records: { failedStep: string | null; fileCount: number }[] = [];
  const spawn: Spawn = async (argv) => {
    if (argv[0] === "git") return [0, "", ""];
    return [1, "", "file-selector: partially staged: a.ts\n"];
  };
  expect(
    await runPreCommit(
      spawn,
      async () => ["files", "renames"],
      (text) => {
        errors.push(text);
      },
      () => {},
      async (entry) => {
        records.push(entry);
      },
    ),
  ).toBe(1);
  expect(errors).toEqual(["file-selector: partially staged: a.ts\n"]);
  expect(records[0]?.failedStep).toBe("file-selector");
  expect(records[0]?.fileCount).toBe(0);
});

test("selector exit 1 with empty stderr does not write", async () => {
  const errors: string[] = [];
  const spawn: Spawn = async (argv) => {
    if (argv[0] === "git") return [0, "", ""];
    return [1, "", ""];
  };
  expect(
    await runPreCommit(
      spawn,
      async () => ["files", "renames"],
      (text) => {
        errors.push(text);
      },
    ),
  ).toBe(1);
  expect(errors).toEqual([]);
});

test("a selector document that is not JSON exits 2", async () => {
  const errors: string[] = [];
  const records: { failedStep: string | null; fileCount: number }[] = [];
  const spawn: Spawn = async (argv) => {
    if (argv[0] === "git") return [0, "", ""];
    return [0, "not-json", ""];
  };
  expect(
    await runPreCommit(
      spawn,
      async () => ["files", "renames"],
      (text) => {
        errors.push(text);
      },
      () => {},
      async (entry) => {
        records.push(entry);
      },
    ),
  ).toBe(2);
  expect(errors[0]).toContain("not JSON");
  expect(records[0]?.failedStep).toBe("file-selector");
  expect(records[0]?.fileCount).toBe(0);
});

test("a failing formatter is named fmt", async () => {
  const records: { failedStep: string | null }[] = [];
  const spawn: Spawn = async (argv) => {
    if (argv[0] === "git") return [0, "", ""];
    if (argv.includes("--staged")) return [0, selection(["README.md"]), ""];
    return [3, "", "fmt\n"];
  };
  expect(
    await runPreCommit(
      spawn,
      async () => ["files", "renames"],
      () => {},
      () => {},
      async (entry) => {
        records.push(entry);
      },
    ),
  ).toBe(3);
  expect(records[0]?.failedStep).toBe("fmt");
});

test("writeSelectionFiles round-trips both lists", async () => {
  const [filesPath, renamesPath] = await writeSelectionFiles(
    "a.ts\nsrc/cli.test.ts\n",
    "old.ts\ta.ts\n",
  );
  expect(await Bun.file(filesPath).text()).toBe("a.ts\nsrc/cli.test.ts\n");
  expect(await Bun.file(renamesPath).text()).toBe("old.ts\ta.ts\n");
  expect(path.dirname(filesPath)).toBe(path.dirname(renamesPath));
  expect(filesPath.startsWith(tmpdir())).toBe(true);
});

test("bunSpawn runs a command and returns its streams", async () => {
  const [code, stdout, stderr] = await bunSpawn(
    ["bun", "-e", "process.stdout.write(process.env.PRECOMMIT_SENTINEL ?? '')"],
    { PRECOMMIT_SENTINEL: "yes", PATH: process.env.PATH ?? "" },
  );
  expect(code).toBe(0);
  expect(stdout).toBe("yes");
  expect(stderr).toBe("");
  const [failed] = await bunSpawn(["bun", "-e", "process.exit(2)"], undefined);
  expect(failed).toBe(2);
  const bun = Bun.which("bun");
  if (bun === null) throw new Error("bun missing");
  const [pathCode, pathOut] = await bunSpawn(
    [bun, "-e", "process.stdout.write(process.env.PATH ?? 'missing')"],
    {},
  );
  expect(pathCode).toBe(0);
  const binDir = fileURLToPath(
    new URL("../../node_modules/.bin", import.meta.url),
  );
  expect(pathOut.startsWith(`${binDir}${path.delimiter}`)).toBe(true);
});

test("a run appends .vet-metrics.jsonl in the working directory", async () => {
  await exclusive(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "file-selector-commit-"));
    const cwd = process.cwd();
    process.chdir(dir);
    try {
      const spawn: Spawn = async (argv) => {
        if (argv[0] === "git") return [0, "", ""];
        return [0, selection([]), ""];
      };
      expect(
        await runPreCommit(
          spawn,
          async () => ["files", "renames"],
          () => {},
        ),
      ).toBe(0);
      const text = await Bun.file(path.join(dir, ".vet-metrics.jsonl")).text();
      const record = JSON.parse(text) as {
        hook: string;
        fileCount: number;
        failedStep: string | null;
      };
      expect(record.hook).toBe("pre-commit");
      expect(record.fileCount).toBe(0);
      expect(record.failedStep).toBeNull();
      expect(Object.keys(record)).toEqual([
        "timestamp",
        "hook",
        "durationMs",
        "fileCount",
        "exitCode",
        "failedStep",
      ]);
    } finally {
      process.chdir(cwd);
      await rm(dir, { recursive: true, force: true });
    }
  });
});
