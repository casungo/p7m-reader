# PRD — P7M Reader

Aggiornato il 7 dicembre 2026. La release pubblica più recente documentata è
`v1.4.3`, distribuita il 4 ottobre 2026. Il lavoro corrente mantiene la versione
`1.4.3` in `package.json` e include le estensioni locali descritte qui sotto,
in attesa di una release.

## Intento

P7M Reader permette a chi riceve un file `.p7m` di aprire la busta PKCS#7,
leggere il documento incorporato o scaricarlo, senza creare un account.
L'estrazione avviene nel browser. L'app mostra i dati leggibili della busta
senza verificare integrità della firma, revoca, marche temporali o validità
legale. Il PDF è disponibile quando è già incluso nella busta. L'app non
converte XML in PDF.

## Capacità del repository

- Estrazione in un Web Worker da buste DER, Base64 e PEM, anche annidate.
  I dettagli della busta distinguono i firmatari dalle CA incluse e mostrano
  i dati dichiarati quando disponibili.
- Anteprime PDF, XML, immagini e testo. TIFF, ZIP, documenti Office e ODT
  riconosciuti si scaricano con l'estensione identificata. Gli altri contenuti
  si scaricano come binari.
- Anteprima XML formattata e copia dell'originale. Per FatturaPA l'app mostra
  un riepilogo non verificato e scarica gli allegati incorporati in Base64.
- Apertura multipla da selettore, trascinamento o incolla, chiusura per scheda
  e ZIP locale dei documenti ancora aperti. Il PDF si può aprire separatamente
  su mobile e scaricare con il nome estratto.
- Demo, 14 lingue, File Handling e Web Share Target dove supportati. La build
  prepara la cache con pagine, parser e demo per l'uso offline al termine
  dell'installazione del service worker nella prima visita online.

Il [README](README.md) descrive i formati, i comandi e il comportamento delle
metriche e di Web Share Target.

## Evidenza pubblica e compatibilità

Per `v1.4.3` la verifica del 4 ottobre 2026 ha coperto le 14 pagine, le immagini
social e la risposta 404. La verifica del 5 ottobre ha confermato i redirect
pubblici dopo la modifica alla configurazione Cloudflare. I risultati sono
documentati nell'[audit SEO](docs/seo-audit-2026-10-04.md) e in
[AGENTS.md](AGENTS.md).

Il controllo browser del 12 agosto 2026 ha aperto il P7M demo, mostrato ed
esportato `comune-ceva.pdf` e visualizzato l'avviso sulla firma. La
compatibilità generale con browser, dispositivi e varianti delle buste resta
da misurare. Usare campioni riproducibili per documentare i casi segnalati.
