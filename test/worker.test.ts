import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/worker.ts";

const origin = "https://p7mreader.eu";
const unusedAssets: Env = {
  ASSETS: { fetch: () => assert.fail("This route must not fetch assets") },
};

test("adds security headers to asset responses without mutating their headers", async () => {
  const asset = await fetch("data:text/html,%3Ch1%3EP7M%20Reader%3C%2Fh1%3E");
  const request = new Request(origin);
  const response = await worker.fetch(request, {
    ASSETS: {
      fetch: async (assetRequest: RequestInfo | URL) => {
        assert.equal(assetRequest, request);
        return asset;
      },
    },
  });

  assert.equal(response.status, asset.status);
  assert.equal(response.headers.get("Content-Type"), "text/html");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(response.headers.get("Permissions-Policy"), "camera=(), microphone=(), geolocation=()");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  assert.deepEqual(response.headers.get("Content-Security-Policy")?.split("; "), [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "connect-src 'self'",
    "worker-src 'self'",
    "frame-src blob:",
    "img-src 'self' blob: data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ]);
  assert.equal(asset.headers.get("Content-Security-Policy"), null);
  assert.equal(await response.text(), "<h1>P7M Reader</h1>");
});

test("redirects an uncontrolled share target without reading or logging the body", async (t) => {
  const log = t.mock.method(console, "info", () => {});
  const pull = t.mock.fn(() => assert.fail("The shared file body must not be read"));
  const cancel = t.mock.fn(() => {});
  const requestInit = {
    method: "POST",
    body: new ReadableStream({ pull, cancel }, { highWaterMark: 0 }),
    duplex: "half",
  };
  const request = new Request(`${origin}/share-target`, requestInit);
  const response = await worker.fetch(request, unusedAssets);

  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), `${origin}/?share-needs-sw=1`);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.body, null);
  assert.equal(pull.mock.callCount(), 0);
  assert.equal(cancel.mock.callCount(), 1);
  assert.equal(log.mock.callCount(), 0);
});

test("metrics accept only same-origin POSTs and log only the event", async (t) => {
  const log = t.mock.method(console, "info", () => {});
  for (const event of ["opened", "failed"]) {
    const url = `${origin}/metrics/${event}`;
    const get = await worker.fetch(new Request(url, { headers: { Origin: origin } }), unusedAssets);
    assert.equal(get.status, 405);
    assert.equal(get.headers.get("Allow"), "POST");
    for (const headers of [undefined, { Origin: "https://example.com" }]) {
      const post = await worker.fetch(new Request(url, { method: "POST", headers }), unusedAssets);
      assert.equal(post.status, 403);
    }
    const post = await worker.fetch(new Request(url, { method: "POST", headers: { Origin: origin } }), unusedAssets);
    assert.equal(post.status, 204);
    assert.equal(post.body, null);
  }
  assert.deepEqual(
    log.mock.calls.map(({ arguments: args }) => args),
    [
      ["p7m_event", "opened"],
      ["p7m_event", "failed"],
    ],
  );
});
