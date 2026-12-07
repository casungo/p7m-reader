import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { defineConfig } from "astro/config";
import { translatedLocales } from "./src/i18n.ts";
import { site } from "./src/site.ts";

const precache = {
  name: "p7m-precache",
  hooks: {
    async "astro:build:done"({ dir }) {
      const { version } = JSON.parse(await readFile(new URL("./package.json", import.meta.url), "utf8"));
      const localePages = translatedLocales.map(({ path }) => path);
      const astroAssets = (await readdir(new URL("_astro/", dir), { withFileTypes: true }))
        .filter((entry) => entry.isFile() && /\.(js|css|p7m)$/.test(entry.name))
        .map(({ name }) => `/_astro/${name}`)
        .sort();
      const workerPath = new URL("service-worker.js", dir);
      const worker = await readFile(workerPath, "utf8");
      const hash = createHash("sha256").update(version).update(worker);
      const buildFiles = ["/", ...localePages].map((path) => `${path}index.html`).concat(astroAssets);
      for (const path of buildFiles) {
        hash.update(path).update(await readFile(new URL(path.slice(1), dir)));
      }

      await writeFile(workerPath, worker
        .replace('/* __PRECACHE_VERSION__ */ "dev"', JSON.stringify(hash.digest("hex").slice(0, 16)))
        .replace("/* __PRECACHE_LOCALES__ */ []", JSON.stringify(localePages))
        .replace("/* __PRECACHE_ASSETS__ */ []", JSON.stringify(astroAssets))
        .replace('/* __PRECACHE_MANIFEST__ */ "/manifest.webmanifest"', JSON.stringify(`/manifest.webmanifest?v=${version}`)));
    },
  },
};

export default defineConfig({
  site,
  integrations: [precache],
});
