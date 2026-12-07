import { detectZipContent } from "./zip.ts";

export type P7mCertificate = {
  name: string;
  issuer?: string;
  signingTime?: Date;
  layer?: number;
  notBefore: Date;
  notAfter: Date;
};

export type P7mContent = {
  type: string;
  ext: string;
};

export type PdfMetadata = {
  author?: string;
  created?: Date;
  modified?: Date;
  creator?: string;
  producer?: string;
  dimensions?: string;
};

const isUtf8Text = (bytes: Uint8Array) => {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let controls = 0;
  const chunkSize = 64 * 1024;
  try {
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      const end = offset + chunkSize;
      const text = decoder.decode(bytes.subarray(offset, end), { stream: end < bytes.length });
      length += text.length;
      // biome-ignore lint/suspicious/noControlCharactersInRegex: Count control characters when detecting binary content.
      controls += text.match(/[\x01-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g)?.length ?? 0;
    }
  } catch {
    return false;
  }
  return length > 0 && controls / length <= 0.05;
};

export const detectP7mContent = (bytes: Uint8Array): P7mContent => {
  const matches = (signature: number[], offset = 0) => signature.every((byte, index) => bytes[offset + index] === byte);

  if (matches([0x25, 0x50, 0x44, 0x46, 0x2d])) return { type: "application/pdf", ext: "pdf" };
  if (matches([0x89, 0x50, 0x4e, 0x47])) return { type: "image/png", ext: "png" };
  if (matches([0xff, 0xd8, 0xff])) return { type: "image/jpeg", ext: "jpg" };
  if (matches([0x47, 0x49, 0x46, 0x38])) return { type: "image/gif", ext: "gif" };
  if (matches([0x52, 0x49, 0x46, 0x46]) && matches([0x57, 0x45, 0x42, 0x50], 8)) {
    return { type: "image/webp", ext: "webp" };
  }
  if (matches([0x49, 0x49, 0x2a, 0]) || matches([0x4d, 0x4d, 0, 0x2a])) {
    return { type: "image/tiff", ext: "tiff" };
  }

  const zip = detectZipContent(bytes);
  if (zip) return zip;

  const decoder = new TextDecoder();
  const head = decoder.decode(bytes.subarray(0, 4096)).trimStart();
  const markup = head.replace(/^(?:(?:<\?xml\s[\s\S]*?\?>|<!--[\s\S]*?-->)\s*)+/i, "");
  if (/^(?:<!doctype\s+html\b|<html[\s/>])/i.test(markup)) return { type: "text/html", ext: "html" };
  if (/^<svg[\s/>]/i.test(markup)) return { type: "image/svg+xml", ext: "svg" };
  if (head.startsWith("<?xml") || /^<[\w:.-]+[\s/>]/.test(markup)) {
    return { type: "application/xml", ext: "xml" };
  }
  if (head.startsWith("{\\rtf")) return { type: "application/rtf", ext: "rtf" };

  if (!bytes.includes(0) && isUtf8Text(bytes)) {
    if (/^[{[]/.test(head)) {
      try {
        JSON.parse(decoder.decode(bytes));
        return { type: "application/json", ext: "json" };
      } catch {
        // A text file can start with a brace without containing JSON.
      }
    }
    return { type: "text/plain", ext: "txt" };
  }
  return { type: "application/octet-stream", ext: "bin" };
};

export const extractedName = (name: string, ext: string) => {
  const bare = name.replace(/(\.p7m)+$/gi, "");
  return bare.toLowerCase().endsWith(`.${ext}`) ? bare : `${bare || "documento"}.${ext}`;
};

export const formatFileSize = (bytes: number, locale = "it-IT") => {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;
  const unit = Math.min(Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)), units.length - 1);
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: units[unit],
    maximumFractionDigits: unit ? 1 : 0,
  }).format(bytes / 1024 ** unit);
};

const pdfEscapes: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };
const latin1 = new TextDecoder("latin1");
const utf16be = new TextDecoder("utf-16be");

const pdfString = (literal?: string, hex?: string) => {
  let bytes: Uint8Array;
  if (hex !== undefined) {
    const digits = hex.replace(/\s/g, "");
    bytes = Uint8Array.from(digits.match(/.{1,2}/g) ?? [], (pair) => Number.parseInt(pair.padEnd(2, "0"), 16));
  } else {
    const value =
      literal?.replace(/\\([0-7]{1,3}|\r\n|[\s\S])/g, (_, escaped: string) => {
        if (/^[0-7]/.test(escaped)) return String.fromCharCode(Number.parseInt(escaped, 8) & 0xff);
        if (escaped === "\r\n" || escaped === "\r" || escaped === "\n") return "";
        return pdfEscapes[escaped] ?? escaped;
      }) ?? "";
    bytes = Uint8Array.from(value, (character) => character.charCodeAt(0));
  }
  return bytes[0] === 0xfe && bytes[1] === 0xff ? utf16be.decode(bytes.subarray(2)) : latin1.decode(bytes);
};

const pdfDate = (value?: string) => {
  const match = value?.match(/^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?(Z|[+-]\d{2}(?:'?\d{2}'?)?)?$/);
  if (!match) return undefined;
  const [, year, month = "01", day = "01", hour = "00", minute = "00", second = "00", offset = ""] = match;
  const zone = offset && offset !== "Z" ? `${offset.slice(0, 3)}:${offset.slice(3).replace(/'/g, "") || "00"}` : offset;
  const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}${zone}`);
  return Number.isFinite(date.getTime()) ? date : undefined;
};

const pdfSource = (bytes: Uint8Array) => {
  let source = "";
  const chunkSize = 16 * 1024;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    // Preserve each PDF byte for literal strings containing UTF-16BE.
    source += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return source;
};

export const readPdfMetadata = (bytes: Uint8Array): PdfMetadata => {
  const headSize = 256 * 1024;
  const tailSize = 512 * 1024;
  const windows =
    bytes.length <= headSize + tailSize
      ? [pdfSource(bytes)]
      : [pdfSource(bytes.subarray(0, headSize)), pdfSource(bytes.subarray(-tailSize))];
  const value = (key: string) => {
    const pattern = new RegExp(String.raw`/${key}\s*(?:\(((?:\\(?:\r\n|[\s\S])|[^\\)])*)\)|<([\da-fA-F\s]*)>)`, "g");
    let result: string | undefined;
    for (const source of windows) {
      for (const match of source.matchAll(pattern)) result = pdfString(match[1], match[2]).trim();
    }
    return result || undefined;
  };
  const boxPattern = /\/MediaBox\s*\[\s*([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)/;
  const box = windows[0].match(boxPattern) ?? windows[1]?.match(boxPattern);
  const width = box ? (Math.abs(Number(box[3]) - Number(box[1])) * 25.4) / 72 : 0;
  const height = box ? (Math.abs(Number(box[4]) - Number(box[2])) * 25.4) / 72 : 0;

  return {
    author: value("Author"),
    created: pdfDate(value("CreationDate")),
    modified: pdfDate(value("ModDate")),
    creator: value("Creator"),
    producer: value("Producer"),
    dimensions: width && height ? `${Math.round(width)} × ${Math.round(height)} mm` : undefined,
  };
};
