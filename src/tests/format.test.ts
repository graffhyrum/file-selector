import { describe, expect, test } from "bun:test";
import {
  formatJson,
  formatRenameTabList,
  parseSelectionJson,
  SELECTOR_SCHEMA,
} from "../format.ts";
import type { Selection } from "../name-status.ts";

function selectionDocument(
  files: readonly string[],
  renames: readonly (readonly [string, string])[] = [],
): string {
  return `${JSON.stringify({
    schema: SELECTOR_SCHEMA,
    files,
    renames: renames.map(([from, to]) => ({ from, to })),
    deletes: [],
  })}\n`;
}

describe("parseSelectionJson", () => {
  test("reads files and renames from selector stdout", () => {
    const stdout = selectionDocument(
      ["src/cli.ts", "README.md"],
      [["old.ts", "src/cli.ts"]],
    );
    expect(parseSelectionJson(stdout)).toEqual({
      files: ["src/cli.ts", "README.md"],
      renames: [{ from: "old.ts", to: "src/cli.ts" }],
      deletes: [],
    });
    expect(parseSelectionJson(selectionDocument([]))).toEqual({
      files: [],
      renames: [],
      deletes: [],
    });
  });

  test("omitted renames and deletes default to empty arrays", () => {
    expect(
      parseSelectionJson('{"schema":"ts-quality/file-selector/v1","files":[]}'),
    ).toEqual({
      files: [],
      renames: [],
      deletes: [],
    });
    expect(
      parseSelectionJson(
        '{"schema":"ts-quality/file-selector/v1","files":[],"deletes":["x.ts"]}',
      ),
    ).toEqual({
      files: [],
      renames: [],
      deletes: ["x.ts"],
    });
  });

  test("refuses output that is not a selection document", () => {
    expect(() => parseSelectionJson("not-json")).toThrow(
      'file-selector: selection is not JSON: JSON Parse error: Unexpected identifier "not"',
    );
    expect(() => parseSelectionJson("null")).toThrow(
      "file-selector: selection is not an object",
    );
    expect(() => parseSelectionJson("[]")).toThrow(
      "file-selector: selection is not an object",
    );
    expect(() => parseSelectionJson('{"files":"nope"}')).toThrow(
      "file-selector: selection files is not an array",
    );
    expect(() => parseSelectionJson('{"files":[1]}')).toThrow(
      "file-selector: selection files entry is not a string",
    );
    expect(() => parseSelectionJson('{"files":[],"renames":"nope"}')).toThrow(
      "file-selector: selection renames is not an array",
    );
    expect(() => parseSelectionJson('{"files":[],"renames":[1]}')).toThrow(
      "file-selector: selection rename is not an object",
    );
    expect(() => parseSelectionJson('{"files":[],"renames":[null]}')).toThrow(
      "file-selector: selection rename is not an object",
    );
    expect(() => parseSelectionJson('{"files":[],"renames":[[]]}')).toThrow(
      "file-selector: selection rename is not an object",
    );
    expect(() =>
      parseSelectionJson('{"files":[],"renames":[{"from":1,"to":"a.ts"}]}'),
    ).toThrow("file-selector: selection rename paths are not strings");
  });
});

describe("selection wire format", () => {
  test("formatJson and parseSelectionJson round-trip", () => {
    const selection: Selection = {
      files: ["a.ts", "z.ts"],
      renames: [{ from: "old.ts", to: "a.ts" }],
      deletes: ["gone.ts"],
    };
    expect(parseSelectionJson(formatJson(selection))).toEqual(selection);
  });

  test("formatRenameTabList emits hook rename lines", () => {
    expect(formatRenameTabList([{ from: "old.ts", to: "src/cli.ts" }])).toBe(
      "old.ts\tsrc/cli.ts\n",
    );
    expect(formatRenameTabList([])).toBe("");
  });
});
