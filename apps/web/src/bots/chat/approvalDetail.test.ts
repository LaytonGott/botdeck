import { describe, expect, it } from "vite-plus/test";

import { detailHasLineBreak, visibleDetail } from "./approvalDetail";

describe("visibleDetail", () => {
  it("leaves an ordinary command alone", () => {
    expect(visibleDetail("pnpm install --frozen-lockfile", false)).toBe(
      "pnpm install --frozen-lockfile",
    );
  });

  it("keeps line breaks only in the full view and marks them on one line", () => {
    expect(visibleDetail("a\nb\r\nc", true)).toBe("a\nb\nc");
    expect(visibleDetail("a\nb\r\nc", false)).toBe("a\u2424b\u2424c");
  });

  it("draws tabs, escapes, bare carriage returns and DEL as control pictures", () => {
    expect(visibleDetail("a\tb\u001b[31mc\rd\u007f", true)).toBe(
      "a\u2409b\u241b[31mc\u240dd\u2421",
    );
  });

  it("names every format and default-ignorable character, including ones outside the BMP", () => {
    expect(visibleDetail("cat a\u206Ab\u2065c\u180Ed\u{E0041}e", true)).toBe(
      "cat a<U+206A>b<U+2065>c<U+180E>d<U+E0041>e",
    );
  });

  it("names invisible formatting characters by code point", () => {
    expect(visibleDetail("rm\u202E-rf\u200B", true)).toBe("rm<U+202E>-rf<U+200B>");
  });
});

describe("detailHasLineBreak", () => {
  it("finds any kind of line break", () => {
    expect(detailHasLineBreak("one line")).toBe(false);
    for (const text of ["a\nb", "a\r\nb", "a\rb", "a\u2028b"]) {
      expect(detailHasLineBreak(text), JSON.stringify(text)).toBe(true);
    }
  });
});
