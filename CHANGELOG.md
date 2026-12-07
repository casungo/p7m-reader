# Changelog

## 1.4.3 - 2026-10-04

- Migliora titoli, descrizioni, istruzioni e FAQ per aprire P7M ed estrarre PDF o XML, con un esempio del file demo nella pagina italiana.
- Aggiorna le anteprime social con immagini PNG da 1200×630 pixel, italiana e inglese, e metadati per la condivisione dei link.
- Completa i testi dell’interfaccia nelle 14 lingue, inclusi messaggi di errore e descrizioni accessibili.
- Mantiene canonical, hreflang e sitemap coerenti con un’origine comune e verifica l’HTML generato durante la build.
- Aggiunge una pagina 404 con collegamenti allo strumento, mantenendo lo status di errore e l’esclusione dall’indice.
- Aggiorna la cache PWA per le nuove pagine e documenta i dati Search Console e il redirect HTTP→HTTPS ancora da applicare nella configurazione Cloudflare.

### English

- Improves titles, descriptions, instructions and FAQs for opening P7M files and extracting PDF or XML, with a demo file example on the Italian page.
- Updates link previews with 1200×630 PNG images and sharing metadata in English and Italian.
- Completes the interface copy in all 14 languages, including error messages and accessible descriptions.
- Uses a common origin for canonical URLs, hreflang links and the sitemap, and checks the generated HTML during the build.
- Adds a 404 page that links back to the reader, retains HTTP 404 and stays out of the search index.
- Updates the offline cache for the new pages and documents Search Console findings and the pending HTTP-to-HTTPS redirect in Cloudflare.

## 1.4.2 - 2026-08-24

- Rende più sicuro il passaggio dei file P7M dal menu Condividi usando un token monouso invece di una chiave condivisa fissa.
- Estende i test del parser a contenuti sintetici, buste annidate e limite di profondità.
- Aggiorna Astro e Wrangler alle versioni usate dalla build corrente.

## 1.4.1 - 2026-07-31

- Versiona l'URL del manifest PWA per evitare che la cache Cloudflare mantenga la configurazione precedente dopo una release.

## 1.4.0 - 2026-07-31

- Interfaccia, metadati SEO, FAQ e route statiche disponibili nelle stesse 14 lingue di Excel to Markdown.
- Sitemap con alternate `hreflang` reciproci e selettore lingua responsive.
- PWA aggiornata: cache offline di tutte le lingue e apertura locale dei `.p7m` ricevuti dal menu Condividi.
- File P7M demo per provare subito il parser reale e correzione del nome accessibile del marchio.
- Aggiornamento ad Astro 7, TypeScript 6, `node-forge` 1.4 e dipendenze di sviluppo correnti.

## 1.3.1 - 2026-07-31

- Registra gli eventi anonimi nei log nativi del Worker, disponibili senza attivare servizi aggiuntivi.

## 1.3.0 - 2026-07-31

- PWA installabile con apertura dei file `.p7m` dall'app su Chromium desktop.
- Metadati SEO e social completi, sitemap, robots e nuove icone di installazione.
- Eventi anonimi `opened` e `failed`, senza dati sui file.
- Migliorati focus da tastiera, nuovo tentativo dopo file non validi e layout desktop/mobile.
- Deploy di release tramite versioni Worker, senza riscrivere il dominio personalizzato.

## 1.2.2 - 2026-07-29

- Interfaccia più neutra: rimossi serif, barre decorative e accenti colorati superflui.
- Schermata di apertura semplificata per dare più spazio al documento.

## 1.2.1 - 2026-07-29

- Collega il dominio `p7mreader.eu` al Worker rinominato `p7m-reader`.

## 1.2.0 - 2026-07-29

- Nuova identità P7M Reader per `p7mreader.eu`, dal nome al marchio.
- Palette ispirata ai colori europei, con blu `#003399` e giallo `#ffcc00`.
- Interfaccia ridisegnata attorno al documento, mantenendo privacy e limiti ben visibili.
- Icone operative uniformate con Lucide.

## 1.1.0 - 2026-07-29

- Metadati locali per PDF: autore, date, applicazione, produttore e dimensioni pagina.
- Gerarchia più chiara per documento, firmatari e avviso sui limiti della verifica.
- Tema scuro persistente e FAQ sempre visibili in una sidebar scrollabile.
- Nuove icone per codice sorgente, cambio file, chiusura e download.

## 1.0.0 - 2026-07-29

- Estrazione locale di PDF, XML, PNG, JPEG, GIF e contenuti binari dai file P7M.
- Anteprima nel browser e download del documento estratto.
- Dati leggibili dei certificati, senza dichiarazioni di verifica legale.
- Supporto a buste P7M annidate e uso offline dopo la prima visita.
