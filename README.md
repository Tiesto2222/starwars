# Ostrom a Citadella ellen – WebXR VR (Meta Quest 3)

Three.js + WebXR. Saját tervezésű gépek, állomás és GLB modellek; PBR textúrák az ambientCG-ről (CC0).

## Repó szerkezete
```
index.html
js/main.js              – jelenet, pálya, effektek
js/textures.js          – PBR textúra-betöltő (itt cserélhető a készlet / felbontás)
js/stationMaterial.js   – triplanáris, ismétlődésmentes felszíni shader
js/kitbash.js           – GLB betöltés + klaszterezett instanced LOD
assets/models/*.glb     – 10 saját modell (LOD0/LOD1/LOD2)
assets/textures/MetalPlates001/   – ide kerül 4 JPG (2K)
assets/textures/Metal009/         – ide kerül 4 JPG (1K)
tools/generate_models.py          – a GLB-k forrása (újragenerálható)
```

## 1. Textúrák letöltése (ambientCG, CC0)
| Készlet | Oldal | Letöltendő csomag | Mappa a repóban |
|---|---|---|---|
| Állomás felszíne | https://ambientcg.com/view?id=MetalPlates001 | **2K-JPG** (.zip) | `assets/textures/MetalPlates001/` |
| Modellek, gépek, pilótafülke | https://ambientcg.com/view?id=Metal009 | **1K-JPG** (.zip) | `assets/textures/Metal009/` |

A zipből **csak ezt a 4 fájlt** másold be (a többi – Displacement, NormalDX, AO, .mtlx, .usdc, előnézet – nem kell):
`*_Color.jpg`, `*_NormalGL.jpg`, `*_Roughness.jpg`, `*_Metalness.jpg`

A fájlneveket **ne nevezd át** (pl. `MetalPlates001_2K-JPG_Color.jpg`). A program a régi névformát
(`MetalPlates001_2K_Color.jpg`) is felismeri. Ha egy fájl hiányzik, a szimuláció elindul, és a
betöltő felirat kiírja, melyik hiányzik.

## 2. Feltöltés GitHubra
1. Új nyilvános repó → **Add file → Upload files** → húzd be a teljes mappát (index.html, js, assets, tools).
2. **Settings → Pages** → Branch: `main` / `(root)` → Save.
3. Quest 3 Browser: `https://<felhasználónév>.github.io/<repó>/` → várd meg a „Kész!” feliratot → ENTER VR.
   Ha akadozik: `https://<felhasználónév>.github.io/<repó>/?q=low`

## Licenc
- Kód és GLB modellek: saját munka, CC0.
- Textúrák: ambientCG, CC0 (nem kötelező a forrás feltüntetése, de itt jelezzük).
