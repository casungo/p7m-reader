import type { P7mCertificate, P7mContent, PdfMetadata } from "../lib/p7m";
import { detectP7mContent, readPdfMetadata } from "../lib/p7m";
import { unpackP7m } from "../lib/unpack-p7m";

export type P7mRequest = { id: number; bytes: ArrayBuffer };

export type P7mResponse =
  | {
      id: number;
      bytes: ArrayBuffer;
      certificates: P7mCertificate[];
      caCertificates: P7mCertificate[];
      layers: number;
      content: P7mContent;
      pdfMetadata: PdfMetadata | undefined;
    }
  | { id: number; error: string };

self.addEventListener("message", (event: MessageEvent<P7mRequest>) => {
  const { id, bytes: input } = event.data;
  try {
    const { bytes, certificates, caCertificates, layers } = unpackP7m(new Uint8Array(input));
    const content = detectP7mContent(bytes);
    const pdfMetadata = content.ext === "pdf" ? readPdfMetadata(bytes) : undefined;
    const response: P7mResponse = {
      id,
      bytes: bytes.buffer,
      certificates,
      caCertificates,
      layers,
      content,
      pdfMetadata,
    };
    self.postMessage(response, { transfer: [bytes.buffer] });
  } catch (error) {
    const response: P7mResponse = {
      id,
      error: error instanceof Error ? error.message : "P7M_READ_ERROR",
    };
    self.postMessage(response);
  }
});
