import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { crc32 } from "node:zlib";
import forge from "node-forge";
import { locales } from "../src/i18n.ts";
import { detectP7mContent, extractedName, formatFileSize, readPdfMetadata } from "../src/lib/p7m.ts";
import { currentRelease } from "../src/lib/release.ts";
import { unpackP7m } from "../src/lib/unpack-p7m.ts";
import { createZip } from "../src/lib/zip.ts";
import { GET as sitemap } from "../src/pages/sitemap.xml.ts";
import worker from "../src/worker.ts";

const encode = (text: string) => new TextEncoder().encode(text);

test("estrae P7M PEM e Base64 con spazi e a capo", async () => {
  const der = await readFile("test/fixtures/synthetic-xml.p7m");
  const wrapped = der
    .toString("base64")
    .match(/.{1,60}/g)!
    .join("\r\n  ");
  const expected = unpackP7m(der);
  for (const source of [
    ` \n${wrapped}\n`,
    `-----BEGIN PKCS7-----\n${wrapped}\n-----END PKCS7-----\n`,
    `\uFEFF-----BEGIN CMS-----\r\n${wrapped}\r\n-----END CMS-----`,
  ]) {
    assert.deepEqual(unpackP7m(encode(source)), expected);
  }
});

test("distingue firmatari, CA e certificati estranei e legge CN e ora di firma", () => {
  const { pki, asn1, pkcs7, util } = forge;
  const keys = pki.rsa.generateKeyPair(1024);
  const validFrom = new Date("2024-01-01T00:00:00Z");
  const validUntil = new Date("2035-01-01T00:00:00Z");
  const signedAt = new Date("2026-03-20T14:15:16Z");
  const makeCertificate = (name: string, serial: string, issuer?: forge.pki.Certificate, ca = false) => {
    const certificate = pki.createCertificate();
    certificate.publicKey = keys.publicKey;
    certificate.serialNumber = serial;
    certificate.validity.notBefore = validFrom;
    certificate.validity.notAfter = validUntil;
    certificate.setSubject([
      {
        shortName: "CN",
        value: name,
        valueTagClass: Number(asn1.Type.UTF8) as forge.asn1.Class,
      },
    ]);
    certificate.setIssuer(issuer?.subject.attributes ?? certificate.subject.attributes);
    certificate.setExtensions([{ name: "basicConstraints", cA: ca }]);
    certificate.sign(keys.privateKey, forge.md.sha256.create());
    return certificate;
  };
  const ca = makeCertificate("Autorità di prova", "01", undefined, true);
  const signer = makeCertificate("André Città", "0082", ca);
  const unlisted = makeCertificate("Altro certificato", "03", ca);
  const otherCa = makeCertificate("Altra CA", "04", undefined, true);
  const otherSigner = makeCertificate("Stesso numero, altro emittente", "0082", otherCa);

  const message = pkcs7.createSignedData();
  message.content = util.createBuffer("documento");
  for (const cert of [ca, otherSigner, signer, unlisted]) message.addCertificate(cert);
  message.addSigner({
    certificate: signer,
    key: keys.privateKey,
    digestAlgorithm: pki.oids.sha256,
    authenticatedAttributes: [
      { type: pki.oids.contentType, value: pki.oids.data },
      { type: pki.oids.messageDigest },
      { type: pki.oids.signingTime, value: signedAt.toISOString() },
    ],
  });
  const toBytes = (envelope: { toAsn1(): forge.asn1.Asn1 }) =>
    Uint8Array.from(asn1.toDer(envelope.toAsn1()).getBytes(), (character) => character.charCodeAt(0));
  message.sign();
  const result = unpackP7m(toBytes(message));
  assert.equal(new TextDecoder().decode(result.bytes), "documento");
  assert.equal(result.layers, 1);
  assert.deepEqual(result.certificates, [
    {
      name: "André Città",
      issuer: "Autorità di prova",
      notBefore: validFrom,
      notAfter: validUntil,
      signingTime: signedAt,
      layer: 1,
    },
  ]);
  assert.deepEqual(result.caCertificates, [
    {
      name: "Autorità di prova",
      issuer: "Autorità di prova",
      notBefore: validFrom,
      notAfter: validUntil,
      layer: 1,
    },
  ]);
});

