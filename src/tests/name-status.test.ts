import { describe, expect, test } from "bun:test";
import { SelectorFailure } from "../failure.ts";
import {
  parseNameStatus,
  partialPaths,
  selectionDeletes,
  selectionFiles,
  selectionRenames,
  toSelection,
} from "../name-status.ts";

function z(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe("parseNameStatus", () => {
  test("reads modify, rename, and delete records from git -z output", () => {
    const selection = toSelection(z("M\0a.ts\0R100\0b.ts\0c.ts\0D\0d.ts\0"));
    expect(selectionFiles(selection)).toEqual(["a.ts", "c.ts"]);
    expect(selectionRenames(selection)).toEqual([{ from: "b.ts", to: "c.ts" }]);
    expect(selectionDeletes(selection)).toEqual(["d.ts"]);
  });

  test("a copy is a new path and does not carry a rename", () => {
    const selection = toSelection(z("C100\0old.ts\0new.ts\0"));
    expect(selectionFiles(selection)).toEqual(["new.ts"]);
    expect(selectionRenames(selection)).toEqual([]);
    expect(selectionDeletes(selection)).toEqual([]);
  });

  test("an unsupported status is an operational error", () => {
    expect(() => parseNameStatus(z("U\0a.ts\0"))).toThrow(SelectorFailure);
  });

  test("a truncated rename is an operational error", () => {
    expect(() => parseNameStatus(z("R100\0only-old.ts\0"))).toThrow(
      SelectorFailure,
    );
  });

  test("renames sort by destination, then by source", () => {
    const selection = toSelection(
      z("R100\0b.ts\0z.ts\0R100\0a.ts\0z.ts\0R100\0m.ts\0a.ts\0"),
    );
    expect(selectionRenames(selection)).toEqual([
      { from: "m.ts", to: "a.ts" },
      { from: "a.ts", to: "z.ts" },
      { from: "b.ts", to: "z.ts" },
    ]);
  });

  test("an added path and a type change are selected files", () => {
    expect(selectionFiles(toSelection(z("A\0a.ts\0T\0b.ts\0")))).toEqual([
      "a.ts",
      "b.ts",
    ]);
  });

  test("a one-character path is kept", () => {
    expect(selectionFiles(toSelection(z("M\0a\0")))).toEqual(["a"]);
  });

  test("a carriage return in a path cannot be a line-oriented list", () => {
    expect(() => toSelection(z("M\0a\rb.ts\0"))).toThrow(SelectorFailure);
  });

  test("a backslash in a path is refused", () => {
    expect(() => toSelection(z("M\0a\\b.ts\0"))).toThrow(SelectorFailure);
  });

  test("a path that contains a newline cannot be a line-oriented list", () => {
    expect(() => toSelection(z("M\0a\nb.ts\0"))).toThrow(SelectorFailure);
  });

  test("a path that starts with U+FEFF keeps that character", () => {
    expect(selectionFiles(toSelection(z("M\0\uFEFFold.ts\0")))).toEqual([
      "\uFEFFold.ts",
    ]);
  });
});

describe("partialPaths", () => {
  test("keeps only emitted paths whose worktree differs", () => {
    expect(
      partialPaths(["a.ts", "b.ts"], ["b.ts", "untracked-looking.ts"]),
    ).toEqual(["b.ts"]);
  });
});
