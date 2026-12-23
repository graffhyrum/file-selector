import {
  createSelection,
  renameTabLine,
  selectionDeletes,
  selectionFiles,
  selectionRenames,
  type Rename,
  type Selection,
} from "./name-status.ts";

export const SELECTOR_SCHEMA = "ts-quality/file-selector/v1";

/** Newline-separated path list. Empty selection is zero bytes. */
export function formatPathList(files: readonly string[]): string {
  if (files.length === 0) return "";
  return `${files.join("\n")}\n`;
}

/** `from<TAB>to` lines for hook `--renames-from`. Empty means zero bytes. */
export function formatRenameTabList(renames: readonly Rename[]): string {
  if (renames.length === 0) return "";
  return `${renames.map(renameTabLine).join("\n")}\n`;
}

/** One JSON document and a trailing newline. Key order is the schema order. */
export function formatJson(selection: Selection): string {
  return `${JSON.stringify({
    schema: SELECTOR_SCHEMA,
    files: selectionFiles(selection),
    renames: selectionRenames(selection),
    deletes: selectionDeletes(selection),
  })}\n`;
}

/** Parse selector JSON stdout into a `Selection`. */
export function parseSelectionJson(stdout: string): Selection {
  const document = parseJson(stdout);
  if (!isRecord(document)) {
    throw new Error("file-selector: selection is not an object");
  }
  return createSelection(
    strings(document.files, "files"),
    renamePairs(document.renames),
    deletes(document.deletes),
  );
}

function parseJson(stdout: string): unknown {
  try {
    return JSON.parse(stdout);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`file-selector: selection is not JSON: ${message}`);
  }
}

function deletes(value: unknown): string[] {
  if (value === undefined) return [];
  return strings(value, "deletes");
}

function renamePairs(value: unknown): Rename[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error("file-selector: selection renames is not an array");
  }
  const pairs: Rename[] = [];
  for (const entry of value) pairs.push(renamePair(entry));
  return pairs;
}

function renamePair(entry: unknown): Rename {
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
