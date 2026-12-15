import { fileURLToPath } from "node:url";

const HELP = `Usage: bun run vet [--quiet]

Run the quality gates in order and stop at the first non-zero exit.

      --quiet   Print output only from a gate that fails
  -h, --help    Show this help
`;

export type Spawn = (
  argv: readonly string[],
  env: Readonly<Record<string, string>> | undefined,
) => Promise<number>;

export async function main(
  argv: readonly string[],
  run: (spawn: Spawn) => Promise<number> = runVet,
): Promise<number> {
  const flag = argv[2];
  if (flag === "--help" || flag === "-h") {
    process.stdout.write(HELP);
    return 0;
  }
  if (flag === "--quiet") return run(quietSpawn);
  if (flag === undefined) return run(bunSpawn);
  process.stderr.write(`vet: unknown argument ${flag}\n`);
  return 2;
}

type Step = {
  readonly label: string;
  readonly argv: readonly string[];
  readonly agent?: true;
};

export async function runVet(spawn: Spawn): Promise<number> {
  for (const step of steps()) {
    const code = await spawn(step.argv, envFor(step));
    if (code !== 0) return code;
  }
  return 0;
}

function envFor(step: Step): Readonly<Record<string, string>> | undefined {
  if (step.agent) return withAgent(process.env);
  return undefined;
}

function withAgent(
  source: NodeJS.ProcessEnv,
): Readonly<Record<string, string>> {
  const env = stringEnv(source);
  env.AGENT = "1";
  return env;
}

export function vetCount(): number {
  return steps().length;
}

export function vetLabel(index: number): string {
  return stepAt(index).label;
}

export function vetCommand(index: number): readonly string[] {
  return stepAt(index).argv;
}

function stepAt(index: number): Step {
  const step = steps()[index];
  if (step === undefined) {
    throw new Error(`vet: no step at index ${index}`);
  }
  return step;
}

function steps(): readonly Step[] {
  return [
    { label: "fmt", argv: ["bun", "fmt", "--no-script", "--check"] },
    { label: "audit", argv: ["bun", "audit"] },
    { label: "check", argv: ["bun", "check", "--no-script"] },
    { label: "lint", argv: ["bun", "lint", "--type-aware"] },
    { label: "test", argv: ["bun", "test", "--coverage"], agent: true },
    {
      label: "stepdown-rule",
      argv: ["stepdown-rule", "analyze", "src/**/*.ts", "scripts/**/*.ts"],
    },
    { label: "rule-validator", argv: ["rule-validator"] },
    {
      label: "crap4ts",
      argv: [
        "crap4ts",
        "-c",
        "coverage/lcov.info",
        "-f",
        "lcov",
        "--exclude",
        "**/*.test.ts",
      ],
    },
    { label: "deslop-please-ts", argv: ["deslop-please-ts"] },
    { label: "mutate4ts", argv: mutateArgv() },
  ];
}

function mutateArgv(): readonly string[] {
  const argv = ["mutate4ts"];
  for (const file of projectSourceFiles()) argv.push("--files", file);
  return argv;
}

function projectSourceFiles(): readonly string[] {
  const found: string[] = [];
  const glob = new Bun.Glob("**/*.ts");
  for (const file of glob.scanSync({ cwd: rootDir() })) {
    const normalized = file.replaceAll("\\", "/");
    if (isProjectSource(normalized) === false) continue;
    found.push(normalized);
  }
  return found.sort();
}

export function isProjectSource(file: string): boolean {
  if (file.endsWith(".test.ts")) return false;
  return file.startsWith("src/") || file.startsWith("scripts/");
}

function rootDir(): string {
  return fileURLToPath(new URL("..", import.meta.url));
}

export async function bunSpawn(
  argv: readonly string[],
  env: Readonly<Record<string, string>> | undefined,
): Promise<number> {
  const proc = Bun.spawn([...argv], {
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
    env: spawnEnv(env),
  });
  return proc.exited;
}

export async function quietSpawn(
  argv: readonly string[],
  env: Readonly<Record<string, string>> | undefined,
): Promise<number> {
  const proc = Bun.spawn([...argv], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: spawnEnv(env),
  });
  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  const code = await proc.exited;
  if (code === 0) return code;
  writeCaptured(stdout, stderr);
  return code;
}

function writeCaptured(stdout: string, stderr: string): void {
  if (stdout !== "") process.stdout.write(stdout);
  if (stderr !== "") process.stderr.write(stderr);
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

if (import.meta.main) process.exit(await main(process.argv));
