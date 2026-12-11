import { fileURLToPath } from "node:url";

export type Spawn = (
  argv: readonly string[],
  env: Readonly<Record<string, string>> | undefined,
) => Promise<number>;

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

function isProjectSource(file: string): boolean {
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

if (import.meta.main) process.exit(await runVet(bunSpawn));
