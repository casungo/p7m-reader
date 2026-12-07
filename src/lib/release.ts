export function currentRelease(changelog: string, version: string, now = new Date(), locale = "it-IT") {
  const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const markdown = changelog.replaceAll("\r\n", "\n");
  const heading = new RegExp(`^## ${escapedVersion} - (\\d{4}-\\d{2}-\\d{2})\\n`, "m").exec(markdown);

  if (!heading) throw new Error(`CHANGELOG.md non contiene la versione ${version}`);

  const section = markdown.slice(heading.index + heading[0].length).split(/^## /m, 1)[0];
  const defaultBullets = section.trimStart().match(/^(?:- .+(?:\n|$))+/)?.[0];
  // An optional "### English" section supplies release notes for non-Italian locales.
  const englishBullets = section.match(/^### English[ \t]*\n+((?:- .+(?:\n|$))+)/im)?.[1];
  const language = locale.toLowerCase().split("-")[0];
  const bullets = language === "it" ? defaultBullets : (englishBullets ?? defaultBullets);

  if (!bullets) throw new Error(`CHANGELOG.md non contiene la versione ${version}`);

  const releaseDate = new Date(`${heading[1]}T00:00:00Z`);
  const age = now.getTime() - releaseDate.getTime();
  return {
    version,
    date: new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(releaseDate),
    isNew: age >= 0 && age < 14 * 86400000,
    changes: bullets
      .trimEnd()
      .split("\n")
      .map((line) => line.slice(2).trimEnd()),
  };
}
