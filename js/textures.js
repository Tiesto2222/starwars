// PBR textúra-készletek betöltése (ambientCG, CC0).
// A fájlokat a README szerint kell letölteni ide: assets/textures/<AssetID>/
import * as THREE from 'three';

// ---- ITT állíthatod, melyik készletet és felbontást használja a program ----
export const TEXTURE_SETS = {
  // Az állomás felszíne + gyűrű + célpont (triplanáris, ismétlődésmentes shaderrel)
  hull:   { id: 'MetalPlates001', res: '2K' },
  // A GLB modellek, a vadászgépek és a pilótafülke
  detail: { id: 'Metal009',       res: '1K' },
};

const MAPS = { color: 'Color', normal: 'NormalGL', rough: 'Roughness', metal: 'Metalness' };

function loadFirst(loader, urls) {
  return new Promise(resolve => {
    const next = i => {
      if (i >= urls.length) return resolve(null);
      loader.load(urls[i], t => resolve(t), undefined, () => next(i + 1));
    };
    next(0);
  });
}

// Tartalék 1×1-es textúrák, ha egy fájl hiányzik (a program így is elindul)
function solid(r, g, b, srgb = false) {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
const FALLBACK = {
  color: () => solid(170, 172, 176, true),
  normal: () => solid(128, 128, 255),
  rough: () => solid(140, 140, 140),
  metal: () => solid(230, 230, 230),
};

export async function loadTextureSet(key, renderer, resOverride) {
  const { id } = TEXTURE_SETS[key];
  const res = resOverride || TEXTURE_SETS[key].res;
  const dir = `assets/textures/${id}/`;
  const loader = new THREE.TextureLoader();
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const set = { id, missing: [] };
  await Promise.all(Object.entries(MAPS).map(async ([slot, suffix]) => {
    // ambientCG új és régi fájlnév-konvenciója, ill. a másik felbontás tartaléknak
    const alt = res === '2K' ? '1K' : '2K';
    const urls = [
      `${dir}${id}_${res}-JPG_${suffix}.jpg`,
      `${dir}${id}_${res}_${suffix}.jpg`,
      `${dir}${id}_${alt}-JPG_${suffix}.jpg`,
    ];
    let t = await loadFirst(loader, urls);
    if (!t) { set.missing.push(`${id}_${res}-JPG_${suffix}.jpg`); t = FALLBACK[slot](); }
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    t.colorSpace = slot === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    set[slot] = t;
  }));
  return set;
}

// Egy készlet másolata saját ismétlési aránnyal (a kép nem duplikálódik a memóriában)
export function withRepeat(set, rx, ry = rx) {
  const out = { id: set.id, missing: set.missing };
  for (const k of Object.keys(MAPS)) {
    const t = set[k].clone();
    t.repeat.set(rx, ry);
    t.needsUpdate = true;
    out[k] = t;
  }
  return out;
}
