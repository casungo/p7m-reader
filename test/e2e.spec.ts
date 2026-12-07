import { execFileSync } from "node:child_process";
import { expect, type Page, type Request, test } from "@playwright/test";

const samples = [
  {
    path: "samples/comune-ceva.pdf.p7m",
    filename: "comune-ceva.pdf",
    signers: ["FABIO MOTTINELLI", "RICCIARDI FRANCESCA"],
  },
  {
    path: "samples/ispra-atto-aggiuntivo.p7m",
    filename: "ispra-atto-aggiuntivo.pdf",
    signers: ["Barbieri Gianmatteo"],
  },
];
const xmlFixture = "test/fixtures/synthetic-xml.p7m";
const italianPath = "/it/apri-file-p7m/";

function documentCard(page: Page, filename: string) {
  return page.locator("#results .result").filter({
    has: page.getByText(filename, { exact: true }),
  });
}

async function expectPdf(page: Page, sample: (typeof samples)[number]) {
  const card = documentCard(page, sample.filename);
  const preview = card.locator(".pdf-preview iframe");
  const download = card.locator("a.download");
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute("src", /^blob:/);
  await expect(card.locator(".signer-count")).toHaveText(String(sample.signers.length));
  await expect(card.locator(".signers p")).toHaveText(sample.signers);
  await expect(download).toHaveAttribute("download", sample.filename);
  await expect(download).toHaveAttribute("href", /^blob:/);
  await expect(page.locator("#status")).toBeEmpty();
}

for (const sample of samples) {
  test(`opens ${sample.filename} with its signers and download`, async ({ page }) => {
    await page.goto("/");
    await page.locator("#file").setInputFiles(sample.path);
    await expectPdf(page, sample);
  });
}

test("opens the Ceva demo", async ({ page }) => {
  await page.goto("/");
  await page.locator(".demo-file").click();
  await expectPdf(page, samples[0]);
});

for (const fixture of [
  { label: "invalid", name: "invalid.p7m", bytes: Buffer.from("Invalid PKCS#7") },
  { label: "empty", name: "empty.p7m", bytes: Buffer.alloc(0) },
]) {
  test(`keeps the picker available after an ${fixture.label} file`, async ({ page }) => {
    await page.goto("/");
    await page.locator("#file").setInputFiles({
      name: fixture.name,
      mimeType: "application/pkcs7-mime",
      buffer: fixture.bytes,
    });
    await expect(page.locator("#status")).toHaveAttribute("data-state", "error");
    await expect(page.locator("#drop-zone")).toBeVisible();
    await expect(page.locator("#results .file-error")).toContainText(fixture.name);
    await expect(page.locator("#results .result")).toHaveCount(0);

    await page.locator("#file").setInputFiles(samples[0].path);
    await expectPdf(page, samples[0]);
  });
}

test("closes cards independently and downloads the remaining PDFs in a valid ZIP", async ({ page }) => {
  await page.goto("/");
  await page.locator("#file").setInputFiles([...samples.map(({ path }) => path), xmlFixture]);
  const cards = page.locator("#results .result");
  const batchDownload = page.locator(".batch-bar button");
  await expect(cards).toHaveCount(3);
  await expect(batchDownload).toHaveText("Download all (3 files, ZIP)");

  await documentCard(page, "synthetic-xml.xml").locator(".clear").click();
  await expect(documentCard(page, "synthetic-xml.xml")).toHaveCount(0);
  await expect(cards).toHaveCount(2);
  await expect(batchDownload).toHaveText("Download all (2 files, ZIP)");

  const downloadStarted = page.waitForEvent("download");
  await batchDownload.click();
  const download = await downloadStarted;
  expect(download.suggestedFilename()).toBe("p7m-extracted.zip");
  const archive = await download.path();
  execFileSync("unzip", ["-tq", archive]);
  expect(execFileSync("unzip", ["-Z", "-1", archive], { encoding: "utf8" }).trim().split("\n")).toEqual(
    samples.map(({ filename }) => filename),
  );
  for (const { filename } of samples) {
    expect(execFileSync("unzip", ["-p", archive, filename]).subarray(0, 5).toString()).toBe("%PDF-");
  }

  await documentCard(page, samples[0].filename).locator(".clear").click();
  await expect(cards).toHaveCount(1);
  await expectPdf(page, samples[1]);
  await expect(batchDownload).toBeHidden();
  await documentCard(page, samples[1].filename).locator(".clear").click();
  await expect(page.locator("#drop-zone")).toBeVisible();
});

