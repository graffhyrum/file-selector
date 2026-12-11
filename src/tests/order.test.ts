import { expect, test } from "bun:test";
import { SelectorFailure } from "../failure.ts";
import { comparePath, decodeUtf8, splitNul } from "../name-status.ts";

test("comparePath orders unequal paths and treats equals as zero", () => {
  expect(comparePath("a", "b")).toBe(-1);
  expect(comparePath("b", "a")).toBe(1);
  expect(comparePath("a", "a")).toBe(0);
});

test("splitNul keeps an interior empty field and drops a trailing NUL", () => {
  const encode = (text: string) => new TextEncoder().encode(text);
  expect(splitNul(new Uint8Array())).toEqual([]);
  expect(splitNul(encode("a"))).toEqual(["a"]);
  expect(splitNul(encode("a\0"))).toEqual(["a"]);
  expect(splitNul(encode("a\0\0"))).toEqual(["a"]);
  expect(splitNul(encode("a\0\0b"))).toEqual(["a", "", "b"]);
});

test("decodeUtf8 keeps a leading BOM and refuses invalid bytes", () => {
  expect(decodeUtf8(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe("\uFEFFa");
  expect(() => decodeUtf8(new Uint8Array([0xff]))).toThrow(SelectorFailure);
});
