// Treat quoted attributes, comments, CDATA and processing instructions as opaque.
const xmlToken =
  /<!--.*?-->|<!\[CDATA\[.*?\]\]>|<\?.*?\?>|<\/?(?![!?])[^<>"'\s]+(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+/gsy;

export function formatXml(raw: string): string {
  const tokens: Array<{ source: string; end?: number; preserve?: boolean }> = [];
  const elements: Array<{ name: string; index: number }> = [];
  const scanner = new RegExp(xmlToken);
  let offset = 0;
  for (let match = scanner.exec(raw); match; match = scanner.exec(raw)) {
    const [source] = match;
    offset += source.length;
    const element = elements.at(-1);
    const tag = /^<(\/?)([^!?\s/>]+)/.exec(source);
    if (tag?.[1]) {
      if (element?.name !== tag[2]) return raw;
      tokens[element.index].end = tokens.length;
      elements.pop();
    } else if (tag && !source.endsWith("/>")) {
      elements.push({ name: tag[2], index: tokens.length });
    } else if (element && (!source.startsWith("<") || source.startsWith("<![CDATA["))) {
      // Preserve mixed content, including whitespace-only text and CDATA.
      tokens[element.index].preserve = true;
    }
    tokens.push({ source, preserve: /\sxml:space\s*=/.test(source) });
  }
  // Leave unsupported markup (including DTDs) and unbalanced inputs untouched.
  if (offset !== raw.length || elements.length) return raw;

  const lines: string[] = [];
  let depth = 0;
  for (let index = 0; index < tokens.length; index++) {
    const { source, end, preserve } = tokens[index];
    if (source.startsWith("</")) depth--;
    if (end !== undefined && (preserve || end === index + 1)) {
      const original = tokens
        .slice(index, end + 1)
        .map((token) => token.source)
        .join("");
      lines.push("  ".repeat(depth) + original);
      index = end;
    } else {
      lines.push("  ".repeat(depth) + source);
      if (end !== undefined) depth++;
    }
  }
  return lines.join("\n");
}

function children(parent: Element | undefined, name: string) {
  return Array.from(parent?.children ?? []).filter((element) => element.localName === name);
}

function child(parent: Element | undefined, name: string) {
  return children(parent, name)[0];
}

function value(parent: Element | undefined, name: string) {
  return child(parent, name)?.textContent?.trim() || "";
}

function partyName(header: Element | undefined, role: string) {
  const identification = child(child(header, role), "DatiAnagrafici");
  const person = child(identification, "Anagrafica");
  return value(person, "Denominazione") || [value(person, "Nome"), value(person, "Cognome")].filter(Boolean).join(" ");
}

export function parseFatturaPa(xmlText: string) {
  if (typeof DOMParser === "undefined" || !xmlText.trimStart().startsWith("<")) return undefined;
  const xml = new DOMParser().parseFromString(xmlText, "application/xml");
  const root = xml.documentElement;
  if (root?.localName !== "FatturaElettronica" || xml.getElementsByTagNameNS("*", "parsererror").length)
    return undefined;

  const header = child(root, "FatturaElettronicaHeader");
  const bodies = children(root, "FatturaElettronicaBody");
  return {
    supplier: partyName(header, "CedentePrestatore"),
    customer: partyName(header, "CessionarioCommittente"),
    documents: bodies.map((body) => {
      const fields = child(child(body, "DatiGenerali"), "DatiGeneraliDocumento");
      return {
        number: value(fields, "Numero"),
        date: value(fields, "Data"),
        total: value(fields, "ImportoTotaleDocumento"),
      };
    }),
    attachments: bodies.flatMap((body) =>
      children(body, "Allegati").flatMap((element) => {
        const name = value(element, "NomeAttachment");
        const format = value(element, "FormatoAttachment");
        const base64 = child(element, "Attachment");
        if (!name || !base64) return [];
        return [
          {
            name,
            format,
            decode: () => Uint8Array.from(atob(base64.textContent ?? ""), (byte) => byte.charCodeAt(0)),
          },
        ];
      }),
    ),
  };
}
