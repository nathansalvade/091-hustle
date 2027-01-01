# 091-HUSTLE

Un gioco 3D per Windows e macOS ambientato nel vero Locarnese (Ticino, Svizzera). Si cammina e si guida fra Piazza Grande, la Città Vecchia, il Castello Visconteo, il lungolago e la stazione; poi la strada continua, senza caricamenti, per Muralto, Minusio, Tenero e Gordola e sale tutta la Valle Verzasca: la diga di Contra, Vogorno, Corippo, Lavertezzo con il Ponte dei Salti, Brione, Gerra, Frasco e Sonogno. In città si incontrano passanti, ciclisti, animali, un traffico leggero e l'autobus della linea 1, e si può salire su tutte le auto in sosta. Rilievo, edifici, strade, alberi e montagne derivano da dati geografici aperti.

![Piazza Grande, con passanti e cani](docs/img/piazza.jpg)
![Locarno dall'alto](docs/img/alto.jpg)
![Lavertezzo e il Ponte dei Salti](docs/img/verzasca.jpg)

## Installare

Scarica il file adatto dalla pagina [Releases](https://github.com/nathansalvade/091-hustle/releases). Dopo l'installazione il gioco usa internet solo quando premi **Aggiorna**.

| Computer | File |
|---|---|
| Windows 10 o 11 | `091-HUSTLE-…-win-x64.exe` |
| Mac con Apple Silicon (M1 e successivi) | `091-HUSTLE-…-mac-arm64.dmg` |
| Mac con Intel | `091-HUSTLE-…-mac-x64.dmg` |

Le applicazioni non sono firmate con un certificato a pagamento, quindi il sistema mostra un avviso.

**Windows (SmartScreen).** Compare «PC protetto da Windows». Scegli **Ulteriori informazioni**, poi **Esegui comunque**.

**macOS (Gatekeeper).** Apri il `.dmg` e trascina 091-HUSTLE in Applicazioni. Al primo avvio macOS lo blocca: chiudi l'avviso, apri **Impostazioni di Sistema → Privacy e sicurezza**, scorri fino al messaggio su 091-HUSTLE e scegli **Apri comunque**. Se invece macOS dice che l'app è danneggiata, togli l'attributo di quarantena dal Terminale:

```bash
xattr -dr com.apple.quarantine "/Applications/091-HUSTLE.app"
```

## Aggiornare

Nel menu, in basso a destra, **Aggiorna** controlla se su GitHub c'è una versione più recente.

- **Windows:** il gioco scarica l'aggiornamento, si chiude, si aggiorna e si riapre. Scarica solo le parti cambiate; se non è possibile, scarica il pacchetto intero.
- **macOS:** si apre la pagina della release, da cui scaricare il nuovo `.dmg`. L'installazione automatica richiederebbe un certificato Apple a pagamento.

Fino alla 0.2.3 il gioco si chiamava Locarno 3D. Su Windows l'aggiornamento sostituisce quella installazione. Su macOS 091-HUSTLE si aggiunge: dopo averla provata puoi spostare nel Cestino la vecchia app «Locarno 3D». Le impostazioni restano.

La versione 0.1.0 non ha questo tasto: chi ce l'ha deve scaricare a mano la versione più recente.

Per verificare un file scaricato, confronta la sua impronta SHA-256 con `SHA256SUMS.txt` nella release.

## Comandi

| Azione | Tastiera | Gamepad |
|---|---|---|
| Muoversi, guidare | W A S D o frecce | Levetta sinistra, RT e LT |
| Guardarsi intorno | Mouse | Levetta destra |
| Correre | Maiusc | B |
| Saltare, freno a mano e derapata | Spazio | A |
| Salire e scendere dall'auto | E | Y |
| Prima o terza persona | V | RB |
| Mappa grande | M | Select |
| Nella mappa: ingrandire, spostare | + e −, rotella; trascinamento o W A S D | RT e LT; levetta sinistra |
| Clacson | H | R3 |
| Rimettere in piedi l'auto | R | Croce su |
| Avanzare di un'ora | T | – |
| Pausa | Esc o P | Start |
| Schermo intero | F11 | – |

In auto, dall'esterno, la visuale cambia direzione solo con il mouse o la levetta destra: non segue le curve e non torna da sola dietro l'auto. Dall'abitacolo invece gira con l'auto e il mouse sposta lo sguardo.

Vicino alla partenza aspettano una berlina, una supercar e un SUV; le altre auto, comprese compatte, utilitarie e furgoni, sono in sosta negli stalli: si può salire su tutte. Autobus, moto, scooter e biciclette invece non si guidano.

Ogni tipo di auto ha motore, cambio, frenata, sterzo e sospensioni propri: l'utilitaria e il furgone sono lenti, la supercar frena in poco spazio, il SUV si piega in curva. Il traffico segue i sensi unici, dà la precedenza a chi attraversa e suona se resta bloccato.

Un solo autobus percorre la linea 1: Piazza Stazione, Debarcadero, Locarno Centro, Piazza Castello e Atelier Remo Rossi, poi torna indietro. Si ferma, apre le porte, aspetta e riparte; frena per auto e persone, e suona se resta bloccato. Sulla mappa è il quadrato giallo con il numero 1. Non si guida e non ci si sale.

Negli urti contano peso e velocità: la carrozzeria si ammacca, le auto in sosta e quelle del traffico vengono spinte via, e chi guida nel traffico manovra per tornare in corsia. Davanti al Centro professionale c'è una persona con la maglia arancione: è la sola che, se un'auto la colpisce, cade secondo la fisica; poi si rialza e torna al suo posto. Gli altri passanti si scansano.

I passanti si scansano da soli, i gatti scappano e i piccioni si alzano in volo se ti avvicini. Cigni, anatre e gabbiani stanno sul lago.

Per derapare: in velocità sterza e tieni premuto il freno a mano per un attimo, poi rilascialo e resta sul gas. L'auto controsterza un po' da sola; lasciando il gas si raddrizza. Le gomme che strisciano lasciano le tracce nere sull'asfalto.

Con la mappa grande aperta il mouse è libero; M o Esc la chiudono e si torna al gioco.

Nel menu si usano mouse, frecce e Invio, oppure levetta sinistra e A; Esc o B tornano indietro.

Nelle impostazioni si regolano anche campo visivo, suoni della città, asse verticale, traffico (assente, poco, normale) e contatore dei fotogrammi.

Se i fotogrammi calano a lungo il gioco abbassa da solo la risoluzione. Se va ancora a scatti, scegli **Impostazioni → Qualità grafica → Bassa**: riduce anche il numero di persone e animali.

## Che cosa è fedele e che cosa è approssimato

| Elemento | Fedele ai dati | Approssimato |
|---|---|---|
| Terreno e rive | Quote swissALTI3D (0,5 m, nel gioco a 1 m), riva del lago | Fondale; sotto i ponti c'è un terrapieno, salvo il cavalcavia sui binari |
| Edifici | Pianta, altezza, forma e colore dei tetti | Colore dei muri, finestre, persiane, balconi, porte, cornici, comignoli. Le vetrine stanno dove OSM indica un negozio; nomi e insegne sono inventati |
| Portici di Piazza Grande | Facciate su cui si trovano | Forma e passo degli archi, profondità (3,5 m) |
| Torre civica e castello | Volume e altezza | Pietra, orologio, cella campanaria, feritoie: da foto libere |
| Stazione | Posizione e ingombri da ortofoto, rilievo e OSM; torri, arcate, tetti, pensiline, tracciato dei binari, passerella coperta, deposito bici | Interno dell'atrio, arredi, treni, orari; sottopassi chiusi. I marchi sono inventati |
| Palacinema | Pianta, altezze, prospetti sud ed est, sopraelevazione dorata, piazza rossa e giardino, da prospetti pubblicati, foto e ortofoto | Lati nord e ovest, arredi, interni; il carattere dell'insegna è volutamente diverso |
| Rotonda di Piazza Castello e sottopasso | Anello di 28 bastioni, quote, pianta della sala, pilastri, lucernari e resti del porto, dalle tavole del Comune | Piante dei gradoni, luci, tavole illustrate; quattro passaggi pedonali sono chiusi in fondo |
| Centro professionale tecnico | Pianta, altezze e fronte d'ingresso, da swissBUILDINGS3D, foto e ortofoto | Altri lati, palestra, atrio dietro le porte (si vede, non ci si entra) |
| Strade | Tracciati, nomi, sensi unici, larghezza per classe | Segnaletica orizzontale, cordoli, larghezza dei marciapiedi, parte dei segnali e degli stalli; aspetto delle targhe delle vie |
| Suolo | Ortofoto a 10 cm | Auto e ombre rimosse dalle strade, trama dei materiali |
| Alberi | Posizione; altezza e chioma dal LiDAR 2020 | Specie, salvo dove OSM la indica (altrove è scelta fra quelle tipiche del Lago Maggiore in base a forma e posizione); gli alberi noti solo a OSM e non visti dal LiDAR hanno 6 m presunti |
| Arredo urbano | Posizione da OSM (dove è mappato) | Modelli |
| Territorio da Minusio a Sonogno | Rilievo (1 m lungo strade e paesi, 5–25 m più lontano), ortofoto, piante e volumi degli edifici, strade, binari, alberi dal LiDAR, muri di sostegno di swissTLM3D e OSM | Facciate, finestre e materiali; segnaletica, guardrail e parapetti lungo le scarpate; arredo dove OSM non lo indica |
| Ponti e gallerie | Posizione, andamento e quote da OSM e swissTLM3D | Spessori, pilastri, ringhiere, fronti e interni delle gallerie. La galleria autostradale Mappo–Morettina è chiusa |
| Verzasca e affluenti | Corso, larghezza e quota del pelo d'acqua | Profondità, correnti, rapide; massi del greto in parte presi dal rilievo, in parte aggiunti |
| Diga della Verzasca e lago | Posizione, arco, altezza, coronamento, livello del lago a 455 m | Spessore ai piedi, sfioratori, particolari tecnici |
| Ponte dei Salti | Posizione, lunghezza, due archi, quote | Forma esatta delle pietre |
| Cartelli di località | Corippo, Frasco e Sonogno da OSM | Gli altri stanno dove la strada entra nell'abitato |
| Montagne e versanti | Rilievo e ortofoto reali fino a circa 20 km | Sulle pareti ripide la roccia ha una trama generica, perché la foto è presa dall'alto |
| Veicoli | – | Dieci modelli inventati: sei auto guidabili, autobus, moto, scooter e biciclette; targhe di fantasia; quali stalli sono occupati |
| Autobus della linea 1 | Vie percorse, ordine e posizione delle fermate nei due versi, da OSM e dall'orario ufficiale | Tratto dentro la zona: a ovest la linea prosegue per Ascona e Losone, a est per Muralto, Minusio, Tenero e Gordola. Orari, soste, livrea e modello sono inventati; nessun marchio |
| Traffico | Strade, sensi unici | Numero di auto, percorsi, precedenze, velocità |
| Luce notturna | Posizione dei lampioni mappati in OSM | Lanterne a muro e su palo dove OSM non ne indica, intensità, ore di accensione delle finestre, posizione della luna |
| Persone e animali | Vie, vialetti e strisce su cui si muovono i passanti; panchine e riva del lago | Aspetto, numero, percorsi e comportamento. Non ritraggono nessuno |

La segnaletica dei sensi unici non è applicata: il gioco non impedisce di andare contromano. Il traffico simulato invece li rispetta. I dettagli sono in [docs/DECISIONI.md](docs/DECISIONI.md).

## Sviluppare

Servono [Node.js 22](https://nodejs.org) e [Git LFS](https://git-lfs.com).

```bash
git lfs install
```
```bash
git clone https://github.com/nathansalvade/091-hustle.git && cd 091-hustle
```
```bash
npm ci
```
```bash
npm run dev
```

| Comando | Effetto |
|---|---|
| `npm run dev` | Gioco nel browser, con ricarica automatica |
| `npm run desktop` | Gioco in Electron |
| `npm run lint`, `npm run typecheck`, `npm test` | Controlli della CI |
| `npm run dist` | Pacchetti per il sistema in uso, in `release/` |
| `node tools/bot.mjs` | Un bot percorre stazione → Piazza Grande → castello, a piedi e in auto, e attraversa la stazione, il sottopasso della rotonda e gli altri luoghi modellati; prova anche telecamera sotto gli archi, mappa ed Esc (serve Playwright) |
| `node tools/shots.mjs shots` | Screenshot di controllo (serve Playwright) |
| `node tools/viaggio.mjs intero` | Guida da Locarno a Sonogno, 33 km, in un solo viaggio; senza `intero` prova sei tratti insieme, con un numero uno solo. Cerca blocchi, salti di quota, buchi ed errori (serve Playwright) |
| `node tools/mappa.mjs shots` | Immagini della mappa grande a quattro ingrandimenti (serve Playwright) |
| `node tools/cabin.mjs shots` | Screenshot dall'abitacolo e da fuori, su Via Luini, Viale Balli e Via Stazione (serve Playwright) |
| `node tools/fisica.mjs` | Misura contatto delle ruote, assetto, frenata, cordoli e stabilità della telecamera (serve Playwright) |
| `node tools/urti.mjs` | Circa 145 urti contro facciate, arredo, auto, traffico e autobus: cerca compenetrazioni, voli e ribaltamenti (serve Playwright) |
| `node tools/spai.mjs` | Investe la persona del Centro professionale a otto velocità e controlla che si rialzi; poi verifica che nessun altro passante abbia un corpo fisico (serve Playwright) |
| `node tools/autobus.mjs 700` | Segue l'autobus nei due versi fra traffico e passanti: fermate, blocchi, contatti (serve Playwright) |
| `node tools/memoria.mjs` | Cerca perdite di memoria fra partite, giri e auto in sosta (serve Playwright) |
| `node tools/vita.mjs shots` | Fa vivere la città e i paesi per 40 secondi in undici luoghi, controlla passanti e animali, li fotografa (serve Playwright) |
| `node tools/stress.mjs 1 2` | Comandi casuali ripetibili (seme, minuti simulati) a frequenze di fotogramma diverse, con controlli a ogni passo (serve Playwright) |
| `node tools/opzioni.mjs shots` | Muove ogni impostazione dal menu e misura se agisce; livello audio e gamepad finto (serve Playwright) |
| `node tools/vetture.mjs shots` | Entra in ogni tipo di auto, guida, sterza, scende e fotografa (serve Playwright) |
| `node tools/vetrina.mjs shots scena.mjs` | Fotografa i modelli in uno studio neutro (serve Playwright) |
| `node tools/perf.mjs media` | Chiamate di disegno, triangoli e peso di ogni parte della scena (serve Playwright) |
| `node tools/garage.mjs shots` | Screenshot di auto, personaggio e derapata (serve Playwright) |

### Rigenerare i dati

I dati convertiti della città (circa 35 MB) sono in `public/data`, in Git LFS. Per ricrearli servono Python 3.12 o successivo e circa 5 GB liberi: lo script scarica circa 4 GB da swisstopo e OpenStreetMap.

```bash
python -m venv .venv && . .venv/bin/activate && pip install -r tools/pipeline/requirements.txt
```
```bash
python tools/pipeline/build.py
```

Il territorio da Minusio a Sonogno (circa 190 MB, in `public/data/regione`) si rigenera dopo la città. Servono circa 40 GB liberi e diverse ore, soprattutto per scaricare:

```bash
python tools/pipeline/regione/build.py
```

Anche qui si può ripartire da un passo, per esempio `python tools/pipeline/regione/build.py opere`.

Se un download non riesce, lo script si ferma e indica il file esatto da scaricare a mano. Per ripartire da un passo: `python tools/pipeline/build.py ground`. OpenStreetMap cambia nel tempo, quindi il risultato può differire leggermente.

### Rigenerare persone, veicoli e animali

I modelli (circa 45 MB) sono in `public/data/vivi`, anch'essi in Git LFS. Li producono gli script Python di `tools/modelli`: requisiti, fonti e comandi sono in [tools/modelli/README.md](tools/modelli/README.md).

### Rigenerare la linea 1

`tools/linea1/scarica.py` legge da OpenStreetMap il tracciato e le fermate; `tools/linea1/posa.mjs` lo adatta all'ingombro di un autobus di 12 metri nel gioco e scrive `src/game/linea1.json`.

```bash
python tools/linea1/scarica.py
```
```bash
npm run build && node tools/linea1/posa.mjs
```

### Aggiungere territorio

In `tools/pipeline/regione.json` allarga il contorno `zona`, `osmBbox` e `stacBbox`, aggiungi i paesi in `luoghi` e rilancia `regione/build.py`. Il gioco legge tasselli, paesi, ponti e gallerie da `public/data/regione/indice.json`: nel codice non ci sono coordinate da cambiare. La città di `config.json` resta a parte, con i suoi luoghi modellati a mano.

### Rami e rilasci

`main` è stabile, `develop` raccoglie il lavoro, ogni modifica passa da un ramo `feature/…` o `fix/…` e da una pull request. Per un rilascio: ramo `release/x.y.z` (Actions costruisce e collauda i pacchetti), merge in `main`, merge in `develop`. Quando in `main` arriva una versione di `package.json` non ancora uscita, con le sue note in `docs/note/vx.y.z.md`, Actions costruisce, collauda e pubblica da solo; se un collaudo fallisce non esce nulla. Restano validi il tag `vx.y.z` e **Actions → Release → Run workflow**.

Con Claude Code basta scrivere **«Pubblica la versione»** (con il numero, se serve): prepara numero e note, esegue i controlli, apre e unisce la pull request e verifica la release. La procedura è in [.claude/skills/pubblica/SKILL.md](.claude/skills/pubblica/SKILL.md).

## Dati e licenze

- © swisstopo: swissBUILDINGS3D 3.0, swissALTI3D, swissALTIRegio, SWISSIMAGE, swissSURFACE3D, swissTLM3D ([condizioni](https://www.swisstopo.admin.ch/it/condizioni-generali-dutilizzo-ogd))
- © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), licenza ODbL 1.0. I file derivati da OSM (`map.json`, `props.json`, `markings.bin`, `regione/`, `src/game/linea1.json`, `tools/linea1/tracciato.json`) restano sotto ODbL.
- Persone: corpi, volti, capelli e parte degli abiti da [MakeHuman](https://files.makehumancommunity.org/) e dalla sua comunità, CC0 1.0 (autori in `public/licenze/MakeHuman-CC0.txt`). Veicoli e animali sono modelli originali
- Three.js (MIT), Rapier (Apache 2.0), Electron ed electron-updater (MIT)
- Caratteri del menu: Bodoni Moda e Jost, SIL Open Font License 1.1 (testi in `public/licenze`)

Le foto di Wikimedia Commons sono servite solo come riferimento visivo e non sono incluse.
