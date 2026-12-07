import type { P7mRequest, P7mResponse } from "../workers/p7m.worker";

const timeoutMs = 30_000;
export type P7mDocument = Exclude<P7mResponse, { error: string }>;

export function createP7mClient() {
  let worker: Worker | undefined;
  let nextId = 0;
  let pending:
    | {
        id: number;
        timer: number;
        resolve: (document: P7mDocument) => void;
        reject: (error: Error) => void;
      }
    | undefined;

  function takePending() {
    const request = pending;
    pending = undefined;
    if (request) window.clearTimeout(request.timer);
    return request;
  }

  function restart(code: string) {
    worker?.terminate();
    worker = undefined;
    takePending()?.reject(new Error(code));
  }

  function startWorker() {
    const instance = new Worker(new URL("../workers/p7m.worker.ts", import.meta.url), { type: "module" });
    instance.onmessage = ({ data }: MessageEvent<P7mResponse>) => {
      if (worker !== instance || pending?.id !== data.id) return;
      const request = takePending();
      if ("error" in data) request?.reject(new Error(data.error));
      else request?.resolve(data);
    };
    instance.onerror = instance.onmessageerror = () => {
      if (worker === instance) restart("P7M_PROCESSING_ERROR");
    };
    return instance;
  }

  function read(file: File) {
    if (pending) restart("P7M_CANCELLED");
    return new Promise<P7mDocument>((resolve, reject) => {
      worker ??= startWorker();
      const instance = worker;
      const id = ++nextId;
      const timer = window.setTimeout(() => restart("P7M_TIMEOUT"), timeoutMs);
      pending = { id, timer, resolve, reject };
      file
        .arrayBuffer()
        .then((bytes) => {
          if (pending?.id !== id) return;
          const request: P7mRequest = { id, bytes };
          instance.postMessage(request, [bytes]);
        })
        .catch(() => {
          if (pending?.id === id) restart("P7M_READ_ERROR");
        });
    });
  }

  return {
    read,
    cancel: () => {
      if (pending) restart("P7M_CANCELLED");
    },
  };
}
