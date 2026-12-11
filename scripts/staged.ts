type SelectionJson = {
  readonly files?: unknown;
  readonly renames?: unknown;
};

type RenamePair = { readonly from: string; readonly to: string };

export function partialMessage(paths: readonly string[]): string {
  const lines = paths.map(
    (file) => `pre-commit: ${file} is staged and has unstaged edits`,
  );
  return `${lines.join("\n")}\nStage the remaining edits or discard them, then commit again.\n`;
}

export function partialPaths(porcelain: string): readonly string[] {
  const found: string[] = [];
  for (const line of porcelain.split("\n")) {
    const file = partialPath(line);
    if (file !== undefined) found.push(file);
  }
  return found;
}

export function listedFiles(stdout: string): readonly string[] {
  return strings(parsed(stdout).files, "files");
}

export function listedRenames(stdout: string): readonly string[] {
  return renamePairs(parsed(stdout).renames).map(
    (pair) => `${pair.from}\t${pair.to}`,
  );
}

function partialPath(line: string): string | undefined {
  const index = line.charAt(0);
  const work = line.charAt(1);
  if (line.length < 4 || !isMarked(index) || !isMarked(work)) return undefined;
  return pathOf(line.slice(3));
}

function isMarked(code: string): boolean {
  return code !== " " && code !== "?";
}

function pathOf(rest: string): string {
  const clean = rest.endsWith("\r") ? rest.slice(0, -1) : rest;
  const marker = " -> ";
  const at = clean.lastIndexOf(marker);
  const raw = at === -1 ? clean : clean.slice(at + marker.length);
  return unquote(raw);
}

function unquote(text: string): string {
  if (text.length < 2 || !text.startsWith('"') || !text.endsWith('"')) {
    return text;
  }
  return text.slice(1, -1).replaceAll('\\"', '"').replaceAll("\\\\", "\\");
}

function parsed(stdout: string): SelectionJson {
  let document: unknown;
  try {
    document = JSON.parse(stdout);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`file-selector: selection is not JSON: ${message}`);
  }
  if (!isRecord(document)) {
    throw new Error("file-selector: selection is not an object");
  }
  return document;
}

function renamePairs(value: unknown): readonly RenamePair[] {
  if (!Array.isArray(value)) {
    throw new Error("file-selector: selection renames is not an array");
  }
  const pairs: RenamePair[] = [];
  for (const entry of value) pairs.push(renamePair(entry));
  return pairs;
}

function renamePair(entry: unknown): RenamePair {
  if (!isRecord(entry)) {
    throw new Error("file-selector: selection rename is not an object");
  }
  if (typeof entry.from !== "string" || typeof entry.to !== "string") {
    throw new Error("file-selector: selection rename paths are not strings");
  }
  return { from: entry.from, to: entry.to };
}

function strings(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) {
    throw new Error(`file-selector: selection ${label} is not an array`);
  }
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") {
      throw new Error(
        `file-selector: selection ${label} entry is not a string`,
      );
    }
    out.push(entry);
  }
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
