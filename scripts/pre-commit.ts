import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type Spawn = (
  argv: readonly string[],
  env: Readonly<Record<string, string>> | undefined,
) => Promise<readonly [number, string, string]>;

type RenamePair = { readonly from: string; readonly to: string };

type SelectionJson = {
  readonly files?: unknown;
  readonly renames?: unknown;
};

export async function main(): Promise<number> {
  return runPreCommit(bunSpawn, writeSelectionFiles, (text) => {
    process.stderr.write(text);
  });
}

export async function runPreCommit(
  spawn: Spawn,
  writeLists: (
    files: string,
    renames: string,
  ) => Promise<readonly [string, string, string]>,
  writeErr: (text: string) => void,
  writeOut: (text: string) => void = (text) => {
    process.stdout.write(text);
  },
): Promise<number> {
  const [code, stdout, stderr] = await spawn(selectorArgv(), undefined);
  if (code !== 0) {
    if (stderr !== "") writeErr(stderr);
    return code;
  }
  let listed: readonly [string, string];
  try {
    listed = [selectionFilesText(stdout), selectionRenamesText(stdout)];
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeErr(`${message}\n`);
    return 2;
  }
  const [files, renames] = listed;
  if (files === "") return 0;
  const [filesPath, renamesPath, sourcesPath] = await writeLists(
    files,
    renames,
  );
  for (const argv of commitCommands(
    stdout,
    filesPath,
    renamesPath,
    sourcesPath,
  )) {
    const [gateCode, gateOut, gateErr] = await spawn(argv, envFor(argv));
    if (gateCode !== 0) {
      if (gateOut !== "") writeOut(gateOut);
      if (gateErr !== "") writeErr(gateErr);
      return gateCode;
    }
  }
  return 0;
}

export async function writeSelectionFiles(
  files: string,
  renames: string,
): Promise<readonly [string, string, string]> {
  const dir = await mkdtemp(path.join(tmpdir(), "file-selector-commit-"));
  const filesPath = path.join(dir, "files");
  const renamesPath = path.join(dir, "renames");
  const sourcesPath = path.join(dir, "sources");
  await Bun.write(filesPath, files);
  await Bun.write(renamesPath, renames);
  await Bun.write(sourcesPath, productionText(files));
  return [filesPath, renamesPath, sourcesPath];
}

function productionText(files: string): string {
  const kept: string[] = [];
  for (const line of files.split("\n")) {
    if (line === "" || line.endsWith(".test.ts")) continue;
    kept.push(line);
  }
  if (kept.length === 0) return "";
  return `${kept.join("\n")}\n`;
}

export function commitCommands(
  stdout: string,
  filesPath: string,
  renamesPath: string,
  sourcesPath: string,
): readonly (readonly string[])[] {
  if (fileList(stdout).length === 0) return [];
  const commands: (readonly string[])[] = [
    ["bun", "test", "--coverage"],
    [
      "stepdown-rule",
      "analyze",
      "--files-from",
      filesPath,
      "--renames-from",
      renamesPath,
    ],
    [
      "rule-validator",
      "--files-from",
      filesPath,
      "--renames-from",
      renamesPath,
    ],
  ];
  if (scoreCount(stdout) !== 0) {
    commands.push(
      [
        "crap4ts",
        "-c",
        "coverage/lcov.info",
        "-f",
        "lcov",
        "--exclude",
        "**/*.test.ts",
        "--files-from",
        sourcesPath,
        "--renames-from",
        renamesPath,
      ],
      ["deslop-please-ts"],
      ["mutate4ts", "--files-from", sourcesPath, "--renames-from", renamesPath],
    );
  } else {
    commands.push(["deslop-please-ts"]);
  }
  return commands;
}

function scoreCount(stdout: string): number {
  let count = 0;
  for (const file of fileList(stdout)) {
    if (file.endsWith(".test.ts")) continue;
    count += 1;
  }
  return count;
}

export function selectionFilesText(stdout: string): string {
  const files = fileList(stdout);
  if (files.length === 0) return "";
  return `${files.join("\n")}\n`;
}

export function selectionRenamesText(stdout: string): string {
  const pairs = renamePairs(parsed(stdout).renames);
  if (pairs.length === 0) return "";
  return `${pairs.map((pair) => `${pair.from}\t${pair.to}`).join("\n")}\n`;
}

export function envFor(
  argv: readonly string[],
): Readonly<Record<string, string>> | undefined {
  if (argv[0] === "bun" && argv[1] === "test") return withAgent(process.env);
  return undefined;
}

function withAgent(
  source: NodeJS.ProcessEnv,
): Readonly<Record<string, string>> {
  const env = stringEnv(source);
  env.AGENT = "1";
  return env;
}

function selectorArgv(): readonly string[] {
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  return ["bun", cli, "--staged", "--format", "json"];
}

function fileList(stdout: string): readonly string[] {
  return strings(parsed(stdout).files, "files");
}

function parsed(stdout: string): SelectionJson {
  let document: unknown;
  try {
    document = JSON.parse(stdout);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`file-selector: selection is not JSON: ${message}`);
  }
  if (
    typeof document !== "object" ||
    document === null ||
    Array.isArray(document)
  ) {
    throw new Error("file-selector: selection is not an object");
  }
  return document as SelectionJson;
}

function strings(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) {
    throw new Error(`file-selector: selection ${label} is not an array`);
  }
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") {
      throw new Error(
        `file-selector: selection ${label} entry is not a string`,
      );
    }
    out.push(entry);
  }
  return out;
}

function renamePairs(value: unknown): readonly RenamePair[] {
  if (!Array.isArray(value)) {
    throw new Error("file-selector: selection renames is not an array");
  }
  const pairs: RenamePair[] = [];
  for (const entry of value) {
    pairs.push(renamePair(entry));
  }
  return pairs;
}

function renamePair(entry: unknown): RenamePair {
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
    throw new Error("file-selector: selection rename is not an object");
  }
  const record = entry as { readonly from?: unknown; readonly to?: unknown };
  if (typeof record.from !== "string" || typeof record.to !== "string") {
    throw new Error("file-selector: selection rename paths are not strings");
  }
  return { from: record.from, to: record.to };
}

export async function bunSpawn(
  argv: readonly string[],
  env: Readonly<Record<string, string>> | undefined,
): Promise<readonly [number, string, string]> {
  const proc = Bun.spawn([...argv], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: spawnEnv(env),
  });
  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  return [await proc.exited, stdout, stderr];
}

function spawnEnv(
  env: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
  return stringEnv(env === undefined ? process.env : env);
}

function stringEnv(
  source: NodeJS.ProcessEnv | Readonly<Record<string, string>>,
): Record<string, string> {
  const copy: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (typeof value !== "string") continue;
    copy[key] = value;
  }
  return copy;
}

if (import.meta.main) process.exit(await main());
