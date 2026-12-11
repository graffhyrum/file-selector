export function main(): number {
  return setupHooks(process.cwd());
}

export function setupHooks(root: string): number {
  if (insideWorkTree(root) === false) return 0;
  const result = Bun.spawnSync(
    ["git", "config", "core.hooksPath", ".githooks"],
    {
      cwd: root,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  return exitCodeOf(result.exitCode);
}

export function insideWorkTree(root: string): boolean {
  const result = git(["rev-parse", "--is-inside-work-tree"], root);
  if (result === undefined) return false;
  if (exitCodeOf(result.exitCode) !== 0) return false;
  return gitText(result.stdout) === "true";
}

function git(
  args: readonly string[],
  root: string,
): ReturnType<typeof Bun.spawnSync> | undefined {
  try {
    return Bun.spawnSync(["git", ...args], {
      cwd: root,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
  } catch {
    return undefined;
  }
}

export function exitCodeOf(code: number | null): number {
  if (code === null) return 1;
  return code;
}

export function gitText(stdout: unknown): string {
  const value = typeof stdout === "string" ? stdout : String(stdout);
  if (value.endsWith("\r\n")) return value.slice(0, -2);
  if (value.endsWith("\n")) return value.slice(0, -1);
  return value;
}

if (import.meta.main) process.exit(main());
