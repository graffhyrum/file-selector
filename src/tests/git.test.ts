import { expect, test } from "bun:test";
import { SelectorFailure, selectorExitCode } from "../failure.ts";
import {
  gitEnv,
  gitExitedOk,
  gitFailure,
  gitStdout,
  spawnGit,
} from "../git.ts";

const insideWorkTree = (() => {
  const result = Bun.spawnSync(["git", "rev-parse", "--is-inside-work-tree"], {
    cwd: process.cwd(),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
  });
  if (result.exitCode !== 0) return false;
  return new TextDecoder().decode(result.stdout).trim() === "true";
})();

test.skipIf(!insideWorkTree)(
  "spawnGit returns stdout from a successful git command",
  async () => {
    const result = await spawnGit(
      ["rev-parse", "--is-inside-work-tree"],
      process.cwd(),
    );
    expect(gitExitedOk(result)).toBe(true);
    expect(new TextDecoder().decode(gitStdout(result))).toBe("true\n");
  },
);

test("spawnGit reports a command that cannot start", async () => {
  let message = "";
  try {
    await spawnGit(["status"], "/no/such/directory");
  } catch (error) {
    if (error instanceof SelectorFailure) message = error.message;
  }
  expect(message).toContain("could not be started");
  expect(message).toContain("ENOENT");
});

test("gitFailure quotes the first stderr line", () => {
  const failure = gitFailure(["diff"], {
    exitCode: 4,
    stdout: new Uint8Array(),
    stderr: "fatal: bad\nmore\n",
  });
  expect(selectorExitCode(failure)).toBe(2);
  expect(String(failure)).toContain("SelectorFailure");
  expect(failure.message).toBe("file-selector: git diff exited 4: fatal: bad");
  const bare = gitFailure([], {
    exitCode: 2,
    stdout: new Uint8Array(),
    stderr: " \n",
  });
  expect(bare.message).toBe("file-selector: git command exited 2");
});

test("gitEnv omits GIT_DIR so discovery follows the working directory", () => {
  const previous = process.env.GIT_DIR;
  process.env.GIT_DIR = "/nowhere";
  try {
    const env = gitEnv();
    expect(env.GIT_DIR).toBeUndefined();
    expect(env.PATH).toBe(process.env.PATH);
  } finally {
    if (previous === undefined) delete process.env.GIT_DIR;
    else process.env.GIT_DIR = previous;
  }
});
