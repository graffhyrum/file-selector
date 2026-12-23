import path from "node:path";
import { fileURLToPath } from "node:url";

export async function spawnInherit(
  argv: readonly string[],
  env: Record<string, string>,
): Promise<number> {
  const proc = Bun.spawn([...argv], {
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
    env,
  });
  return proc.exited;
}

export async function spawnCapture(
  argv: readonly string[],
  env: Record<string, string>,
): Promise<readonly [number, string, string]> {
  const proc = Bun.spawn([...argv], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env,
  });
  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  return [await proc.exited, stdout, stderr];
}

export async function spawnQuiet(
  argv: readonly string[],
  env: Record<string, string>,
): Promise<number> {
  const proc = Bun.spawn([...argv], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env,
  });
  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  const code = await proc.exited;
  if (code === 0) return code;
  if (stdout !== "") process.stdout.write(stdout);
  if (stderr !== "") process.stderr.write(stderr);
  return code;
}

export function spawnEnvWithBin(
  env: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
  const copy = spawnEnv(env);
  const binDir = fileURLToPath(
    new URL("../../node_modules/.bin", import.meta.url),
  );
  copy.PATH = `${binDir}${path.delimiter}${copy.PATH ?? ""}`;
  return copy;
}

export function spawnEnv(
  env: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
  return stringEnv(env === undefined ? process.env : env);
}

export function stringEnv(
  source: NodeJS.ProcessEnv | Readonly<Record<string, string>>,
): Record<string, string> {
  const copy: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (typeof value !== "string") continue;
    copy[key] = value;
  }
  return copy;
}