test("segnala gli errori specifici di cifratura e firma detached", async () => {
  const { asn1, pkcs7 } = forge;
  const encrypted = pkcs7.createEnvelopedData();
  encrypted.content = forge.util.createBuffer("documento");
  const signed = await readFile("test/fixtures/synthetic-xml.p7m");
  const detached = asn1.fromDer(signed.toString("latin1"));
  const message = pkcs7.messageFromAsn1(detached) as forge.pkcs7.PkcsSignedData;
  encrypted.addRecipient(message.certificates[0]);
  encrypted.encrypt();
  const content = (node: forge.asn1.Asn1) => {
    assert.ok(Array.isArray(node.value));
    return node.value;
  };
  const signedData = content(content(content(detached)[1])[0]);
  content(signedData[2]).pop(); // Leave only the encapsulated content type.
  const toBytes = (envelope: forge.asn1.Asn1) =>
    Uint8Array.from(asn1.toDer(envelope).getBytes(), (character) => character.charCodeAt(0));
  assert.throws(() => unpackP7m(toBytes(encrypted.toAsn1())), { message: "P7M_ENCRYPTED_NOT_SUPPORTED" });
  assert.throws(() => unpackP7m(toBytes(detached)), { message: "P7M_NO_EMBEDDED_DOCUMENT" });
});

test("estrae i PDF P7M reali", async () => {
  for (const fixture of ["samples/comune-ceva.pdf.p7m", "samples/ispra-atto-aggiuntivo.p7m"]) {
    const { bytes, certificates } = unpackP7m(new Uint8Array(await readFile(fixture)));
    assert.equal(detectP7mContent(bytes).type, "application/pdf");
    assert.ok(certificates.length > 0);
  }
});

test("riconosce contenuti comuni e conserva i nomi", () => {
  assert.equal(detectP7mContent(new TextEncoder().encode('<?xml version="1.0"?>')).ext, "xml");
  assert.equal(detectP7mContent(new TextEncoder().encode("%PDF-1.7")).ext, "pdf");
  assert.equal(extractedName("atto.pdf.p7m", "pdf"), "atto.pdf");
  assert.equal(extractedName("atto.p7m.p7m", "xml"), "atto.xml");
});

test("verifica le fixture sintetiche per MIME, nome, annidamento e limite", async () => {
  const cases = [
    ["synthetic-xml.p7m", "application/xml", "xml"],
    ["synthetic-png.p7m", "image/png", "png"],
    ["synthetic-jpeg.p7m", "image/jpeg", "jpg"],
    ["synthetic-gif.p7m", "image/gif", "gif"],
    ["synthetic-binary.p7m", "application/octet-stream", "bin"],
  ] as const;

  for (const [name, type, ext] of cases) {
    const { bytes, certificates } = unpackP7m(new Uint8Array(await readFile(`test/fixtures/${name}`)));
    assert.equal(detectP7mContent(bytes).type, type);
    assert.equal(extractedName(`document.${ext}.p7m`, ext), `document.${ext}`);
    assert.equal(certificates.length, 1);
  }

  const nested = unpackP7m(new Uint8Array(await readFile("test/fixtures/synthetic-nested-2.p7m")));
  assert.equal(detectP7mContent(nested.bytes).ext, "xml");
  assert.equal(nested.certificates.length, 2);
  assert.equal(nested.layers, 2);
  assert.deepEqual(
    nested.certificates.map(({ layer }) => layer),
    [1, 2],
  );

  const invalid = new Uint8Array(await readFile("test/fixtures/synthetic-invalid.p7m"));
  const tooDeep = new Uint8Array(await readFile("test/fixtures/synthetic-depth-6.p7m"));
  assert.throws(() => unpackP7m(invalid));
  assert.throws(() => unpackP7m(tooDeep), { message: "P7M_TOO_MANY_NESTED_SIGNATURES" });
});

