---
name: pubblica
description: Pubblica una nuova versione di 091-HUSTLE fino alla pagina Releases di GitHub. Da usare quando l'utente scrive «Pubblica la versione», «pubblica la 0.1.3» o simili.
---

# Pubblica la versione

Il lavoro è finito solo quando la release è visibile, con tutti i file. `.github/workflows/release.yml` costruisce, collauda e pubblica da solo quando su `main` arriva una versione di `package.json` non ancora uscita: qui si prepara il merge e si segue l'esito.

## 1. Numero

- `git fetch origin main`, poi le release esistenti: `gh api repos/nathansalvade/091-hustle/releases --jq '.[].tag_name'`.
- Usa il numero dato dall'utente. Se non c'è e `package.json` ha già una versione non uscita, usa quella. Altrimenti aumenta l'ultima cifra dell'ultima release; la seconda cifra solo se l'utente lo chiede.
- Una versione già uscita non si riusa e non si sovrascrive.
- Se dall'ultima release non è cambiato nulla, dillo e fermati.

## 2. Preparazione, sul ramo di lavoro

- Il ramo deve contenere `origin/main` e tutto il lavoro da pubblicare. Guarda `git status`: non lasciare fuori modifiche e non includere file estranei.
- `npm version X.Y.Z --no-git-tag-version --allow-same-version` aggiorna `package.json` e `package-lock.json`.
- Scrivi `docs/note/vX.Y.Z.md` sul modello della precedente: nomi dei file con il numero nuovo, novità reali ricavate dai commit dall'ultima release, limiti noti.
- Aggiorna README e `docs/DECISIONI.md` se il comportamento è cambiato.

## 3. Controlli

`npm run lint`, `npm run typecheck`, `npm test`, `npm run build` e `node tools/bot.mjs`. Se uno fallisce, correggi la causa. Non saltare e non disattivare controlli: se non si risolve, fermati prima del merge e spiega.

## 4. Pull request e merge

- Commit, push, pull request verso `main` con titolo `Versione X.Y.Z: …`; se ne esiste già una per il ramo, usa quella.
- Attendi che la CI sia verde sull'ultimo commit, poi unisci con un merge commit, indicando quel commit: `gh api -X PUT repos/nathansalvade/091-hustle/pulls/N/merge -f merge_method=merge -f sha=COMMIT`.
- Se ci sono conflitti, revisioni che chiedono modifiche o regole che bloccano il merge, non aggirarle: risolvi o riferisci.

## 5. Release

- Segui l'esecuzione «Release» partita dal merge (Windows e macOS, di solito decine di minuti). Non restare in attesa attiva: pianifica un controllo e riprendi.
- Se fallisce per un problema passeggero, rilancia i job falliti. Se è un difetto, correggilo con una nuova pull request: il numero resta lo stesso perché non è uscito nulla.
- Verifica `gh api repos/nathansalvade/091-hustle/releases/tags/vX.Y.Z`: non bozza, 6 file (`.exe`, `.exe.blockmap`, due `.dmg`, `latest.yml`, `SHA256SUMS.txt`), nomi con il numero giusto.

## 6. Risposta

In italiano: link alla release, novità in breve, che cosa è stato collaudato, eventuali limiti. Non dire «pubblicata» prima della verifica del punto 5.
