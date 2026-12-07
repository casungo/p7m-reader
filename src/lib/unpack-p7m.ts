import forge from "node-forge";
import type { P7mCertificate } from "./p7m";

const { asn1, pki, pkcs7, util } = forge;
const utf8 = new TextDecoder("utf-8", { fatal: true });

type SignedData = forge.pkcs7.PkcsSignedData & {
  rawCapture?: { content?: forge.asn1.Asn1; signerInfos?: forge.asn1.Asn1[] };
};

type Envelope = { kind: "signed"; message: SignedData } | { kind: "encrypted" };

const children = (node?: forge.asn1.Asn1) => (Array.isArray(node?.value) ? node.value : []);

const readOctets = (node: forge.asn1.Asn1): string =>
  typeof node.value === "string" ? node.value : node.value.map(readOctets).join("");

const parseEnvelope = (bytes: Uint8Array): Envelope | undefined => {
  let der: string | forge.util.ByteBuffer;
  if (bytes[0] === 0x30) {
    der = util.createBuffer(bytes.slice().buffer);
  } else {
    const prefix = new TextDecoder().decode(bytes.subarray(0, 64)).trimStart();
    if (prefix && !/^(?:M|-----BEGIN)/.test(prefix)) return undefined;
    const text = new TextDecoder().decode(bytes).trim();
    const pem = text.match(/^-----BEGIN (PKCS7|CMS)-----([\s\S]*?)-----END \1-----$/);
    const base64 = (pem?.[2] ?? text).replace(/\s/g, "");
    if (!/^M[A-Za-z0-9+/]*={0,2}$/.test(base64)) return undefined;
    der = atob(base64);
  }

  const root = asn1.fromDer(der);
  const [type, content] = children(root);
  if (
    root.tagClass !== asn1.Class.UNIVERSAL ||
    root.type !== asn1.Type.SEQUENCE ||
    type?.type !== asn1.Type.OID ||
    typeof type.value !== "string" ||
    content?.tagClass !== asn1.Class.CONTEXT_SPECIFIC ||
    content.type !== 0 ||
    !children(content).length
  )
    return undefined;

  const oid = asn1.derToOid(type.value);
  if (oid === pki.oids.envelopedData || oid === pki.oids.encryptedData) return { kind: "encrypted" };
  if (oid !== pki.oids.signedData) return undefined;
  return { kind: "signed", message: pkcs7.messageFromAsn1(root) as SignedData };
};

const distinguishedName = ({ attributes }: forge.pki.Certificate["subject"]) => {
  for (const shortName of ["CN", "O"]) {
    const field = attributes.find((entry) => entry.shortName === shortName);
    const value = field?.value;
    if (typeof value !== "string" || !value) continue;
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Forge may return the raw bytes of an ASN.1 UTF8String.
    if (Number(field.valueTagClass) === asn1.Type.UTF8 && !/[^\x00-\xff]/.test(value)) {
      try {
        return utf8.decode(Uint8Array.from(value, (character) => character.charCodeAt(0)));
      } catch {
        // Preserve the original value if it is already decoded.
      }
    }
    return value;
  }
};

const signingTime = (attributes?: forge.asn1.Asn1) => {
  if (attributes?.tagClass !== asn1.Class.CONTEXT_SPECIFIC || attributes.type !== 0) return undefined;
  for (const attribute of children(attributes)) {
    const [oid, values] = children(attribute);
    if (typeof oid?.value !== "string" || asn1.derToOid(oid.value) !== pki.oids.signingTime) continue;
    const [time] = children(values);
    if (typeof time?.value !== "string") continue;
    const date =
      time.type === asn1.Type.UTCTIME
        ? asn1.utcTimeToDate(time.value)
        : time.type === asn1.Type.GENERALIZEDTIME
          ? asn1.generalizedTimeToDate(time.value)
          : undefined;
    if (date && Number.isFinite(date.getTime())) return date;
  }
};

const certificateKey = (issuerHash: string, serial: string) => `${issuerHash}:${serial.replace(/^(?:00)+/, "")}`;

const readCertificates = (
  message: SignedData,
  layer: number,
  certificates: P7mCertificate[],
  caCertificates: P7mCertificate[],
) => {
  const signers = new Map<string, Date | undefined>();
  for (const signerInfo of message.rawCapture?.signerInfos ?? []) {
    const [, identifier, , attributes] = children(signerInfo);
    const [issuer, serial] = children(identifier);
    if (!issuer || typeof serial?.value !== "string") continue;
    const issuerHash = forge.md.sha1.create().update(asn1.toDer(issuer).getBytes()).digest().toHex();
    const key = certificateKey(issuerHash, util.bytesToHex(serial.value));
    const time = signingTime(attributes);
    if (time || !signers.has(key)) signers.set(key, time);
  }

  for (const certificate of message.certificates) {
    const key = certificateKey(certificate.issuer.hash, certificate.serialNumber);
    const entry: P7mCertificate = {
      name: distinguishedName(certificate.subject) ?? "",
      issuer: distinguishedName(certificate.issuer),
      notBefore: certificate.validity.notBefore,
      notAfter: certificate.validity.notAfter,
      layer,
    };
    if (signers.has(key)) {
      const time = signers.get(key);
      if (time) entry.signingTime = time;
      certificates.push(entry);
    } else {
      const constraints = certificate.getExtension({ name: "basicConstraints" }) as { cA?: boolean } | null;
      if (constraints?.cA) caCertificates.push(entry);
    }
  }
};

export const unpackP7m = (inputBytes: Uint8Array) => {
  let envelope = parseEnvelope(inputBytes);
  if (!envelope) throw new Error("P7M_READ_ERROR");
  const certificates: P7mCertificate[] = [];
  const caCertificates: P7mCertificate[] = [];

  for (let layer = 1; layer <= 5; layer++) {
    if (envelope.kind === "encrypted") throw new Error("P7M_ENCRYPTED_NOT_SUPPORTED");
    const { message } = envelope;
    readCertificates(message, layer, certificates, caCertificates);

    const rawContent = message.rawCapture?.content;
    const content = rawContent
      ? readOctets(rawContent)
      : typeof message.content === "string"
        ? message.content
        : message.content?.getBytes();
    if (content === undefined) throw new Error("P7M_NO_EMBEDDED_DOCUMENT");
    const bytes = Uint8Array.from(content, (character) => character.charCodeAt(0));

    let next: Envelope | undefined;
    try {
      next = parseEnvelope(bytes);
    } catch {
      // Ordinary embedded files need not contain valid ASN.1 or Base64.
    }
    if (!next) return { bytes, certificates, caCertificates, layers: layer };
    envelope = next;
  }

  throw new Error("P7M_TOO_MANY_NESTED_SIGNATURES");
};
