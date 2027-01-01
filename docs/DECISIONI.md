# Scelte tecniche

| Scelta | Motivo |
|---|---|
| Origine locale LV95 2705000 / 1114000, quota 193 m LN02 | Coordinate sotto 1 km: nessun errore di precisione in virgola mobile |
| Assi: x = est, y = quota, z = −nord | Convenzione di Three.js, rotazione pura dai dati LV95 |
| Tasselli da 250 m numerati dall'origine | Si aggiungono zone allargando `area` in `tools/pipeline/config.json`; indici negativi ammessi |
| Terreno come altezze a 16 bit, non glTF | 127 KB per tassello invece di circa 1,3 MB; la stessa griglia crea maglia e collisioni |
| Edifici in glTF con attributi quantizzati | 1.024 edifici in circa 8 MB |
| Aperture piatte con la profondità calcolata nello shader | 56.000 finestre con spalletta, infisso e stanza senza modellarle; modellato è solo ciò che sporge |
| Lato esterno di un muro dal tetto più basso | Sui corpi arretrati la pianta non basta: prima alcune finestre guardavano verso l'interno |
| CityGML invece del GDB per gli edifici | Il GDB usa superfici TIN non leggibili da pyogrio; il CityGML ufficiale distingue tetti e muri |
| Asfalto dipinto sul terreno; marciapiedi e segnaletica in maglie con le quote del terreno | L'asfalto non può finire sotto il suolo; cordoli e strisce restano netti da vicino e non galleggiano |
| Maschere del suolo come distanze dai bordi, non colori | Il taglio fra asfalto, prato e pietra è netto a ogni distanza con una texture piccola |
| Scarpate oltre circa 45° in pietra | Un pavimento così ripido non esiste: di solito lì c'è un muro di sostegno |
| Ortofoto «ripulita» sulle superfici carrabili | Auto e ombre del giorno del volo sostituite dalla mediana locale del colore reale |
| Ponti dalla quota swissTLM3D | swissALTI3D rimuove gli impalcati; sotto resta un terrapieno. Eccezione: il cavalcavia di Via San Vittore, dove passano i binari |
| Lago dalla zona piatta a 193,396 m di swissALTI3D | Riva precisa a 0,5 m; fondale sintetico, non visibile |
| Alberi: swissTLM3D, poi cime LiDAR mancanti, poi OSM | Altezza e chioma misurate dal LiDAR (2020) |
| Specie non note scelte in base a forma, distanza dal lago e dalla strada | Palme e sempreverdi sulla riva, platani lungo i viali; il sorteggio dipende dalla posizione, quindi non cambia |
| Dati convertiti in Git LFS (circa 58 MB) | Disponibili anche ad Actions, con cache |
| WebGLRenderer senza post-processing | Più fluido su portatili con grafica integrata |
| Terreno, sfondo e cielo disegnati per ultimi | Sono i materiali più cari e in città restano in gran parte coperti |
| Risoluzione adattiva (`pace.ts`) | Su computer lenti calano i pixel, non i dettagli; risale dopo due minuti fluidi |
| Ombre in un riquadro di 164 m spostato in avanti | Più nitide a parità di costo; dietro la telecamera non servono |
| Maglie fisse liberate dalla memoria dopo il passaggio alla scheda grafica | Circa 50 MB in meno; se il contesto grafico si perde, la pagina si ricarica |
| Auto in sosta istanziate, vere solo quando si sale | Centinaia di auto con poche chiamate di disegno |
| Rapier, veicolo a raggi | Guida stabile e semplice |
| Aderenza delle gomme calcolata in `car.ts`, a Rapier restano le sospensioni | Il modello di Rapier non distingue gomma che rotola e gomma che striscia: senza, niente derapata controllabile |
| Derapata assistita (controsterzo parziale, limite all'angolo) | Con la tastiera lo sterzo è tutto o niente: senza aiuto ogni derapata finisce in testacoda |
| Strisce in un unico nastro da 6.000 tratti, divisi solo sui gradini | Una sola maglia; le più vecchie lasciano il posto alle nuove. Il segno segue il suolo che si vede, non la rampa invisibile che aiuta le ruote a salire sui cordoli |
| Persone, veicoli e animali generati fuori linea in `public/data/vivi` | Sostituisce i modelli scritti nel codice: volti, pieghe e lamiere credibili chiedono decine di migliaia di vertici e ombre già calcolate. Gli script sono in `tools/modelli`; forme inventate, nessuna marca |
| Volti composti con i cursori di MakeHuman (solo CC0) | Nessuno ritrae una persona vera; il generatore rifiuta i capi con altre licenze. Le foto di riferimento non entrano nel repository |
| Carrozzeria come superficie unica, tagliata lungo vetri, fari e giunti | Riflessi continui e bordi netti; tre livelli di dettaglio, a 26 e 70 m |
| Passo e corsa da curve dell'analisi del movimento, piede d'appoggio sempre a terra | La lunghezza del passo segue la velocità: i piedi non pattinano |
| Freno come decelerazione esplicita | I freni del controller di Rapier calano con la velocità: l’auto non si fermava mai del tutto |
| Suoni sintetizzati | Nessun file o licenza esterna |
| Visuale esterna in auto con direzione assoluta | La cambia solo chi gioca; distanza fissa di 7 m, quota smorzata |
| Visuale interna solidale all'auto | Con la direzione assoluta in curva si finiva a guardare il montante o il sedile |
| Telecamera a piedi con una sfera, come in auto; personaggio nascosto sotto 55 cm | Un raggio solo passa accanto agli spigoli e la visuale finiva dentro muri e archi |
| Faro più debole e più largo quando c'è un ostacolo vicino | A pochi metri la luce piena satura e lascia una macchia bianca |
| Ombre con scarto minimo (0,00006) e materiali del personaggio a due facce | Con lo scarto di prima l'ombra partiva a 36 cm dai piedi |
| Piante trasparenti nello shader, edifici con una sfera | Le chiome non hanno collisioni; tronchi e pali non fanno scattare la telecamera |
| Pausa senza ridisegno | La scena è ferma: si sfoca un solo fotogramma |
| Dissolvenze con una copia dell'ultimo fotogramma | Non serve disegnare due vedute insieme |
| electron-updater solo su richiesta | Scarica i blocchi cambiati e verifica l'impronta; la pagina del gioco resta senza rete |
| Stazione modellata nel codice, terreno spianato al caricamento | I dati generati restano intatti: `railway.ts` tiene le misure, `station.ts` la geometria |
| Quota dei binari da una mediana per tratti | Il rilievo a 1 m contiene gobbe da traversine e veicoli: seguendolo i binari sembrano storti |
| Marchi ferroviari e commerciali inventati (`names.ts`) | Niente loghi registrati; stessa lunghezza e formato degli originali. Restano veri i nomi di città, vie e destinazioni |
| Misure della stazione da ortofoto e DSM, dettagli da foto | Le foto sono solo riferimento visivo: nessuna è inclusa nel gioco |
| Luoghi modellati uno per uno: misure in `sites.ts`, attrezzi in `site.ts`, un file per luogo | Per aggiungerne uno bastano pianta, quote e una classe; `cut` toglie l'edificio generico, `taken` alberi e arredi in conflitto |
| Scavi al caricamento, con la superficie di sopra conservata nel tassello | Il terreno è una sola altezza per punto: sotto la rotatoria serve anche il pavimento. La strada sopra il vuoto diventa una maglia con lo stesso materiale e la sua collisione |
| Quota di un punto coperto = strada sopra; «R» usa il suolo sotto l'auto | Mappa, alberi e arredi vogliono la strada; un'auto nel sottopasso deve restarci |
| Finiture murarie nello shader, scelte da un numero nel colore del vertice | Mattoni, bugnato, casseforme e cubetti senza texture né maglie in più; un solo materiale per tutti i luoghi |
| Rivestimento dorato con fori veri solo da vicino | Oltre qualche decina di metri i fori sono più piccoli di un pixel e farebbero sfarfallio |
| Insegna «Palacinema Locarno» con nome vero e carattere diverso; Centro professionale senza stemma | Richiesta di chi possiede il progetto; gli altri marchi restano inventati |
| Rotonda e sottopasso dalle tavole pubbliche del Comune, Palacinema dai prospetti pubblicati | Documenti e foto sono solo riferimento per le misure: nessuno è incluso |
| La città non si tocca: il nuovo stile vale solo per ciò che si muove | Richiesta di chi possiede il progetto. `src/world` e i dati della città sono identici; otto vedute confrontate con la versione precedente non hanno un pixel diverso |
| Rete pedonale ricavata dalla mappa all'avvio, tratti provati alla prima percorrenza | Vie e vialetti più i marciapiedi rialzati; le strade trafficate si attraversano solo vicino alle strisce. Provare tutti i tratti all'avvio costerebbe secondi |
| Passanti senza corpo fisico | Si scansano da auto, giocatore e altri passanti con regole di distanza: decine di capsule cinematiche costerebbero di più e potrebbero incastrare chi gioca |
| Persone e animali compaiono solo fuori vista, entro 105 m | Bastano 14–40 figure per una città che sembra abitata |
| Dalla 0.2.4 il gioco si chiama 091-HUSTLE (prima Locarno 3D). Restano `ch.locarno3d.gioco`, `locarno3d` come nome del pacchetto e la cartella dati `Locarno 3D` | Richiesta di chi possiede il progetto. Gli identificativi interni non si vedono: cambiarli creerebbe una seconda installazione su Windows e farebbe perdere le impostazioni |
| Traffico leggero (al massimo 5, 8 o 10 auto secondo la qualità), al posto della scelta precedente di non averne | Le strade vuote erano il vuoto più evidente. `traffic.ts` ricava le corsie dalla mappa con i sensi unici, toglie i vicoli ciechi e fa comparire e sparire le auto solo fuori vista. Regole di distanza, nessun corpo dinamico |
| Traffico, folla e finestre accese secondo l'ora | Di notte la città si svuota e si spegne a poco a poco |
| Luce notturna in una mappa a 1 m (`lamplight.ts`) invece di luci vere | Centinaia di lampioni a costo fisso: una lettura di texture per pixel. Gli edifici fanno ombra |
| Lanterne aggiunte dove OSM non mappa lampioni (`lanterns.ts`) | Piazza Grande e la Città Vecchia sarebbero buie: sono approssimate e dichiarate come tali |
| Mappa del cielo visibile (`skyMap`), nella stessa griglia | Vicoli e portici ricevono meno luce diffusa: danno profondità senza un passaggio di occlusione a schermo |
| Parametri di guida per veicolo e cambio con stato (`carspec.ts`, `gearbox.ts`) | Suono, contagiri e marce leggono la stessa fonte; prima tutte le auto frenavano nello stesso spazio |
| Retromarcia più forte da fermo (5,2 m/s² che scendono a 3) | Con il muso su un gradino 3 m/s² non bastavano: l'auto restava ferma per un secondo e mezzo |
| Mappa grande ridisegnata a ogni ingrandimento (`atlas.ts`) | Resta nitida fino a 9×; mentre è aperta i comandi di guida sono neutri |
| Orologio della torre regolato sull'ora del gioco, campane alle ore | L'ora si legge nel mondo, senza interfaccia |
| Auto vicine: ombra dal modello medio; quelle in sosta si disegnano solo se inquadrate | Hanno oltre 100.000 triangoli e si disegnavano due volte, anche alle spalle: in un parcheggio pieno la scena scende da 5,2 a 3,1 milioni di triangoli |
| `mapNewSoftBodies` di Rapier disattivato | A ogni passo rileggeva circa 17.000 collider per corpi molli che qui non esistono: circa 4 ms di CPU per fotogramma sulla macchina di prova. Da ricontrollare se si aggiorna Rapier |
| Un solo autobus, sulla linea 1 vera (`bus.ts`, `route.ts`, `linea1.json`); tolti i tre autobus fermi alle fermate | Richiesta di chi possiede il progetto. Tracciato e fermate da OSM (relazioni 3136622 e 17909194), confrontati con l'orario ufficiale. La linea esce dalla zona in Via alla Morettina e in Via Ballerini: lì l'autobus aspetta e riappare nel verso opposto quando nessuno guarda |
| Percorso dell'autobus calcolato prima, metro per metro, con l'asse posteriore che insegue quello anteriore | Un veicolo di 12 m guidato a regole si incastrerebbe negli angoli della Città Vecchia. Così le posizioni sono provate una volta contro muri e arredo; durante la corsa restano da guardare solo veicoli e persone |
| Corpo dell'autobus cinematico | Chi lo urta riceve la spinta giusta, lui non esce dal percorso. In cambio non si sposta: si ferma, oscilla e riparte |
| Le auto del traffico non percorrono in senso contrario i tratti che l'autobus riempie (sette tratti di corsia) | In Via alla Morettina ci sono 4 m a doppio senso: si sarebbero bloccati di fronte |
| Fisica del corpo solo per `npc-spai`, davanti al Centro professionale | Richiesta di chi possiede il progetto. Tredici corpi e dodici giunture, creati al momento dell'urto e tolti quando si rialza: in piedi costa una capsula. Gli altri passanti restano senza corpo fisico |
| Smorzamento crescente e sonno del corpo a terra | I limiti delle giunture sferiche tremavano e in un caso su quattro la persona non si rialzava più |
| Auto in sosta e del traffico diventano corpi dinamici un attimo prima dell'urto | Prima erano muri. Chi guida nel traffico poi manovra fino alla corsia (`helm`); oltre dieci auto spostate, le più lontane tornano fra quelle in sosta |
| Dopo un urto spinta verso l'alto e rotazione hanno un tetto | Gli spigoli delle maglie degli edifici lanciavano le auto in aria |
| Ammaccature nello shader, sei per auto | La carrozzeria rientra nel punto toccato senza copiare le maglie, che hanno oltre 100.000 triangoli e sono in comune |

## Da Minusio a Sonogno (0.2.7)

| Scelta | Perché |
|---|---|
| Un solo mondo con le coordinate della città; fuori dal riquadro di Locarno i tasselli da 250 m si caricano attorno a chi gioca (`src/world/region`) | 34 km di strada non stanno in memoria. Stesso motore, stessi materiali, stessa fisica: la città non è stata rifatta |
| 578 tasselli dettagliati lungo strade e paesi, 308 riquadri di paesaggio a tre distanze | Si cammina e si guida sul rilievo a 1 m; le montagne attorno bastano a 5, 25 e 100 m |
| Un file `.pak` per tassello: intestazione JSON, dati compressi, immagini; letto e trasformato in maglie fuori dal filo principale | Una sola richiesta per tassello e nessuno scatto mentre si guida |
| La pipeline riusa i moduli della città, un chilometro alla volta (`BLOCCO`) | Un solo modo di fare strade, edifici e arredo. `regione/opere.py` aggiunge ciò che in città non serviva: ponti, gallerie, diga, muri, guardrail |
| Terreno forato solo agli imbocchi delle gallerie | Un rilievo a griglia non ha cavità: dove la galleria lo taglia si tolgono celle da 1 m e la fisica passa a triangoli solo lì |
| Quota delle strade da swissTLM3D, raccordata al rilievo entro 2,5 m | Il modello del terreno sotto ponti e gallerie non è la strada |
| Scarpate davanti agli imbocchi scavate fuori dalla carreggiata | A 1 m la parete rocciosa entrava nella strada e chiudeva mezza galleria |
| Alberi solidi solo entro 45 m, tasselli solidi entro 260 m | Nella valle ci sono centinaia di migliaia di alberi |
| Lontano le chiome alzano il terreno, schiacciate oltre i 12 m | Il bosco ha volume senza disegnare gli alberi; a misura piena i margini sembravano pareti |
| Sulle pareti ripide niente foto: colore medio e trama proiettata di lato | Una foto presa dall'alto si stira in strisce verticali |
| Luce dei lampioni fuori città in una finestra di 512 m che segue chi gioca | La mappa unica della città non si può allargare a tutta la valle |
| Galleria autostradale Mappo–Morettina costruita ma sbarrata | È lunga più di 5 km e il suo interno non aggiunge nulla; così l'imbocco vero si vede e non porta fuori dal mondo |
| Chi finisce nel lago o nel bacino torna all'ultimo punto asciutto | Fuori città le rive sono lunghe e non hanno recinzioni |
| Pedoni nei paesi dalla stessa rete della città, calcolata a parte, solo fra le case e in numero proporzionato agli edifici | I paesi vuoti sembravano finti. Traffico, ciclisti e autobus restano in città: un traffico semplice si incastrerebbe sulla strada a una corsia e mezza della valle |
| Cartelli di località (`cartelli.py`): dove OSM li segna la posizione è vera, altrove è dedotta | Aiutano a capire dove si è arrivati |
| Tolti `surroundings` e `horizon` | Erano lo sfondo finto della città: ora c'è il territorio vero |

Controlli: `tests/valle.test.ts` verifica paesi, rete stradale unica, giunzioni fra tasselli, gradini sulle strade principali, fiume in discesa, diga, ponte e basi delle case. `tools/viaggio.mjs` guida davvero da Locarno a Sonogno.

## Controllo dell'allineamento

- LiDAR a terra meno swissALTI3D (2705-1113, 20.000 punti): mediana +0,3 cm; 80% entro −2,5 / +3,0 cm.
- Tetti swissBUILDINGS3D sull'ortofoto: coincidono a vista in tutto il centro.
- Torre civica: 32 m sopra la stessa quota di riferimento sia in swissBUILDINGS3D sia nel LiDAR.
- Basi degli edifici: mediana 3,5 m sotto il terreno (fatto apposta da swisstopo): nessun edificio sospeso.

## Differenze di data fra le fonti

Terreno 2022, ortofoto 2024, LiDAR 2020, edifici 2024, swissTLM3D 2026, OSM alla data di download. Alberi tagliati o cantieri dopo il 2020 possono non corrispondere.
