# Modelli di persone, veicoli e animali

I file di `public/data/vivi` sono generati da questi script. Il gioco non ne ha bisogno per partire: servono solo per cambiare i modelli.

| Script | Produce | Fonti |
|---|---|---|
| `persone.py` (con `umano.py`) | Protagonista e 16 passanti | Corpo, lineamenti, abiti, capelli e pelli di MakeHuman, tutti CC0 |
| `veicoli.py`, `flotta.py` (con `lamiera.py`) | Berlina, compatta, utilitaria, SUV, furgone, supercar, autobus, moto, scooter, bicicletta | Nessuna: profili scritti a mano, forme inventate |
| `animali.py` | Quattro cani, tre gatti, due piccioni, gabbiano, cigno, germano e anatra | Nessuna: masse scritte a mano |

## Rigenerare

Serve Python 3.13. Le fonti occupano circa 2 GB in `data/modelli`, esclusa dal repository.

```bash
python -m venv .venv && . .venv/bin/activate && pip install --extra-index-url https://download.blender.org/pypi/ -r tools/modelli/requirements.txt
```
```bash
python tools/modelli/scarica.py
```
```bash
python tools/modelli/persone.py nonna turista
```
```bash
python tools/modelli/flotta.py scooter
```
```bash
python tools/modelli/animali.py lupo
```

Senza nomi ogni script genera tutto. Per vedere un modello senza aprire la città: `node tools/vetrina.mjs <cartella> <scena.mjs>`.

## Regole

- `umano.py` si ferma se un capo non dichiara la licenza CC0. Autori e fonti: `public/licenze/MakeHuman-CC0.txt`.
- Scheletro uguale per tutte le persone: l'ordine delle ossa è `BONES` in `src/game/figure.ts`.
- Due zone della stoffa (`zona=1` e `zona=2`) si tingono nel gioco: i colori stanno in `CAST`, in `src/game/crowd.ts`.
- Ruote, sedili e pavimento dei veicoli devono coincidere con `src/game/carspec.ts`.
- Ogni modello ha più livelli di dettaglio; `_mat` porta ombra, ruvidità, metallo o materia, classe o tinta.
