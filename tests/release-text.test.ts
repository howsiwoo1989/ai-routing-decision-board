import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { releaseText } from "../scripts/release-text";

// Structural chunk fixtures only; CRCs are placeholders because this is not an image decoder.
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function chunk(type: string, data = Buffer.alloc(0)) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  return Buffer.concat([length, Buffer.from(type), data, Buffer.alloc(4)]);
}
const png = (...parts: Buffer[]) =>
  Buffer.concat([signature, ...parts, chunk("IEND")]);

describe("release text audit with public screenshots", () => {
  it("keeps text sources intact", () => {
    expect(releaseText("README.md", Buffer.from("fixture-marker"))).toBe(
      "fixture-marker",
    );
  });
  it("does not scan compressed pixel bytes as local paths in the existing screenshot", () => {
    expect(
      releaseText(
        "preview.png",
        readFileSync("docs/images/routing-board-real.png"),
      ),
    ).toBe("");
  });
  it("keeps uncompressed PNG text metadata visible to the scanner", () => {
    expect(
      releaseText(
        "preview.png",
        png(chunk("tEXt", Buffer.from("Comment\0fixture-marker"))),
      ),
    ).toContain("fixture-marker");
  });
  it("decompresses zTXt metadata instead of excluding the whole image", () => {
    expect(
      releaseText(
        "preview.png",
        png(
          chunk(
            "zTXt",
            Buffer.concat([
              Buffer.from("Comment\0\0"),
              deflateSync("fixture-marker"),
            ]),
          ),
        ),
      ),
    ).toContain("fixture-marker");
  });
  it.each([0, 1])(
    "reads international metadata with compression flag %s",
    (compressed) => {
      const text = Buffer.from("합성 메타데이터");
      const data = Buffer.concat([
        Buffer.from("Comment\0"),
        Buffer.from([compressed, 0]),
        Buffer.from("ko\0설명\0"),
        compressed ? deflateSync(text) : text,
      ]);
      expect(releaseText("preview.png", png(chunk("iTXt", data)))).toContain(
        "합성 메타데이터",
      );
    },
  );
  it("rejects truncated or unknown metadata rather than reporting a clean scan", () => {
    expect(() => releaseText("preview.png", signature)).toThrow();
    expect(() =>
      releaseText("preview.png", png(chunk("xBAD", Buffer.from("fixture")))),
    ).toThrow();
  });
});
