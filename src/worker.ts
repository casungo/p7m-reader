const assetSecurityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": [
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
  ].join("; "),
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/share-target") {
      void request.body?.cancel().catch(() => {});
      return new Response(null, {
        status: 303,
        headers: {
          Location: new URL("/?share-needs-sw=1", url).href,
          "Cache-Control": "no-store",
        },
      });
    }

    const event = url.pathname.match(/^\/metrics\/(opened|failed)$/)?.[1];

    if (event) {
      if (request.method !== "POST") {
        return new Response(null, { status: 405, headers: { Allow: "POST" } });
      }
      if (request.headers.get("Origin") !== url.origin) {
        return new Response(null, { status: 403 });
      }
      console.info("p7m_event", event);
      return new Response(null, { status: 204 });
    }

    const asset = await env.ASSETS.fetch(request);
    const headers = new Headers(asset.headers);
    for (const [name, value] of Object.entries(assetSecurityHeaders)) {
      headers.set(name, value);
    }
    return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
  },
};
