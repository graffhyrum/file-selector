export type Spawn = (
  argv: readonly string[],
) => Promise<readonly [number, string, string]>;

export async function main(): Promise<number> {
  return installHooks(gitSpawn);
}

export async function installHooks(spawn: Spawn): Promise<number> {
  const [probeCode] = await spawn(["git", "rev-parse", "--git-dir"]);
  if (probeCode !== 0) return 0;
  const [setCode] = await spawn([
    "git",
    "config",
    "core.hooksPath",
    "githooks",
  ]);
  return setCode;
}

export async function gitSpawn(
  argv: readonly string[],
): Promise<readonly [number, string, string]> {
  const proc = Bun.spawn([...argv], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return [exitCode, stdout, stderr];
}

if (import.meta.main) process.exit(await main());
