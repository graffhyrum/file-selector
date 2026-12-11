<div align="center">

```
████████╗ █████╗ ██╗███████╗██████╗ ██████╗███████╗████████╗███████╗
╚══██╔══╝██╔══██╗██║██╔════╝██╔══██╗██╔════╝██╔════╝╚══██╔══╝██╔════╝
   ██║   ███████║██║█████╗  ██████╔╝██║     █████╗     ██║   ███████╗
   ██║   ██╔══██║██║██╔══╝  ██╔══██╗██║     ██╔══╝     ██║   ╚════██║
   ██║   ██║  ██║██║███████╗██║  ██║╚██████╗███████╗   ██║   ███████║
   ╚═╝   ╚═╝  ╚═╝╚═╝╚══════╝╚═╝  ╚═╝ ╚═════╝╚══════╝   ╚═╝   ╚══════╝    SELECTOR
```

[![Bun 1.4.5](https://img.shields.io/badge/Bun-1.4.5-f9f1e1?logo=bun)](https://bun.sh)
![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)

**Give a quality gate the exact paths a hook should check — the staged bytes, or the bytes that changed since a revision.**

[Quick example](#quick-example) · [Output formats](#output-formats) · [Exit codes](#exit-codes) · [Command reference](#command-reference) · [FAQ](#faq)

</div>

## TL;DR

**The problem.** A pre-commit gate that reads the worktree can check bytes the user did not stage, and a gate that reads the index can miss a worktree that has drifted. A hook needs one canonical list of paths, with deletes and renames handled explicitly.

**The solution.** `@graffhyrum/file-selector` produces that list from the git index (`--staged`) or from a revision range (`--since`), in text form for `--files-from -` or as a versioned JSON document with renames and deletes.

**Why use file-selector?**

| Feature                    | What you get                                                                                            |
| -------------------------- | ------------------------------------------------------------------------------------------------------- |
| Index-accurate list        | `--staged` reads the git index, so the gate sees the bytes that will be committed                       |
| Revision ranges            | `--since <rev>` lists changes in `<rev>...HEAD`                                                         |
| Two output formats         | Newline-separated paths, or JSON with `files`, `renames`, and `deletes`                                 |
| Rename and delete handling | Text uses the new path for a rename and omits deletes; JSON keeps both explicitly                       |
| Drift detection            | Exit 1 when a selected path differs between index and worktree (or `HEAD` and worktree under `--since`) |
| Empty is fine              | An empty selection writes zero bytes and exits 0                                                        |

## Quick example

You need [Bun](https://bun.sh) 1.4.5 and a git checkout. From this directory, after `bun install` at the repository root:

```bash
bun src/cli.ts --help
bun src/cli.ts                       # default: --staged, newline-separated paths
bun src/cli.ts --format json         # one JSON document
bun src/cli.ts --version             # version from package.json
bun src/cli.ts --since HEAD~1        # changes in HEAD~1...HEAD
bun src/cli.ts --cwd ..              # find the repo from ..
```

Pipe the text output straight into a gate that supports `--files-from -`:

```bash
bun src/cli.ts | rule-validator --files-from -
```

`--help` exits 0. An empty selection writes zero bytes and exits 0.

## Design philosophy

1. **One source of truth per mode.** `--staged` reads the index; `--since` reads `<rev>...HEAD`. No mode silently mixes the two.
2. **Fail loud on drift.** If a selected path differs between the source of truth and the worktree, the hook exits 1 with the reason on stderr rather than checking the wrong bytes.
3. **Empty output is a valid result.** Nothing selected means zero bytes on stdout and exit 0, so a hook can exit early without special-casing.
4. **Text for tools, JSON for humans and orchestrators.** The default list plugs into `--files-from -`; the JSON document preserves the full rename/delete picture.
5. **Versioned contract.** The JSON `schema` field (`ts-quality/file-selector/v1`) lets consumers recognize the shape.

## Comparison with alternatives

| Approach                            | What it gives you                                                       | Trade-off vs file-selector                                                           |
| ----------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `git diff --cached --name-only`     | Staged paths                                                            | No rename mapping, no delete separation, and no drift detection against the worktree |
| `git diff --name-only <rev>...HEAD` | Committed-path range                                                    | Same gap: no structured renames/deletes and no check that the worktree matches       |
| Hand-written shell in a hook        | Whatever you script                                                     | Repeated per hook; file-selector is a single, testable CLI with defined exit codes   |
| `file-selector`                     | Staged or since-rev paths, text or versioned JSON, with drift detection | Tied to git and Bun; it does not run the gate itself                                 |

## Installation

```bash
bun add -d @graffhyrum/file-selector
```

The `bin` is `src/cli.ts`. The package is published to npm as `@graffhyrum/file-selector`; its license is MIT. This repository's `githooks/pre-commit` runs `scripts/pre-commit.ts`, which passes the selector's staged paths to the quality gates with `--files-from`.

## Quick start

1. `bun install` at the repository root, in a git checkout.
2. Stage a file: `git add src/cli.ts`.
3. Run `bun src/cli.ts` — the staged path is printed.
4. Run `bun src/cli.ts --format json` to see `schema`, `files`, `renames`, and `deletes`.
5. Pipe into a gate: `bun src/cli.ts | rule-validator --files-from -`.
6. Change the staged file in the worktree without re-staging it, then re-run: the CLI exits 1 with the reason on stderr.

## Output formats

**Text (default `--staged`).** A newline-separated path list for a tool that accepts `--files-from -`. Deletes are omitted. A rename's line is the new path. Empty selection writes zero bytes.

**JSON (`--format json`).** One document with four keys:

```json
{
  "schema": "ts-quality/file-selector/v1",
  "files": ["src/cli.ts"],
  "renames": [{ "from": "old.ts", "to": "new.ts" }],
  "deletes": ["removed.ts"]
}
```

When nothing is selected, `files`, `renames`, and `deletes` are empty arrays.

```text
git index (--staged)  ─┐
                       ├─► select paths ─► drift check ─► text list | JSON document
HEAD...rev (--since)  ─┘        │
                               └─► renames / deletes carried separately
```

## Command reference

| Command / flag                 | Effect                                                             |
| ------------------------------ | ------------------------------------------------------------------ |
| `bun src/cli.ts`               | Default `--staged`, text output                                    |
| `bun src/cli.ts --staged`      | Read the git index explicitly                                      |
| `bun src/cli.ts --since <rev>` | List changes in `<rev>...HEAD`; cannot be combined with `--staged` |
| `bun src/cli.ts --cwd <dir>`   | Directory used to find the repository                              |
| `bun src/cli.ts --format json` | Emit the versioned JSON document                                   |
| `bun src/cli.ts --version`     | Print the `version` field from `package.json`                      |
| `bun src/cli.ts --help`        | Full option list; exits 0                                          |

## Configuration

There is no config file. The CLI's inputs are git state plus flags. `scripts/pre-commit.ts` reads `--staged --format json` from this package's CLI and, when `files` is non-empty, passes those paths to the gates with `--files-from`. `githooks/pre-commit` is that runner. `bun install` points `core.hooksPath` at `githooks`.

## Exit codes

| Code | Meaning                                                                                                                                     |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Selection produced (including an empty selection)                                                                                           |
| 1    | A selected path differs between index and worktree (`--staged`), or between `HEAD` and worktree (`--since`); reason on stderr, stdout empty |
| 2    | Usage error, a directory that is not a git repository, or a git failure; stdout empty                                                       |

A path can match the index and still exit 1 under `--since` when the worktree differs from `HEAD`.

## Develop

```bash
bun run vet          # the 10-step gate in AGENTS.md
bun run fmt          # bun fmt --no-script
bun run check        # bun check --no-script
bun run lint         # oxlint; `bun lint --type-aware` adds the type-aware pass
bun run test         # bun test
```

## Troubleshooting

| Symptom                                      | Fix                                                                                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Exit 1 with a drift message                  | Re-stage the changed file (`git add <path>`), or discard the worktree change, then rerun. The gate refuses to check mismatched bytes.       |
| Exit 2 mentioning no git repository          | Run from inside a git checkout, or pass `--cwd <dir>` pointing at one.                                                                      |
| `--since` and `--staged` together            | These are mutually exclusive. Pick the mode that matches the hook.                                                                          |
| No output but expected files                 | An empty selection is valid and writes zero bytes. Check that files are actually staged, or that the range `<rev>...HEAD` contains changes. |
| A deleted file is missing from the text list | Deletes are omitted from text output by design; use `--format json` to see the `deletes` array.                                             |

## Limitations

- Requires a git checkout; there is no "no git" mode.
- `--staged` and `--since` cannot be combined.
- Text output cannot represent deletes or the old side of a rename; use JSON when you need them.
- It selects paths only — it does not run tests, linters, or any gate.
- Exit 1 is about worktree drift, not about the content of the files.

## FAQ

**What does the default mode read?** The git index (`--staged`), so the gate sees the staged bytes.

**Why does a deleted file not appear?** Text output omits deletes. The JSON `deletes` array keeps them.

**How are renames represented?** In text, by the new path. In JSON, as `{ "from", "to" }` in `renames`.

**Why did the command exit 1?** A selected path differs between the source of truth and the worktree. The reason is on stderr and stdout is empty. Re-stage or discard the change.

**Can I use it outside a hook?** Yes — any gate that accepts `--files-from -` can consume the text output, including a local `rule-validator` run.

**What is `ts-quality/file-selector/v1`?** The `schema` value in JSON output, so consumers can recognize the document shape.

## About Contributions

Issues and pull requests are welcome.

## License

MIT (declared in `package.json`).
