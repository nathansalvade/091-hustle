"""Scarica le fonti dei personaggi in data/modelli (o in LOCARNO_FONTI), controllando le impronte: python tools/modelli/scarica.py"""
import hashlib
import shutil
import urllib.request
import zipfile

from comune import FONTI

PACCHI = "https://files.makehumancommunity.org/asset_packs/{0}/{0}_cc0.zip"
MPFB = "https://extensions.blender.org/download/sha256:c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad/add-on-mpfb-v2.0.18.zip"
# cartella: (indirizzo, sha256)
FILE = {
    "mpfb": (MPFB, "c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad"),
    "packs/sys": (PACCHI.format("makehuman_system_assets"), "b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107"),
    "packs/skins": (PACCHI.format("skins01"), "7495ab99287053bd19ff1636114e64b608994d9f7437fea6cc75ea387f96dba9"),
    "packs/hair": (PACCHI.format("hair01"), "49445d69848a313ec41a9970f6a0fe4bcf925c9f1c6ef40a76f119c2e07940c9"),
    "packs/pants": (PACCHI.format("pants01"), "e4e0ec60db34f279be291a83cfd7b342a7c5cf09bb7676682a5f39f4f6ac4ad9"),
    "packs/shirts": (PACCHI.format("shirts01"), "a5a723b0e84a109bb190fcfeac7f1de4138d875da3e30fe5b3340eac9f38bcd3"),
    "packs/dress01": (PACCHI.format("dress01"), "f49ba54a3c93acd3c3307cc5a96cfc65daf8abfed9212a7e580791d821c9e93a"),
    "packs/glasses01": (PACCHI.format("glasses01"), "f215c58e09e31b7ee568c814067cb47704cee6da1f6fc01cffb8e9fca37bafdd"),
    "packs/hats01": (PACCHI.format("hats01"), "97b70d7bd90e74ee87a49faeb7c4a1b2762b311902974db575851daaae05b50e"),
    "packs/shoes01": (PACCHI.format("shoes01"), "ded3f70428505eabbf1f6d7b5f61196a7366ef20757103d276ad0ed336c35ada"),
    "packs/skirts01": (PACCHI.format("skirts01"), "293fa0c15e28e8dcea8dfff20cae31aa4b0d1268a6e6ba0a53a92ebb0f36c882"),
    "packs/suits01": (PACCHI.format("suits01"), "2b1d8676f3863b188e9eea98c1d8f234543d54c440e791d92b819f8ee1861f19"),
}

for nome, (url, atteso) in FILE.items():
    zipf = FONTI / f"{nome}.zip"
    zipf.parent.mkdir(parents=True, exist_ok=True)
    if not zipf.exists():
        print("scarico", nome, flush=True)
        with urllib.request.urlopen(url, timeout=120) as r, open(zipf, "wb") as f:
            shutil.copyfileobj(r, f)
    with open(zipf, "rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != atteso:
            raise SystemExit(f"{zipf}: impronta diversa da quella attesa")
    zipfile.ZipFile(zipf).extractall(FONTI / nome)
print("fonti pronte in", FONTI)
