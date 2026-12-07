const localHeader = 0x04034b50;
const centralHeader = 0x02014b50;
const endOfDirectory = 0x06054b50;

const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;
  for (let bit = 0; bit < 8; bit++) {
    crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return crc;
});

const crc32 = (bytes: Uint8Array) => {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
};

type ZipEntry = { name: string; bytes: Uint8Array };

export const createZip = (entries: ZipEntry[]): Uint8Array => {
  if (entries.length >= 0xffff) throw new RangeError("ZIP64 is required for this archive");
  const encoder = new TextEncoder();
  const reservedNames = new Set(entries.map(({ name }) => name));
  const nextSuffix = new Map<string, number>();
  let centralOffset = 0;
  let centralLength = 0;

  const records = entries.map(({ name, bytes }) => {
    let filename = name;
    let suffix = nextSuffix.get(name) ?? 1;
    if (suffix > 1) {
      const dot = name.lastIndexOf(".");
      const extension = dot > name.lastIndexOf("/") + 1 ? name.slice(dot) : "";
      const stem = name.slice(0, name.length - extension.length);
      do {
        filename = `${stem} (${suffix++})${extension}`;
      } while (reservedNames.has(filename));
      reservedNames.add(filename);
    }
    nextSuffix.set(name, Math.max(2, suffix));

    const encodedName = encoder.encode(filename);
    if (!encodedName.length || encodedName.length > 0xffff) throw new RangeError("Invalid ZIP filename length");
    const localOffset = centralOffset;
    centralOffset += 30 + encodedName.length + bytes.length;
    centralLength += 46 + encodedName.length;
    return { encodedName, bytes, localOffset };
  });
  const endOffset = centralOffset + centralLength;
  if (endOffset >= 0xffffffff) throw new RangeError("ZIP64 is required for this archive");

  const archive = new Uint8Array(endOffset + 22);
  const view = new DataView(archive.buffer);
  const write16 = (offset: number, value: number) => view.setUint16(offset, value, true);
  const write32 = (offset: number, value: number) => view.setUint32(offset, value, true);

  const writeEntryFields = (offset: number, crc: number, size: number, nameLength: number) => {
    write16(offset, 20); // Version needed to extract.
    write16(offset + 2, 1 << 11); // UTF-8 filenames.
    write16(offset + 8, 0x21); // DOS date, 1980-01-01.
    write32(offset + 10, crc);
    write32(offset + 14, size);
    write32(offset + 18, size);
    write16(offset + 22, nameLength);
  };

  let central = centralOffset;
  for (const { encodedName, bytes, localOffset } of records) {
    const crc = crc32(bytes);
    write32(localOffset, localHeader);
    writeEntryFields(localOffset + 4, crc, bytes.length, encodedName.length);
    archive.set(encodedName, localOffset + 30);
    archive.set(bytes, localOffset + 30 + encodedName.length);

    write32(central, centralHeader);
    write16(central + 4, 20); // Version made by.
    writeEntryFields(central + 6, crc, bytes.length, encodedName.length);
    write32(central + 42, localOffset);
    archive.set(encodedName, central + 46);
    central += 46 + encodedName.length;
  }

  write32(endOffset, endOfDirectory);
  write16(endOffset + 8, records.length);
  write16(endOffset + 10, records.length);
  write32(endOffset + 12, centralLength);
  write32(endOffset + 16, centralOffset);
  return archive;
};

const zipDocumentTypes: Record<string, P7mZipContent> = {
  "word/": { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" },
  "xl/": { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" },
  "ppt/": { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", ext: "pptx" },
};

type P7mZipContent = { type: string; ext: string };
const odtMimeType = "application/vnd.oasis.opendocument.text";

export const detectZipContent = (bytes: Uint8Array): P7mZipContent | undefined => {
  if (bytes.length < 4) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const read16 = (offset: number) => view.getUint16(offset, true);
  const read32 = (offset: number) => view.getUint32(offset, true);
  if (read32(0) !== localHeader) return undefined;
  const decoder = new TextDecoder();
  const filenameType = (filename: string) => {
    const directory = filename.indexOf("/");
    return directory >= 0 ? zipDocumentTypes[filename.slice(0, directory + 1)] : undefined;
  };

  for (let offset = 0; offset + 30 <= bytes.length && read32(offset) === localHeader; ) {
    const flags = read16(offset + 6);
    const size = read32(offset + 18);
    const nameStart = offset + 30;
    const nameEnd = nameStart + read16(offset + 26);
    const start = nameEnd + read16(offset + 28);
    if (start > bytes.length) break;

    const filename = decoder.decode(bytes.subarray(nameStart, nameEnd));
    const type = filenameType(filename);
    if (type) return type;
    if (
      filename === "mimetype" &&
      read16(offset + 8) === 0 &&
      size === odtMimeType.length &&
      start + size <= bytes.length &&
      decoder.decode(bytes.subarray(start, start + size)) === odtMimeType
    ) {
      return { type: odtMimeType, ext: "odt" };
    }
    if (flags & 8) {
      // A data descriptor follows this entry. Its size may only be in the central directory.
      for (let end = bytes.length - 22; end >= Math.max(0, bytes.length - 22 - 0xffff); end--) {
        if (read32(end) !== endOfDirectory || end + 22 + read16(end + 20) !== bytes.length) continue;
        for (let central = read32(end + 16); central + 46 <= end && read32(central) === centralHeader; ) {
          const start = central + 46;
          const finish = start + read16(central + 28);
          if (finish > end) break;
          const type = filenameType(decoder.decode(bytes.subarray(start, finish)));
          if (type) return type;
          central = finish + read16(central + 30) + read16(central + 32);
        }
        break;
      }
      break;
    }
    offset = start + size;
  }

  return { type: "application/zip", ext: "zip" };
};
