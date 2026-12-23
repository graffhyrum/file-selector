# @graffhyrum/file-selector

## 1.0.1

### Patch Changes

- aded9e2: Centralize `ts-quality/file-selector/v1` JSON read/write in `src/format.ts` and extract shared subprocess and metrics helpers under `scripts/lib/`.

## 1.0.0

### Major Changes

- Graduate the standalone package to 1.0.0. The CLI contract is unchanged. The repository runs the 10-step `bun run vet` gate, changesets for the public npm package, CI, and npm Trusted Publishing.

## 0.2.0

### Minor Changes

- fea0d8f: Add the file-selector CLI, which lists staged paths for quality gates, and record the file-scoped gate contract.