test("riconosce HTML, SVG, WebP, TIFF, RTF, JSON e testo UTF-8", () => {
  const cases: Array<[Uint8Array, string, string]> = [
    [encode("  <!DOCTYPE HTML><title>test</title>"), "text/html", "html"],
    [encode("<!-- test --><html lang='it'>"), "text/html", "html"],
    [encode('<?xml version="1.0"?><svg/>'), "image/svg+xml", "svg"],
    [encode("<record/>"), "application/xml", "xml"],
    [encode("RIFF\x12\0\0\0WEBP"), "image/webp", "webp"],
    [encode("II*\0"), "image/tiff", "tiff"],
    [encode("MM\0*"), "image/tiff", "tiff"],
    [encode("{\\rtf1 Test}"), "application/rtf", "rtf"],
    [encode('  {"chiave": 2}'), "application/json", "json"],
    [encode("[1, 2, 3]"), "application/json", "json"],
    [encode("[riferimento]"), "text/plain", "txt"],
    [encode("Città di Roma\n"), "text/plain", "txt"],
    [encode("è".padStart(65536, "a")), "text/plain", "txt"],
    [encode("test\0test"), "application/octet-stream", "bin"],
    [encode("\u0001\u0002abc"), "application/octet-stream", "bin"],
    [Uint8Array.of(0xff, 0x20, 0x61), "application/octet-stream", "bin"],
  ];
  for (const [bytes, type, ext] of cases) assert.deepEqual(detectP7mContent(bytes), { type, ext });
});

test("riconosce ZIP, DOCX, XLSX, PPTX e ODT dalle entry locali", () => {
  const cases = [
    ["test.txt", "test", "zip"],
    ["word/document.xml", "<test/>", "docx"],
    ["xl/workbook.xml", "<test/>", "xlsx"],
    ["ppt/presentation.xml", "<test/>", "pptx"],
    ["mimetype", "application/vnd.oasis.opendocument.text", "odt"],
  ];
  for (const [name, content, extension] of cases) {
    const zip = createZip([
      { name: "inizio", bytes: encode("") },
      { name, bytes: encode(content) },
    ]);
    assert.equal(detectP7mContent(zip).ext, extension);
    assert.equal(detectP7mContent(zip.subarray(0, 4)).ext, "zip");
  }
});

test("scrive uno ZIP store con CRC-32, nomi UTF-8 univoci e directory centrale", () => {
  const names = ["doc.pdf", "doc (2).pdf", "doc (3).pdf", "città.pdf"];
  const inputNames = ["doc.pdf", "doc.pdf", "doc.pdf", "città.pdf"];
  const entries = inputNames.map((name, index) => ({ name, bytes: encode(`documento ${index}`) }));
  const zip = Buffer.from(createZip(entries));
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  assert.equal(zip.readUInt16LE(end + 10), entries.length);
  const centralOffset = zip.readUInt32LE(end + 16);
  assert.equal(centralOffset + zip.readUInt32LE(end + 12), end);

  let local = 0;
  let central = centralOffset;
  for (const [index, name] of names.entries()) {
    assert.equal(zip.readUInt32LE(local), 0x04034b50);
    assert.equal(zip.readUInt16LE(local + 6), 1 << 11);
    assert.equal(zip.readUInt16LE(local + 8), 0);
    const size = zip.readUInt32LE(local + 18);
    const nameLength = zip.readUInt16LE(local + 26);
    assert.equal(zip.toString("utf8", local + 30, local + 30 + nameLength), name);
    const start = local + 30 + nameLength + zip.readUInt16LE(local + 28);
    const extracted = zip.subarray(start, start + size);
    assert.deepEqual(extracted, Buffer.from(entries[index].bytes));
    assert.equal(zip.readUInt32LE(local + 14), crc32(extracted));

    assert.equal(zip.readUInt32LE(central), 0x02014b50);
    assert.equal(zip.readUInt16LE(central + 8), 1 << 11);
    assert.equal(zip.readUInt32LE(central + 16), crc32(extracted));
    assert.equal(zip.readUInt32LE(central + 42), local);
    assert.equal(zip.toString("utf8", central + 46, central + 46 + nameLength), name);
    local = start + size;
    central += 46 + nameLength;
  }
  assert.equal(local, centralOffset);
  assert.equal(central, end);
});