test("keeps dark-mode XML text readable", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await page.locator(".theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.locator("#file").setInputFiles(xmlFixture);
  const preview = page.locator(".text-preview pre");
  await expect(preview).toBeVisible();
  await expect(preview).toContainText("<evidence>synthetic XML fixture</evidence>");

  const contrast = await preview.evaluate((element) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Cannot convert computed colors to sRGB");

    const luminance = (color: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
      if (alpha !== 255) throw new Error(`Expected an opaque preview color, got ${color}`);
      const channels = [red, green, blue].map((channel) => {
        const srgb = channel / 255;
        return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    };

    const { color, backgroundColor } = getComputedStyle(element);
    const foreground = luminance(color);
    const background = luminance(backgroundColor);
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
});

test("extracts a local PDF offline on the first parser use", async ({ context, page }) => {
  await page.goto("/");
  const active = await page.evaluate(async () => {
    const { active } = await navigator.serviceWorker.ready;
    return active?.scriptURL;
  });
  expect(active).toBe(new URL("/service-worker.js", page.url()).href);
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe("activated");

  await context.setOffline(true);
  await page.reload();
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await page.locator("#file").setInputFiles(samples[0].path);
  await expectPdf(page, samples[0]);
});

test("a local open sends only optional empty metrics requests", async ({ context, page }) => {
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe("activated");
  // Start the parser using the bundled demo before monitoring a private file.
  await page.locator(".demo-file").click();
  await expectPdf(page, samples[0]);
  await documentCard(page, samples[0].filename).locator(".clear").click();

  const requests: Request[] = [];
  context.on("request", (request) => requests.push(request));

  await page.locator("#file").setInputFiles(samples[1].path);
  await expectPdf(page, samples[1]);
  // Wait for requests triggered by opening and rendering the file to settle.
  await page.waitForLoadState("networkidle");

  const metricsURL = new URL("/metrics/opened", page.url()).href;
  for (const request of requests) {
    const url = new URL(request.url());
    if (url.protocol === "blob:") continue;
    expect(request.url()).toBe(metricsURL);
    expect(request.method()).toBe("POST");
    expect(request.postDataBuffer()?.length ?? 0).toBe(0);
    expect(JSON.stringify(await request.allHeaders()).toLowerCase()).not.toContain(samples[1].filename.toLowerCase());
  }
});

for (const path of ["/", italianPath]) {
  test(`the desktop sidebar fits on ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    const sidebar = page.locator(".seo-panel");
    await expect(sidebar).toBeVisible();
    await expect
      .poll(() => sidebar.evaluate((panel) => panel.scrollHeight - panel.clientHeight))
      .toBeLessThanOrEqual(0);
  });
}

test("the mobile layout has no horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
    .toBeLessThanOrEqual(0);
});

test("the Italian brand stays on its locale and Escape closes the header menus", async ({ page }) => {
  await page.goto(italianPath);
  await expect(page.locator(".brand")).toHaveAttribute("href", italianPath);

  for (const selector of [".language-menu", ".release-menu"]) {
    const menu = page.locator(selector);
    const summary = menu.locator("summary");
    await summary.click();
    await expect(menu).toHaveJSProperty("open", true);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveJSProperty("open", false);
    await expect(summary).toBeFocused();
  }
});
