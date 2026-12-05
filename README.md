# Ostrom a Citadella ellen – WebXR VR szimuláció (Meta Quest 3)

Egyetlen `index.html` fájl, Three.js + WebXR. Nincs build, nincs telepítés.

## Feltöltés GitHub Pages-re
1. GitHubon: **New repository** → pl. `citadella-vr` → **Public** → Create.
2. **Add file → Upload files** → húzd be az `index.html`-t (és ezt a README-t) → **Commit changes**.
3. **Settings → Pages** → *Source*: `Deploy from a branch` → *Branch*: `main` / `(root)` → **Save**.
4. 1–2 perc múlva az oldal elérhető: `https://<felhasznalonev>.github.io/citadella-vr/`

## Megnézés a Quest 3-on
1. Nyisd meg a fenti címet a Quest **Browser** alkalmazásában.
2. Várd meg, amíg a felirat „Kész!” lesz (a textúrák generálása a headseten 5–15 mp).
3. Nyomd meg az **ENTER VR** gombot. Ülve ajánlott.
4. A szimuláció kb. 100 másodperces, a végén elsötétül és újraindul.

## Megjegyzések
- A WebXR-hez HTTPS kell – a GitHub Pages ezt automatikusan biztosítja.
- A Three.js könyvtárat CDN-ről (unpkg) tölti, ezért internetkapcsolat szükséges.
- A hangok az első kattintásra (ENTER VR) indulnak.
- Asztali böngészőben egérrel húzva lehet körbenézni.
