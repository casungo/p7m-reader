# P7M Reader

[P7M Reader](https://p7mreader.eu) apre i file `.p7m`, estrae il documento
contenuto e lo mostra direttamente nel browser. Per estrarre il documento non
serve caricare il file su un server o creare un account.

> P7M Reader è uno strumento di estrazione, non di verifica. Mostra i dati
> leggibili dei certificati, ma non verifica integrità della firma, revoca,
> marche temporali o validità legale del documento.

## Funzionalità

- Estrazione locale di buste PKCS#7 in DER, Base64 o PEM (`PKCS7` o `CMS`),
  fino a cinque livelli di annidamento. L'estrazione richiede un documento
  incorporato in una busta non cifrata.
- Certificati dei firmatari distinti dai certificati delle autorità di
  certificazione (CA) inclusi nella busta. L'app mostra i nomi, il periodo di
  validità dichiarato, l'emittente e la data di firma dichiarata quando
  disponibili, oltre al numero di livelli per le buste annidate. Tutti questi
  dati derivano dal contenuto della busta e sono mostrati senza verifica.
- Apertura di più file con il selettore, trascinamento sull'intera pagina o
  incolla di file `.p7m`. Ogni scheda si chiude singolarmente. Con almeno due
  documenti aperti, l'app crea localmente uno ZIP dei documenti ancora visibili.
  Una nuova selezione sostituisce il gruppo precedente.
- File P7M demo, interfaccia in 14 lingue e tema chiaro e scuro.
- Riapertura offline al termine dell'installazione del service worker durante
  la prima visita online, anche se il parser e il file demo non sono ancora
  stati usati.
- Apertura dei `.p7m` dal file manager sulla PWA installata in Chromium desktop
  con File Handling e ricezione dal menu Condividi sulla PWA installata nei
  browser che supportano Web Share Target.

Non esiste un limite di dimensione imposto dall'applicazione. La dimensione
gestibile dipende dalla memoria disponibile nel browser.

## Privacy

L'estrazione avviene in un Web Worker. L'anteprima, gli allegati e la creazione
degli ZIP sono elaborati dal browser sul dispositivo. I normali percorsi di
apertura non inviano al server contenuto o nomi dei file.

Il service worker intercetta la condivisione e trasferisce il file alla pagina
in locale usando un token monouso. Se la richiesta Web Share Target arriva a
Cloudflare perché il service worker non la intercetta, il Worker scarta il corpo
senza leggerlo o salvarlo e reindirizza alla pagina con un avviso.

Quando il browser è online, l'app registra soltanto uno dei due eventi anonimi
`opened` o `failed` nei log del Worker. Ogni riga contiene il solo tipo di
evento. I log delle metriche escludono nome, contenuto, formato, dimensione e
identificatore del file.
Non usa cookie e non invia metriche offline.

## Formati

| Contenuto estratto | Comportamento |
| --- | --- |
| PDF | Visualizzatore nativo su desktop, apertura in una nuova scheda su mobile e download. Metadati non compressi quando leggibili. |
| XML | Anteprima formattata o originale, copia del testo originale e download. |
| PNG, JPEG, GIF, WebP | Anteprima immagine e download. |
| HTML, SVG, JSON, TXT, RTF | Anteprima come testo semplice e download. |
| TIFF, ZIP, OOXML (DOCX, XLSX, PPTX), ODT | Download con l'estensione riconosciuta. |
| Altro | Download come file `.bin`. |

Per una fattura FatturaPA l'app legge in locale i dati presenti nell'XML,
mostra un riepilogo non verificato e permette di scaricare gli allegati
incorporati in Base64. Il download conserva l'XML originale. L'app
non converte XML in PDF.

## Sviluppo locale

Richiede Node.js 22 e pnpm 11.

```sh
pnpm install
pnpm dev
```

Il server di sviluppo Astro è disponibile all'indirizzo mostrato nel terminale.

Comandi principali:

```sh
pnpm test       # test di estrazione, anteprima XML e Worker Cloudflare
pnpm lint       # controlli Biome su src/, scripts/ e test/
pnpm build      # test, controllo Astro, build e verifica SEO dell'HTML generato
pnpm test:e2e   # test Playwright su Chromium dopo pnpm build
pnpm check:seo  # verifica SEO di dist/ dopo una build
pnpm check:https # GET pubblici: verifica redirect HTTP→HTTPS, senza account
pnpm preview    # anteprima locale della build
pnpm types      # rigenera i tipi Cloudflare
pnpm wrangler dev
```

Per eseguire i test Playwright in locale, installare Chromium con
`pnpm exec playwright install chromium`. La CI in
`.github/workflows/ci.yml` esegue lint, build e test Playwright sulle pull
request e sui push a `main`.

## Architettura

- `src/components/ReaderPage.astro` contiene la pagina statica e il modello
  delle schede documento;
- `src/client/` gestisce interazione, anteprime, XML e connessione al Web Worker
  del parser;
- `src/i18n.ts` è la fonte unica per lingue, route e testi;
- `src/site.ts` definisce l'origine canonica per Astro, sitemap e JSON-LD;
- `src/pages/index.astro` e `src/pages/[lang]/[slug].astro` generano le route;
- `src/workers/p7m.worker.ts` esegue il parsing fuori dal thread principale;
- `src/lib/unpack-p7m.ts` estrae le buste PKCS#7 con `node-forge`;
- `src/lib/p7m.ts` riconosce il contenuto, genera i nomi e legge i metadati PDF;
- `src/lib/zip.ts` riconosce i contenuti basati su ZIP e crea lo ZIP dei
  documenti aperti;
- `astro.config.mjs` genera durante la build l'elenco di pagine e asset da
  mettere in cache, inclusi Web Worker e demo. `public/service-worker.js`
  precarica tali risorse all'installazione e gestisce la condivisione locale;
- `src/worker.ts` registra le metriche anonime, gestisce il ripiego
  per `POST /share-target` e applica intestazioni di sicurezza, tra cui CSP e
  `nosniff`, agli asset serviti attraverso il Worker;
- `test/` copre anche i due campioni reali in `samples/`;
- `scripts/check-seo.mjs` controlla pagine canoniche, hreflang, schema, FAQ e
  immagini nella build;
- `src/pages/404.astro` offre il ritorno allo strumento, con noindex e status
  404 per gli indirizzi assenti nel runtime Cloudflare.

## Metriche operative

Gli eventi sono righe `p7m_event opened` o `p7m_event failed` nei log
osservabili del Worker.

Le richieste a `/metrics/*` sono accettate soltanto dalla stessa origine.

## SEO e anteprime social

Le 14 pagine includono canonical, hreflang reciproci, sitemap e metadati Open
Graph e Twitter. I testi italiani e inglesi rispondono anche alle ricerche
su P7M in PDF e `.pdf.p7m`: il PDF viene estratto solo quando è già contenuto
nella busta. L'app non converte XML o immagini in PDF.

Le FAQ sono presenti nell'HTML statico anche quando chiuse. Il JSON-LD descrive
il sito, la pagina localizzata, l'app gratuita e le stesse domande visibili.
Questi dati aiutano a descrivere il servizio; non garantiscono posizionamento,
citazioni nelle risposte AI o risultati arricchiti.

`pnpm build` verifica automaticamente le 14 pagine e la 404. La risposta XML
nelle FAQ italiane e inglesi descrive estrazione e anteprima testuale, senza
promettere la conversione di fatture in PDF.

L'[audit del 4 ottobre 2026](docs/seo-audit-2026-10-04.md) contiene prove HTTP,
matrice degli intenti, confronto con Excel to Markdown e piano Search Console
e Bing a 28 e 56 giorni. Il controllo pubblico ha trovato HTTP senza redirect
HTTPS e un errore TLS 525 sulla variante www. Dopo l’intervento dell’utente
su Cloudflare, la verifica del 5 ottobre conferma redirect 301 verso HTTPS
e da www al dominio principale, mantenendo percorso e query.
L’integrazione Search Console documenta la canonical HTTP scelta per la pagina
francese e la scarsa visibilità italiana, pur con indicizzazione confermata.
Il report prepara la regola 301 e i controlli successivi. `pnpm check:https`
resta separato dalla build e passa dopo l’intervento Cloudflare. La canonical
selezionata da Google va ricontrollata dopo una nuova scansione.

Le anteprime usano PNG pubblici da 1200×630 pixel, con una variante italiana e
una inglese. Per rigenerare immagini e sorgenti SVG dopo un cambio al layout:

```sh
node scripts/generate-social-images.mjs
```

Il comando richiede `rsvg-convert` e i font DejaVu Sans. I PNG sono versionati:
la build e la CI non richiedono questi strumenti. Quando cambia la grafica,
cambiare anche il nome dell'immagine referenziata nei metadati per evitare la
vecchia cache delle anteprime. WhatsApp e gli altri servizi decidono quando
aggiornare la propria anteprima; la verifica finale richiede la pagina pubblicata.

## Verifica manuale

Dopo `pnpm build`, controllare:

1. entrambi i file P7M in `samples/`;
2. un file non valido e un file vuoto;
3. apertura multipla, trascinamento, incolla, chiusura di una scheda e ZIP
   dei documenti rimasti;
4. anteprima XML e apertura e download di un PDF su mobile;
5. riapertura offline dopo una prima visita online con service worker attivo,
   senza aprire prima alcun file.

## Pubblicazione

La produzione gira su Cloudflare Workers all'indirizzo
[p7mreader.eu](https://p7mreader.eu). La pubblicazione di una GitHub Release
attiva `.github/workflows/release.yml`. Il workflow verifica che il tag
corrisponda alla versione in `package.json` e che la versione compaia nel
changelog, esegue la build e promuove la Worker Version al 100%. Lo stesso
workflow può essere avviato manualmente per un tag compatibile. Le route
Cloudflare sono gestite separatamente.

Le modifiche pubblicate sono documentate in [CHANGELOG.md](CHANGELOG.md).
