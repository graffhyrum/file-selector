# @graffhyrum/file-selector

Standalone helper. It lists git paths for a quality gate. It is not a gate. Runtime `dependencies` stay empty. The five gates are npm `devDependencies`.

The path contract is [docs/adr/0001-file-scoped-quality-gates.md](docs/adr/0001-file-scoped-quality-gates.md). `--staged` (the default) and `--since <rev>` are the only git readers. Text stdout is the `--files-from` list. JSON stdout is `ts-quality/file-selector/v1`. Exit 1 means a selected path is partially staged and stdout is empty. An empty selection is zero bytes and exit 0. An empty `--files-from` stream is a full scan, so a hook must not start a gate when `files` is empty.

## `bun run vet`

`scripts/vet.ts` runs these steps, in order, and stops at the first non-zero exit:

1. `bun fmt --no-script --check` — format gate (oxfmt via `bun fmt`). `bun run fmt` writes; the gate checks.
2. `bun audit`
3. `bun check --no-script`
4. `bun lint --type-aware` — the `lint` script is `oxlint`, and this appends `--type-aware`.
5. `AGENT=1 bun test --coverage` — lcov is written to `coverage/lcov.info` from `bunfig.toml`.
6. `stepdown-rule analyze` on `src/**/*.ts` and `scripts/**/*.ts` — check mode, not `fix`.
7. `rule-validator` — the personal rule set.
8. `crap4ts -c coverage/lcov.info -f lcov --exclude **/*.test.ts` — default CRAP threshold.
9. `deslop-please-ts` — default held-in-mind and line limits.
10. `mutate4ts --files` for every non-test `.ts` file under `src/` and `scripts/`. A bare full scan also selects `node_modules`, because the published discovery skip looks for `/node_modules/` and relative paths do not have that leading slash. The file list is this package's own sources. There is no baseline.

Do not skip a step, seed a baseline to hide violations, or lower a threshold. Published `@graffhyrum/deslop-please-ts@0.4.0` omits root `test-file.ts`, which `src/lint.ts` imports. `patches/@graffhyrum%2Fdeslop-please-ts@0.4.0.patch` adds that file so the gate can start. The checks themselves are unchanged.

## Hooks

Four layers. `bun run vet --help` prints usage and exits 0. `bun run vet --quiet` runs the same gates and prints a gate's output only when that gate fails.

1. `.cursor/hooks.json` runs `bun run vet --quiet` when an agent stops.
2. `bun install` runs `scripts/setup-hooks.ts`, which sets `core.hooksPath` to `.githooks` when the directory is a git work tree and leaves the config alone otherwise. `.githooks/pre-commit` runs `bun scripts/pre-commit.ts`. The script reads `git status --porcelain=v1` and exits 1 when a staged path also has unstaged edits. It then runs this repo's `src/cli.ts --staged --format json`. Exit 1 or 2 aborts. Empty `files` exits 0 and starts no gate. Otherwise it runs `bun fmt --no-script --check` and `oxlint --type-aware` on the staged paths those tools can read, then `stepdown-rule analyze` and `rule-validator` with `--files-from` and `--renames-from`. An empty `--files-from` is a full scan, so a tool with no in-scope path is skipped.
3. `.githooks/pre-push` and `.githooks/pre-merge-commit` run `bun scripts/pre-push.ts` with the hook name. That script runs `bun run vet`. There is no pull-request CI workflow.
4. `.github/workflows/publish.yml` is the only GitHub Actions workflow. It checks out with `persist-credentials: false`, installs Bun canary and Node 26, runs `bun install --frozen-lockfile && bun run vet`, publishes with `npm publish --provenance --access public`, and on `v*` tags creates a GitHub release. There is no `NPM_TOKEN`.

Each hook appends one JSON object to `.vet-metrics.jsonl`. Pre-commit records `timestamp`, `hook`, `durationMs`, `fileCount`, `exitCode`, and `failedStep`. Push and merge record `timestamp`, `hook`, `durationMs`, and `exitCode`.

## Release

`.changeset/config.json` has `"access": "public"`. Trusted Publishing uses `id-token: write`. Releases use `contents: write`.
