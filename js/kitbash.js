// GLB kitbash modellek betöltése és klaszterezett, instanced LOD-rendszer.
// A felszínt cellákra (klaszterekre) bontjuk; minden klaszter egy THREE.LOD:
//   0. szint (közel)  : minden modell LOD0 – nagy + közepes + apró elemek
//   1. szint (közepes): nagy és közepes modellek LOD1 – az apró elemek eltűnnek
//   2. szint (messze) : csak a nagy modellek LOD2-je, egyetlen összeolvasztott hálóban
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const KIT = {
  // nagy szerkezetek (40–150 m)
  tower_hab:     { tier: 'L', radius: 34 },
  hangar_block:  { tier: 'L', radius: 60 },
  reactor_stack: { tier: 'L', radius: 42 },
  // közepes elemek (8–45 m)
  vent_array:    { tier: 'M', radius: 14 },
  turret_mount:  { tier: 'M', radius: 9 },
  sensor_mast:   { tier: 'M', radius: 6 },
  pipe_manifold: { tier: 'M', radius: 13 },
  // apró részletek (0,5–30 m): ablakok, csövek, szervizfedelek
  pipe_run:      { tier: 'S', radius: 17 },
  window_wall:   { tier: 'S', radius: 9 },
  hatch_set:     { tier: 'S', radius: 6 },
};

export const LOD_DISTANCES = [0, 1150, 4800];

export async function loadKit(base = 'assets/models/') {
  const loader = new GLTFLoader();
  const kit = {};
  await Promise.all(Object.keys(KIT).map(async name => {
    const gltf = await loader.loadAsync(`${base}${name}.glb`);
    gltf.scene.updateMatrixWorld(true);
    const lods = [];
    gltf.scene.traverse(o => {
      if (!o.isMesh) return;
      const m = /LOD(\d)/.exec(o.name) || /LOD(\d)/.exec(o.parent ? o.parent.name : '');
      const idx = m ? +m[1] : 0;
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
      const e = g.getAttribute('_emit');
      if (e) { g.setAttribute('aEmit', e); g.deleteAttribute('_emit'); }
      else g.setAttribute('aEmit', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
      lods[idx] = g;
    });
    for (let i = 1; i < 3; i++) if (!lods[i]) lods[i] = lods[i - 1];
    kit[name] = { ...KIT[name], lods };
  }));
  return kit;
}

// Közös anyag minden modellhez: PBR textúrák + vertex-szín + világító ablakok (_EMIT)
export function createKitMaterial(set, { emitBoost = 3.0 } = {}) {
  const mat = new THREE.MeshStandardMaterial({
    map: set.color, normalMap: set.normal, roughnessMap: set.rough, metalnessMap: set.metal,
    vertexColors: true, metalness: 0.65, roughness: 1.0,
  });
  mat.onBeforeCompile = shader => {
    shader.uniforms.kitEmit = { value: emitBoost };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aEmit;\nvarying float vEmit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmit = aEmit;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float kitEmit;\nvarying float vEmit;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb * vEmit * kitEmit;
        diffuseColor.rgb *= (1.0 - vEmit);`);
  };
  mat.customProgramCacheKey = () => 'kitMat';
  return mat;
}

/**
 * placements: [{ name, matrix: Matrix4 (az állomás terében), tint: Color, key: 'klaszter-azonosító' }]
 */
export function buildClusters(parent, kit, placements, material) {
  const clusters = new Map();
  for (const p of placements) {
    if (!clusters.has(p.key)) clusters.set(p.key, []);
    clusters.get(p.key).push(p);
  }
  const stats = { clusters: 0, instances: placements.length };
  const tmp = new THREE.Vector3();
  for (const items of clusters.values()) {
    const center = new THREE.Vector3();
    for (const p of items) center.add(tmp.setFromMatrixPosition(p.matrix));
    center.divideScalar(items.length);

    const lod = new THREE.LOD();
    lod.position.copy(center);
    const levels = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
    levels.forEach(l => l.position.copy(center).negate());

    const byName = new Map();
    for (const p of items) {
      if (!byName.has(p.name)) byName.set(p.name, []);
      byName.get(p.name).push(p);
    }
    const farGeos = [];
    for (const [name, list] of byName) {
      const k = kit[name];
      const want = k.tier === 'L' ? [0, 1] : k.tier === 'M' ? [0, 1] : [0];
      for (const lv of want) {
        const im = new THREE.InstancedMesh(k.lods[lv], material, list.length);
        list.forEach((p, i) => { im.setMatrixAt(i, p.matrix); im.setColorAt(i, p.tint); });
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.computeBoundingSphere();
        levels[lv].add(im);
      }
      if (k.tier === 'L') for (const p of list) farGeos.push(k.lods[2].clone().applyMatrix4(p.matrix));
    }
    if (farGeos.length) {
      const merged = mergeGeometries(farGeos, false);
      farGeos.forEach(g => g.dispose());
      if (merged) levels[2].add(new THREE.Mesh(merged, material));
    }
    lod.addLevel(levels[0], LOD_DISTANCES[0], 0.08);
    lod.addLevel(levels[1], LOD_DISTANCES[1], 0.08);
    lod.addLevel(levels[2], LOD_DISTANCES[2], 0.08);
    parent.add(lod);
    stats.clusters++;
  }
  return stats;
}
