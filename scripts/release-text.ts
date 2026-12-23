import { inflateSync } from "node:zlib";

/** Inspect PNG text metadata, not compressed pixels. This does not modify or decode the image. */
export function releaseText(path: string, bytes: Buffer): string {
  if (!path.toLowerCase().endsWith(".png")) return bytes.toString("utf8");
  if (
    !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    throw new Error("Invalid PNG signature");
  const parts: string[] = [];
  const binary = new Set([
    "IHDR",
    "IDAT",
    "IEND",
    "pHYs",
    "PLTE",
    "tRNS",
    "sRGB",
    "gAMA",
    "cHRM",
    "sBIT",
    "bKGD",
    "hIST",
    "tIME",
  ]);
  let total = 0;
  let ended = false;
  function add(text: string) {
    total += Buffer.byteLength(text, "utf8");
    if (total > 1_000_000) throw new Error("PNG metadata exceeds audit limit");
    parts.push(text);
  }
  function separator(data: Buffer, from = 0) {
    const index = data.indexOf(0, from);
    if (index < 0) throw new Error("Malformed PNG text metadata");
    return index;
  }
  for (let offset = 8; offset < bytes.length;) {
    if (offset + 12 > bytes.length) throw new Error("Truncated PNG chunk");
    const length = bytes.readUInt32BE(offset);
    const next = offset + length + 12;
    if (next > bytes.length) throw new Error("Truncated PNG payload");
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === "tEXt") {
      const split = separator(data);
      add(data.subarray(0, split).toString("latin1"));
      add(data.subarray(split + 1).toString("latin1"));
    } else if (type === "zTXt") {
      const split = separator(data);
      if (data[split + 1] !== 0) throw new Error("Unsupported PNG compression");
      add(data.subarray(0, split).toString("latin1"));
      add(
        inflateSync(data.subarray(split + 2), {
          maxOutputLength: 1_000_000,
        }).toString("latin1"),
      );
    } else if (type === "iTXt") {
      const split = separator(data);
      const compressed = data[split + 1];
      if ((compressed !== 0 && compressed !== 1) || data[split + 2] !== 0)
        throw new Error("Unsupported PNG text encoding");
      const languageEnd = separator(data, split + 3);
      const translatedEnd = separator(data, languageEnd + 1);
      add(data.subarray(0, split).toString("latin1"));
      add(data.subarray(split + 3, languageEnd).toString("ascii"));
      add(data.subarray(languageEnd + 1, translatedEnd).toString("utf8"));
      const text = data.subarray(translatedEnd + 1);
      add(
        (compressed
          ? inflateSync(text, { maxOutputLength: 1_000_000 })
          : text
        ).toString("utf8"),
      );
    } else if (!binary.has(type)) {
      // Unknown/other compressed metadata requires review rather than silently skipping it.
      throw new Error("Unsupported PNG metadata requires review");
    }
    offset = next;
    if (type === "IEND") {
      if (length !== 0 || offset !== bytes.length)
        throw new Error("Invalid PNG end");
      ended = true;
      break;
    }
  }
  if (!ended) throw new Error("Missing PNG end");
  return parts.join("\n");
}
