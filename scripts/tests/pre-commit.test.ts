import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  bunSpawn,
  commitCommands,
  runPreCommit,
  selectionFilesText,
  selectionRenamesText,
  writeSelectionFiles,
  type Spawn,
} from "../pre-commit.ts";

function selection(
  files: readonly string[],
  renames: readonly (readonly [string, string])[],
): string {
  return `${JSON.stringify({
    schema: "ts-quality/file-selector/v1",
    files,
    renames: renames.map(([from, to]) => ({ from, to })),
    deletes: [],
  })}\n`;
}

test("an empty selection does not start a gate", async () => {
  const stdout = selection([], []);
  expect(selectionFilesText(stdout)).toBe("");
  expect(selectionRenamesText(stdout)).toBe("");
  expect(commitCommands(stdout, "files", "renames", "sources")).toEqual([]);
  let calls = 0;
  const spawn: Spawn = async (argv) => {
    calls += 1;
    expect(
      argv.some(
        (part) =>
          part.endsWith(`${path.sep}src${path.sep}cli.ts`) ||
          part.endsWith("/src/cli.ts"),
      ),
    ).toBe(true);
    expect(argv[1]?.endsWith("cli.ts")).toBe(true);
    return [0, stdout, ""];
  };
  expect(
    await runPreCommit(
      spawn,
      async () => ["files", "renames", "sources"],
      () => {},
    ),
  ).toBe(0);
  expect(calls).toBe(1);
});

test("staged paths are passed with --files-from and a failing gate stops", async () => {
  const stdout = selection(["src/cli.ts"], [["old.ts", "src/cli.ts"]]);
  expect(selectionFilesText(stdout)).toBe("src/cli.ts\n");
  expect(selectionRenamesText(stdout)).toBe("old.ts\tsrc/cli.ts\n");
  const commands = commitCommands(
    stdout,
    "list.txt",
    "renames.txt",
    "sources.txt",
  );
  expect(commands[0]).toEqual(["bun", "test", "--coverage"]);
  expect(commands[1]?.slice(0, 4)).toEqual([
    "stepdown-rule",
    "analyze",
    "--files-from",
    "list.txt",
  ]);
  expect(commands[5]).toEqual([
    "mutate4ts",
    "--files-from",
    "sources.txt",
    "--renames-from",
    "renames.txt",
  ]);
  const seen: string[] = [];
  const spawn: Spawn = async (argv, env) => {
    seen.push(argv[0] ?? "");
    if (argv.includes("--staged")) {
      expect(env).toBeUndefined();
      return [0, stdout, ""];
    }
    if (argv[1] === "test") {
      expect(env?.AGENT).toBe("1");
      return [0, "", ""];
    }
    expect(env).toBeUndefined();
    if (argv[0] === "rule-validator") return [1, "out", "bad\n"];
    return [0, "", ""];
  };
  const errors: string[] = [];
  const output: string[] = [];
  expect(
    await runPreCommit(
      spawn,
      async () => ["list.txt", "renames.txt", "sources.txt"],
      (text) => {
        errors.push(text);
      },
      (text) => {
        output.push(text);
      },
    ),
  ).toBe(1);
  expect(seen).toEqual(["bun", "bun", "stepdown-rule", "rule-validator"]);
  expect(errors).toEqual(["bad\n"]);
  expect(output).toEqual(["out"]);
});

test("every gate exiting zero finishes the commit hook", async () => {
  const stdout = selection(["a.ts"], []);
  const seen: string[] = [];
  const spawn: Spawn = async (argv) => {
    seen.push(argv[0] ?? "");
    if (argv.includes("--staged")) return [0, stdout, ""];
    return [0, "", ""];
  };
  expect(
    await runPreCommit(
      spawn,
      async () => ["files", "renames", "sources"],
      () => {
        throw new Error("stderr");
      },
      () => {
        throw new Error("stdout");
      },
    ),
  ).toBe(0);
  expect(seen.at(-1)).toBe("mutate4ts");
});

