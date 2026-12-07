import type { Copy } from "../i18n";
import { extractedName, formatFileSize } from "../lib/p7m";
import { createZip } from "../lib/zip";
import { createP7mClient, type P7mDocument } from "./worker-client";
import { formatXml, parseFatturaPa } from "./xml-preview";

type PageCopy = { copy: Copy; locale: string };
type LaunchQueueWindow = Window & {
  launchQueue?: {
    setConsumer(consumer: (params: { files: Array<{ getFile(): Promise<File> }> }) => void): void;
  };
};

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = "") {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function appendFields(list: HTMLElement, fields: Array<[string, string | undefined]>) {
  for (const [label, value] of fields) {
    if (!value) continue;
    const field = node("div");
    field.append(node("dt", label), node("dd", value));
    list.append(field);
  }
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = node("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function button(label: string) {
  const control = node("button", label);
  control.type = "button";
  return control;
}

function dateText(date: Date | undefined, formatter: Intl.DateTimeFormat) {
  return date && Number.isFinite(date.getTime()) ? formatter.format(date) : "";
}

function renderCertificates(
  card: HTMLElement,
  { certificates, caCertificates, layers }: P7mDocument,
  { copy, locale }: PageCopy,
  documentDate: Intl.DateTimeFormat,
) {
  const certificateDate = new Intl.DateTimeFormat(locale);
  const signerName = ({ name }: P7mDocument["certificates"][number]) => name || copy.signerUnknown;
  card.querySelector(".signer-count")!.textContent = String(certificates.length);
  card
    .querySelector(".signers")!
    .append(
      ...(certificates.length
        ? certificates.map((certificate) => node("p", signerName(certificate)))
        : [node("p", copy.noCertificate)]),
    );
  card.querySelector(".certificate-validity")!.append(
    ...(certificates.length
      ? certificates.map(({ notBefore, notAfter }) => {
          const from = dateText(notBefore, certificateDate);
          const to = dateText(notAfter, certificateDate);
          return node("p", from && to ? `${from}–${to}` : copy.unavailable);
        })
      : [node("p", copy.unavailable)]),
  );

  const withDetails = certificates.filter(({ issuer, signingTime }) => issuer || signingTime);
  if (layers <= 1 && !caCertificates.length && !withDetails.length) return;
  const details = node("details", "", "certificate-details");
  details.append(node("summary", copy.certificateDetails));
  const envelope = node("dl");
  appendFields(envelope, [
    [copy.envelopeLayerLabel, layers > 1 ? String(layers) : undefined],
    [copy.caCertificatesLabel, caCertificates.length ? caCertificates.map(signerName).join(", ") : undefined],
  ]);
  if (envelope.childElementCount) details.append(envelope);
  for (const certificate of withDetails) {
    const fields = node("dl");
    appendFields(fields, [
      [copy.issuerLabel, certificate.issuer],
      [copy.signingTimeLabel, dateText(certificate.signingTime, documentDate)],
    ]);
    if (certificates.length > 1) details.append(node("p", signerName(certificate)));
    details.append(fields);
  }
  card.querySelector(".legal-note")!.before(details);
}

function renderXml(preview: HTMLElement, raw: string, copy: Copy) {
  const code = node("pre");
  const toolbar = node("div", "", "xml-toolbar");
  const toggle = button(copy.formatXml);
  const copyButton = button(copy.copyXml);
  const feedback = node("span");
  feedback.setAttribute("role", "status");
  let formatted = !/[\r\n]/.test(raw);
  let formattedXml: string | undefined;
  let feedbackTimer: number | undefined;
  function showXml() {
    if (formatted) formattedXml ??= formatXml(raw);
    code.textContent = formatted ? (formattedXml ?? raw) : raw;
    toggle.textContent = formatted ? copy.rawXml : copy.formatXml;
  }
  showXml();
  toggle.addEventListener("click", () => {
    formatted = !formatted;
    showXml();
  });
  copyButton.addEventListener("click", async () => {
    window.clearTimeout(feedbackTimer);
    try {
      await navigator.clipboard.writeText(raw);
      feedback.textContent = copy.copied;
    } catch {
      feedback.textContent = copy.unavailable;
    }
    feedbackTimer = window.setTimeout(() => {
      feedback.textContent = "";
    }, 2000);
  });
  toolbar.append(toggle, copyButton, feedback);

  const invoice = parseFatturaPa(raw);
  if (invoice) {
    const summary = node("section", "", "invoice-summary");
    const [supplier, customer, number, date, total] = copy.invoiceFields;
    const parties = node("dl");
    appendFields(parties, [
      [supplier, invoice.supplier],
      [customer, invoice.customer],
    ]);
    summary.append(node("h2", copy.invoiceSummary), parties);
    for (const fields of invoice.documents) {
      const documentFields = node("dl");
      appendFields(documentFields, [
        [number, fields.number],
        [date, fields.date],
        [total, fields.total],
      ]);
      if (documentFields.childElementCount) summary.append(documentFields);
    }
    if (invoice.attachments.length) {
      const attachments = node("ul");
      for (const attachment of invoice.attachments) {
        const item = node("li");
        const download = button(copy.downloadAttachment);
        download.setAttribute("aria-label", `${copy.downloadAttachment} ${attachment.name}`);
        const feedback = node("span");
        feedback.setAttribute("role", "status");
        download.addEventListener("click", () => {
          try {
            const name = attachment.name.split(/[\\/]/).at(-1) || attachment.name;
            downloadBlob(new Blob([attachment.decode()], { type: "application/octet-stream" }), name);
            feedback.textContent = "";
          } catch {
            feedback.textContent = copy.unavailable;
          }
        });
        item.append(
          node("span", attachment.format ? `${attachment.name} (${attachment.format})` : attachment.name),
          download,
          feedback,
        );
        attachments.append(item);
      }
      summary.append(node("h3", copy.attachmentsLabel), attachments);
    }
    preview.append(summary);
  }
  preview.append(toolbar, code);
}

const rasterTypes = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const textTypes = new Set(["text/plain", "application/json", "text/html", "image/svg+xml", "application/rtf"]);

function renderPreview(
  preview: HTMLElement,
  contentType: string,
  bytes: Uint8Array,
  url: string,
  name: string,
  copy: Copy,
) {
  const title = copy.preview.replace("{name}", name);
  if (contentType === "application/pdf") {
    preview.classList.add("pdf-preview");
    const frame = node("iframe");
    frame.src = url;
    frame.title = title;
    const fallback = node("div", "", "mobile-pdf-fallback");
    const link = node("a", copy.openPdf, "open-pdf");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener";
    fallback.append(node("p", copy.mobilePdfNote), link);
    preview.append(fallback, frame);
  } else if (rasterTypes.has(contentType)) {
    const image = node("img");
    image.src = url;
    image.alt = title;
    preview.append(image);
  } else if (contentType === "application/xml") {
    preview.classList.add("text-preview");
    renderXml(preview, new TextDecoder().decode(bytes), copy);
  } else if (textTypes.has(contentType)) {
    preview.classList.add("text-preview");
    preview.append(node("pre", new TextDecoder().decode(bytes)));
  } else {
    preview.append(node("p", copy.noPreview, "no-preview"));
  }
}

function prepareHeader() {
  const menus = document.querySelectorAll<HTMLDetailsElement>(".language-menu, .release-menu");
  for (const menu of menus) {
    menu.addEventListener("toggle", () => {
      if (!menu.open) return;
      for (const other of menus) if (other !== menu) other.open = false;
    });
  }
  document.addEventListener("click", (event) => {
    for (const menu of menus) if (!menu.contains(event.target as Node)) menu.open = false;
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    for (const menu of menus) {
      if (!menu.open) continue;
      menu.open = false;
      menu.querySelector("summary")?.focus();
    }
  });
  document.querySelector(".theme-toggle")?.addEventListener("click", () => {
    const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  });
}

export function initReader() {
  const page = JSON.parse(document.querySelector("#page-copy")!.textContent!) as PageCopy;
  const { copy, locale } = page;
  const input = document.querySelector<HTMLInputElement>("#file")!;
  const dropZone = document.querySelector<HTMLElement>("#drop-zone")!;
  const overlay = document.querySelector<HTMLElement>(".drop-overlay")!;
  const status = document.querySelector<HTMLElement>("#status")!;
  const results = document.querySelector<HTMLElement>("#results")!;
  const template = document.querySelector<HTMLTemplateElement>("#result-template")!;
  const demo = document.querySelector<HTMLButtonElement>(".demo-file")!;
  const batchBar = document.querySelector<HTMLElement>(".batch-bar")!;
  const downloadAll = batchBar.querySelector("button")!;
  const batchFeedback = batchBar.querySelector("span")!;
  const client = createP7mClient();
  const documents = new Map<HTMLElement, { name: string; bytes: Uint8Array; url: string }>();
  const documentDate = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  let sessionId = 0;
  let dragDepth = 0;

  const track = (event: "opened" | "failed") => {
    if (navigator.onLine) navigator.sendBeacon?.(`/metrics/${event}`);
  };

  function setStatus(message = "", state: "loading" | "error" = "error") {
    status.textContent = message;
    if (message) status.dataset.state = state;
    else delete status.dataset.state;
  }

  function updateWorkspace() {
    dropZone.hidden = documents.size > 0 || status.dataset.state === "loading";
    batchBar.hidden = documents.size < 2;
    batchFeedback.textContent = "";
    downloadAll.textContent = copy.downloadAll.replace("{count}", String(documents.size));
  }

  function startSession(count: number) {
    sessionId++;
    client.cancel();
    for (const { url } of documents.values()) URL.revokeObjectURL(url);
    documents.clear();
    results.replaceChildren();
    setStatus((count === 1 ? copy.opening : copy.openingMany).replace("{count}", String(count)), "loading");
    updateWorkspace();
    return sessionId;
  }

  function renderFile(file: File, document: P7mDocument) {
    const { content, pdfMetadata } = document;
    const bytes = new Uint8Array(document.bytes);
    const name = extractedName(file.name, content.ext);
    const card = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
    card.querySelector(".filename")!.textContent = name;
    card.querySelector(".file-summary")!.textContent =
      `${copy.container} · ${content.ext.toUpperCase()} · ${formatFileSize(file.size, locale)} · ${copy.signerCountLabel}: ${document.certificates.length}`;
    appendFields(card.querySelector(".file-properties")!, [
      [copy.properties[0], file.lastModified ? documentDate.format(file.lastModified) : ""],
      [copy.properties[1], pdfMetadata?.author],
      [copy.properties[2], dateText(pdfMetadata?.created, documentDate)],
      [copy.properties[3], dateText(pdfMetadata?.modified, documentDate)],
      [copy.properties[4], pdfMetadata?.creator],
      [copy.properties[5], pdfMetadata?.producer],
      [copy.properties[6], pdfMetadata?.dimensions],
    ]);
    renderCertificates(card, document, page, documentDate);

    // HTML and SVG are only eligible for a plain-text preview and a binary download.
    const downloadableType =
      rasterTypes.has(content.type) || content.type === "application/pdf" ? content.type : "application/octet-stream";
    const url = URL.createObjectURL(new Blob([document.bytes], { type: downloadableType }));
    try {
      renderPreview(card.querySelector(".preview")!, content.type, bytes, url, name, copy);
      const download = card.querySelector<HTMLAnchorElement>(".download")!;
      download.href = url;
      download.download = name;
      documents.set(card, { name, bytes, url });
      results.append(card);
      updateWorkspace();
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  }

  const fileErrors = new Map([
    ["P7M_EXTENSION", copy.extension],
    ["P7M_EMPTY", copy.empty],
    ["P7M_ENCRYPTED_NOT_SUPPORTED", copy.encrypted],
    ["P7M_TIMEOUT", copy.timeoutError],
    ["P7M_NO_EMBEDDED_DOCUMENT", copy.noDocument],
    ["P7M_TOO_MANY_NESTED_SIGNATURES", copy.nestedSignatures],
  ]);

  async function openFiles(files: File[], session = startSession(files.length)) {
    let failures = 0;
    for (const file of files) {
      if (session !== sessionId) return;
      try {
        if (!file.name.toLowerCase().endsWith(".p7m")) throw new Error("P7M_EXTENSION");
        if (!file.size) throw new Error("P7M_EMPTY");
        const document = await client.read(file);
        if (session !== sessionId) return;
        renderFile(file, document);
        track("opened");
      } catch (error) {
        if (session !== sessionId) return;
        failures++;
        track("failed");
        const message = fileErrors.get(error instanceof Error ? error.message : "") ?? copy.invalid;
        results.append(node("p", `${file.name}: ${message}`, "file-error"));
      }
    }
    if (session !== sessionId) return;
    setStatus(failures ? (failures === 1 ? copy.failed : copy.failedMany).replace("{count}", String(failures)) : "");
    updateWorkspace();
  }

  input.addEventListener("change", () => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (files.length) void openFiles(files);
  });
  demo.addEventListener("click", async () => {
    const session = startSession(1);
    try {
      const response = await fetch(new URL("../../samples/comune-ceva.pdf.p7m", import.meta.url));
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      if (session === sessionId)
        await openFiles(
          [
            new File([blob], "comune-ceva.pdf.p7m", {
              type: "application/pkcs7-mime",
              lastModified: 0,
            }),
          ],
          session,
        );
    } catch {
      if (session !== sessionId) return;
      setStatus(copy.demoError);
      updateWorkspace();
    }
  });
  results.addEventListener("click", (event) => {
    const card = (event.target as Element).closest(".clear")?.closest<HTMLElement>(".result");
    const document = card && documents.get(card);
    if (!card || !document) return;
    URL.revokeObjectURL(document.url);
    documents.delete(card);
    card.remove();
    if (!documents.size && status.dataset.state !== "loading") {
      results.replaceChildren();
      setStatus();
    }
    updateWorkspace();
    const nextClose = results.querySelector<HTMLButtonElement>(".clear");
    (nextClose ?? (dropZone.hidden ? undefined : input))?.focus();
  });
  downloadAll.addEventListener("click", () => {
    if (documents.size < 2) return;
    try {
      const zip = createZip([...documents.values()]);
      downloadBlob(new Blob([zip.buffer as ArrayBuffer], { type: "application/zip" }), "p7m-extracted.zip");
    } catch {
      batchFeedback.textContent = copy.unavailable;
    }
  });

  const draggingFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
  function resetDrag() {
    dragDepth = 0;
    overlay.hidden = true;
  }
  window.addEventListener("dragenter", (event) => {
    if (!draggingFiles(event)) return;
    event.preventDefault();
    dragDepth++;
    overlay.hidden = false;
  });
  window.addEventListener("dragover", (event) => {
    if (!draggingFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    overlay.hidden = false;
  });
  window.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) resetDrag();
  });
  window.addEventListener("drop", (event) => {
    resetDrag();
    if (!draggingFiles(event)) return;
    event.preventDefault();
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length) void openFiles(files);
  });
  window.addEventListener("paste", (event) => {
    const files = Array.from(event.clipboardData?.files ?? []).filter(({ name }) => /\.p7m$/i.test(name));
    if (!files.length) return;
    event.preventDefault();
    void openFiles(files);
  });

  prepareHeader();
  const pageUrl = new URL(location.href);
  if (pageUrl.searchParams.get("share-needs-sw") === "1") {
    setStatus(copy.shareNeedsSw);
    pageUrl.searchParams.delete("share-needs-sw");
    history.replaceState(history.state, "", pageUrl);
  }

  (window as LaunchQueueWindow).launchQueue?.setConsumer(async ({ files }) => {
    if (!files.length) return;
    const session = startSession(files.length);
    try {
      const selected = await Promise.all(files.map((handle) => handle.getFile()));
      if (session === sessionId) await openFiles(selected, session);
    } catch {
      if (session !== sessionId) return;
      setStatus(copy.invalid);
      updateWorkspace();
    }
  });

  if ("serviceWorker" in navigator) {
    const sharedP7mToken = new URLSearchParams(location.hash.slice(1)).get("shared-p7m");
    navigator.serviceWorker.addEventListener("message", ({ data }) => {
      if (data?.type === "shared-p7m" && sessionId === 0) {
        void openFiles([new File([data.bytes], data.name, { type: data.mime })]);
      }
    });
    async function registerServiceWorker() {
      try {
        const registration = await navigator.serviceWorker.register("/service-worker.js");
        await navigator.serviceWorker.ready;
        if (sharedP7mToken) {
          (navigator.serviceWorker.controller || registration.active)?.postMessage({
            type: "take-shared-p7m",
            token: sharedP7mToken,
          });
          const url = new URL(location.href);
          url.hash = "";
          history.replaceState(history.state, "", url);
        }
      } catch {
        if (sharedP7mToken && sessionId === 0) setStatus(copy.shareNeedsSw);
      }
    }
    if (document.readyState === "complete") void registerServiceWorker();
    else window.addEventListener("load", registerServiceWorker, { once: true });
  }
}
