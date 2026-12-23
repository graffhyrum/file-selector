import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  formatPathList,
  formatRenameTabList,
  parseSelectionJson,
} from "../src/format.ts";
import { selectionFiles, selectionRenames } from "../src/name-status.ts";
import { appendMetric, type PreCommitMetric } from "./metrics.ts";
import { partialMessage, partialPaths } from "./staged.ts";

const METRICS = ".vet-metrics.jsonl";
const FORMAT_EXT = [
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
  ".json",
  ".jsonc",
  ".md",
  ".yml",
  ".yaml",
  ".toml",
  ".html",
  ".css",
];
const LINT_EXT = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"];

export type Spawn = (
  argv: readonly string[],
  env: Readonly<Record<string, string>> | undefined,
) => Promise<readonly [number, string, string]>;

type Outcome = {
  readonly exitCode: number;
  readonly fileCount: number;
  readonly failedStep: string | null;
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
  ) => Promise<readonly [string, string]>,
  writeErr: (text: string) => void,
  writeOut: (text: string) => void = (text) => {
    process.stdout.write(text);
  },
  record: (entry: PreCommitMetric) => Promise<void> = (entry) =>
    appendMetric(METRICS, entry),
  now: () => number = Date.now,
): Promise<number> {
  const started = now();
  const outcome = await commitOutcome(spawn, writeLists, writeErr, writeOut);
  const finished = now();
  await record(commitRecord(finished, finished - started, outcome));
  return outcome.exitCode;
}

async function commitOutcome(
  spawn: Spawn,
  writeLists: (
    files: string,
    renames: string,
  ) => Promise<readonly [string, string]>,
  writeErr: (text: string) => void,
  writeOut: (text: string) => void,
): Promise<Outcome> {
  const status = await spawn(["git", "status", "--porcelain=v1"], undefined);
  const blocked = statusOutcome(status, writeErr);
  if (blocked !== undefined) return blocked;
  const selected = await spawn(selectorArgv(), undefined);
  const refused = selectorOutcome(selected, writeErr);
  if (refused !== undefined) return refused;
  let files: readonly string[];
  let renameLines: string;
  try {
    const selection = parseSelectionJson(selected[1]);
    files = selectionFiles(selection);
    renameLines = formatRenameTabList(selectionRenames(selection));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeErr(`${message}\n`);
    return { exitCode: 2, fileCount: 0, failedStep: "file-selector" };
  }
  if (files.length === 0) {
    return { exitCode: 0, fileCount: 0, failedStep: null };
  }
  const [filesPath, renamesPath] = await writeLists(
    formatPathList(files),
    renameLines,
  );
  return gateOutcome(spawn, files, filesPath, renamesPath, writeErr, writeOut);
}

function statusOutcome(
  status: readonly [number, string, string],
  writeErr: (text: string) => void,
): Outcome | undefined {
  const [code, stdout, stderr] = status;
  if (code !== 0) {
    if (stderr !== "") writeErr(stderr);
    return { exitCode: code, fileCount: 0, failedStep: "status" };
  }
  const partial = partialPaths(stdout);
  if (partial.length === 0) return undefined;
  writeErr(partialMessage(partial));
  return {
    exitCode: 1,
    fileCount: partial.length,
    failedStep: "partial-staging",
  };
}

function selectorOutcome(
  selected: readonly [number, string, string],
  writeErr: (text: string) => void,
): Outcome | undefined {
  const [code, , stderr] = selected;
  if (code === 0) return undefined;
  if (stderr !== "") writeErr(stderr);
  return { exitCode: code, fileCount: 0, failedStep: "file-selector" };
}

function selectorArgv(): readonly string[] {
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  return ["bun", cli, "--staged", "--format", "json"];
}

async function gateOutcome(
  spawn: Spawn,
  files: readonly string[],
  filesPath: string,
  renamesPath: string,
  writeErr: (text: string) => void,
  writeOut: (text: string) => void,
): Promise<Outcome> {
  for (const argv of gateArgv(files, filesPath, renamesPath)) {
    const [code, stdout, stderr] = await spawn(argv, undefined);
    if (code === 0) continue;
    if (stdout !== "") writeOut(stdout);
    if (stderr !== "") writeErr(stderr);
    return {
      exitCode: code,
      fileCount: files.length,
      failedStep: stepName(argv),
    };
  }
  return { exitCode: 0, fileCount: files.length, failedStep: null };
}

function gateArgv(
  files: readonly string[],
  filesPath: string,
  renamesPath: string,
): readonly (readonly string[])[] {
  const commands: (readonly string[])[] = [];
  const formatted = files.filter(isFormatted);
  if (formatted.length > 0) {
    commands.push(["bun", "fmt", "--no-script", "--check", ...formatted]);
  }
  const linted = files.filter(isLinted);
  if (linted.length > 0) commands.push(["oxlint", "--type-aware", ...linted]);
  commands.push(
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
  );
  return commands;
}

export function stepName(argv: readonly string[]): string {
  if (argv[0] === "bun") return "fmt";
  if (argv[0] === "oxlint") return "lint";
  return argv[0] ?? "gate";
}

function isFormatted(file: string): boolean {
  return FORMAT_EXT.includes(extensionOf(file));
}

function isLinted(file: string): boolean {
  return LINT_EXT.includes(extensionOf(file));
}

export function extensionOf(file: string): string {
  const slash = file.lastIndexOf("/");
  const base = slash === -1 ? file : file.slice(slash + 1);
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot);
}

function commitRecord(
  finished: number,
  durationMs: number,
  outcome: Outcome,
): PreCommitMetric {
  return {
    timestamp: new Date(finished).toISOString(),
    hook: "pre-commit",
    durationMs,
    fileCount: outcome.fileCount,
    exitCode: outcome.exitCode,
    failedStep: outcome.failedStep,
  };
}

export async function writeSelectionFiles(
  files: string,
  renames: string,
): Promise<readonly [string, string]> {
  const dir = await mkdtemp(path.join(tmpdir(), "file-selector-commit-"));
  const filesPath = path.join(dir, "files");
  const renamesPath = path.join(dir, "renames");
  await Bun.write(filesPath, files);
  await Bun.write(renamesPath, renames);
  return [filesPath, renamesPath];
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
  return withBin(stringEnv(env === undefined ? process.env : env));
}

function withBin(env: Record<string, string>): Record<string, string> {
  const binDir = fileURLToPath(
    new URL("../node_modules/.bin", import.meta.url),
  );
  const next = { ...env };
  next.PATH = `${binDir}${path.delimiter}${env.PATH ?? ""}`;
  return next;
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