test("selector exit 1 with empty stderr does not write", async () => {
  const errors: string[] = [];
  expect(
    await runPreCommit(
      async () => [1, "", ""],
      async () => ["files", "renames", "sources"],
      (text) => {
        errors.push(text);
      },
    ),
  ).toBe(1);
  expect(errors).toEqual([]);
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
});

test("selector refusal is returned without a gate", async () => {
  const spawn: Spawn = async () => [
    1,
    "",
    "file-selector: partially staged: a.ts\n",
  ];
  const errors: string[] = [];
  expect(
    await runPreCommit(
      spawn,
      async () => ["files", "renames", "sources"],
      (text) => {
        errors.push(text);
      },
    ),
  ).toBe(1);
  expect(errors).toEqual(["file-selector: partially staged: a.ts\n"]);
});

test("a selector document that is not JSON exits 2", async () => {
  const spawn: Spawn = async () => [0, "not-json", ""];
  const errors: string[] = [];
  expect(
    await runPreCommit(
      spawn,
      async () => ["files", "renames", "sources"],
      (text) => {
        errors.push(text);
      },
    ),
  ).toBe(2);
  expect(errors[0]).toContain("not JSON");
  expect(errors[0]).toContain("Unexpected");
});

test("selection lists reject a non-array and a non-string", () => {
  expect(() => selectionFilesText("null")).toThrow(
    "selection is not an object",
  );
  expect(() => selectionFilesText("[]")).toThrow("selection is not an object");
  expect(() => selectionFilesText('{"files":"nope"}')).toThrow(
    "selection files is not an array",
  );
  expect(() => selectionFilesText('{"files":[1]}')).toThrow(
    "selection files entry is not a string",
  );
  expect(() =>
    selectionRenamesText('{"renames":[{"from":1,"to":"a.ts"}]}'),
  ).toThrow("selection rename paths are not strings");
  expect(() => selectionRenamesText('{"renames":[1]}')).toThrow(
    "selection rename is not an object",
  );
  expect(() => selectionRenamesText('{"renames":[null]}')).toThrow(
    "selection rename is not an object",
  );
  expect(() => selectionRenamesText('{"renames":[[]]}')).toThrow(
    "selection rename is not an object",
  );
  expect(() => selectionRenamesText('{"renames":"nope"}')).toThrow(
    "selection renames is not an array",
  );
});

test("writeSelectionFiles round-trips both lists", async () => {
  const [filesPath, renamesPath, sourcesPath] = await writeSelectionFiles(
    "a.ts\nsrc/cli.test.ts\n",
    "old.ts\ta.ts\n",
  );
  expect(await Bun.file(filesPath).text()).toBe("a.ts\nsrc/cli.test.ts\n");
  expect(await Bun.file(renamesPath).text()).toBe("old.ts\ta.ts\n");
  expect(await Bun.file(sourcesPath).text()).toBe("a.ts\n");
  expect(path.dirname(filesPath)).toBe(path.dirname(renamesPath));
  expect(path.dirname(filesPath)).toBe(path.dirname(sourcesPath));
  expect(filesPath.startsWith(tmpdir())).toBe(true);
});

test("a test-only list writes an empty sources file", async () => {
  const [, , sourcesPath] = await writeSelectionFiles("src/cli.test.ts\n", "");
  expect(await Bun.file(sourcesPath).text()).toBe("");
});

test("a selection of only tests does not score or mutate those tests", () => {
  const stdout = selection(["src/tests/cli.test.ts"], []);
  const commands = commitCommands(
    stdout,
    "list.txt",
    "renames.txt",
    "sources.txt",
  );
  expect(commands.map((argv) => argv[0])).toEqual([
    "bun",
    "stepdown-rule",
    "rule-validator",
    "deslop-please-ts",
  ]);
});