test("formatta dimensione file e metadati PDF", async () => {
  assert.equal(formatFileSize(512), "512 byte");
  assert.match(formatFileSize(2048), /^2\s?kB$/);

  const { bytes } = unpackP7m(new Uint8Array(await readFile("samples/ispra-atto-aggiuntivo.p7m")));
  const metadata = readPdfMetadata(bytes);
  assert.equal(metadata.author, "giovanni.reina");
  assert.equal(metadata.dimensions, "210 × 297 mm");
  assert.ok(metadata.created);

  const nested = unpackP7m(new Uint8Array(await readFile("samples/comune-ceva.pdf.p7m")));
  assert.equal(readPdfMetadata(nested.bytes).creator, "Microsoft Office Word");
});

test("rifiuta dati che non sono P7M", () => {
  assert.throws(() => unpackP7m(new Uint8Array([1, 2, 3])));
});

test("legge metadati PDF nei limiti previsti, stringhe esadecimali e fusi orari", () => {
  const pdf = encode(
    [
      "%PDF-1.7 /MediaBox [0 0 595 842] /Author (Testa)",
      " ".repeat(300 * 1024),
      "/Producer (Fuori finestra)",
      " ".repeat(600 * 1024),
      "/Author <FEFF004300690074007400E0> /Creator <54657374>",
      String.raw`/Producer (\103odice\040\(PDF\))`,
      "/CreationDate (D:20260102103000+02'30') /ModDate (D:20260102103000-03'15')",
      "%%EOF",
    ].join("\n"),
  );
  assert.deepEqual(readPdfMetadata(pdf), {
    author: "Città",
    creator: "Test",
    producer: "Codice (PDF)",
    created: new Date("2026-01-02T08:00:00Z"),
    modified: new Date("2026-01-02T13:45:00Z"),
    dimensions: "210 × 297 mm",
  });
  assert.equal(
    readPdfMetadata(encode("/CreationDate (D:20260102103000Z)")).created?.toISOString(),
    "2026-01-02T10:30:00.000Z",
  );
});

test("legge la release corrente e limita Novità a 14 giorni", () => {
  assert.deepEqual(currentRelease("## 1.2.3 - 2026-07-29\n\n- Prima\n- Seconda\n", "1.2.3", new Date("2026-08-01")), {
    version: "1.2.3",
    date: "29 luglio 2026",
    isNew: true,
    changes: ["Prima", "Seconda"],
  });
  assert.equal(currentRelease("## 1.2.3 - 2026-07-01\n\n- Prima\n", "1.2.3", new Date("2026-08-01")).isNew, false);
});

test("registra solo metriche anonime dalla stessa origine", async () => {
  const events: unknown[][] = [];
  const originalInfo = console.info;
  console.info = (...args) => events.push(args);
  const env = {
    ASSETS: { fetch: () => new Response("asset") },
  } as unknown as Env;

  try {
    const accepted = await worker.fetch(
      new Request("https://p7mreader.eu/metrics/opened", {
        method: "POST",
        headers: { Origin: "https://p7mreader.eu" },
      }),
      env,
    );
    assert.equal(accepted.status, 204);
    assert.deepEqual(events, [["p7m_event", "opened"]]);

    const rejected = await worker.fetch(
      new Request("https://p7mreader.eu/metrics/failed", {
        method: "POST",
        headers: { Origin: "https://example.com" },
      }),
      env,
    );
    assert.equal(rejected.status, 403);
    assert.equal(events.length, 1);
  } finally {
    console.info = originalInfo;
  }
});

test("genera le 14 route localizzate e il PWA share target", async () => {
  assert.equal(locales.length, 14);
  assert.equal(new Set(locales.map(({ path }) => path)).size, 14);
  assert.equal(locales[0].code, "en");
  assert.ok(locales.every(({ copy }) => copy.metaTitle.includes("P7M Reader")));

  const xml = await sitemap().text();
  for (const { code, path } of locales) {
    assert.match(xml, new RegExp(`hreflang="${code.replace("-", "\\-")}"`));
    assert.ok(xml.includes(`https://p7mreader.eu${path}`));
  }

  const manifest = JSON.parse(await readFile("public/manifest.webmanifest", "utf8"));
  assert.equal(manifest.share_target.params.files[0].name, "p7m");
  assert.ok(manifest.share_target.params.files[0].accept.includes(".p7m"));
});
