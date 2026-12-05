// Az állomás felszínének anyaga: valódi PBR textúrák (color/normal/roughness/metalness),
// UV nélkül, világtérben vetítve (triplanáris), ismétlődés elleni trükkökkel:
//  1) sztochasztikus csempézés – a csempék régiónként eltolt változatban jelennek meg,
//     a régióhatárokon kontrasztérzékeny keveréssel (I. Quilez "technique 3" alapján)
//  2) két lépték: közeli (finom panelek) és távoli (óriás panelek), távolság szerint keverve
//  3) makró-variáció: 3D zaj + "kerület"-cellák eltérő tónussal és érdességgel
//  4) procedurális ablakfények, távolságfüggő élsimítással (nincs vibrálás messziről)
import * as THREE from 'three';

export function createStationMaterial(set, opts = {}) {
  const {
    tileNear = 9.0,     // m / csempe – közeli lépték
    tileFar = 75.0,     // m / csempe – távoli lépték
    tint = 0xa4a8b0,
    lights = 1.0,       // ablakfények erőssége (0 = nincs)
    normalScale = 1.0,
    low = false,        // gyengébb gépeken: csak egy lépték
  } = opts;

  const mat = new THREE.MeshStandardMaterial({ color: tint, metalness: 0.6, roughness: 1.0, emissive: 0x000000 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tpColor = { value: set.color };
    shader.uniforms.tpNormal = { value: set.normal };
    shader.uniforms.tpRough = { value: set.rough };
    shader.uniforms.tpMetal = { value: set.metal };
    shader.uniforms.tpNear = { value: 1.0 / tileNear };
    shader.uniforms.tpFar = { value: 1.0 / tileFar };
    shader.uniforms.tpLights = { value: lights };
    shader.uniforms.tpNScale = { value: normalScale };
    if (low) shader.defines = Object.assign(shader.defines || {}, { TP_LOW: '' });

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTpPos;\nvarying vec3 vTpN;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vTpPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTpN = normalize(mat3(modelMatrix) * objectNormal);`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARS)
      .replace('#include <map_fragment>', SAMPLE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * tpR;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * tpM;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tpWN, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += tpE;');
  };
  mat.customProgramCacheKey = () => 'tpStation' + (low ? 'L' : 'H');
  return mat;
}

const PARS = /* glsl */`
uniform sampler2D tpColor, tpNormal, tpRough, tpMetal;
uniform float tpNear, tpFar, tpLights, tpNScale;
varying vec3 vTpPos;
varying vec3 vTpN;

float tpH2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tpH3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float tpN2(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(tpH2(i), tpH2(i+vec2(1,0)), f.x), mix(tpH2(i+vec2(0,1)), tpH2(i+vec2(1,1)), f.x), f.y);
}
float tpN3(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(tpH3(i), tpH3(i+vec3(1,0,0)), f.x), mix(tpH3(i+vec3(0,1,0)), tpH3(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(tpH3(i+vec3(0,0,1)), tpH3(i+vec3(1,0,1)), f.x), mix(tpH3(i+vec3(0,1,1)), tpH3(i+vec3(1,1,1)), f.x), f.y), f.z);
}

// Sztochasztikus mintavétel: mind a 4 térkép ugyanazzal az eltolással és keveréssel
void tpStoch(vec2 uv, vec2 dx, vec2 dy, out vec3 c, out vec3 n, out float r, out float m){
  float l = tpN2(uv * 0.29) * 8.0;
  float ia = floor(l), f = fract(l);
  vec2 oa = sin(vec2(3.0, 7.0) * ia);
  vec2 ob = sin(vec2(3.0, 7.0) * (ia + 1.0));
  vec3 ca = textureGrad(tpColor, uv + oa, dx, dy).rgb;
  vec3 cb = textureGrad(tpColor, uv + ob, dx, dy).rgb;
  float b = smoothstep(0.2, 0.8, f - 0.1 * dot(ca - cb, vec3(1.0)));
  c = mix(ca, cb, b);
  n = mix(textureGrad(tpNormal, uv + oa, dx, dy).xyz, textureGrad(tpNormal, uv + ob, dx, dy).xyz, b) * 2.0 - 1.0;
  r = mix(textureGrad(tpRough, uv + oa, dx, dy).g, textureGrad(tpRough, uv + ob, dx, dy).g, b);
  m = mix(textureGrad(tpMetal, uv + oa, dx, dy).g, textureGrad(tpMetal, uv + ob, dx, dy).g, b);
}

// Egy lépték triplanáris vetítése (whiteout normál-keverés)
void tpLayer(float sc, float w, vec3 P, vec3 dPx, vec3 dPy, vec3 N, vec3 bw, vec3 sg,
             inout vec3 aC, inout vec3 aN, inout float aR, inout float aM){
  vec3 c; vec3 n; float r; float m;
  if (bw.x > 0.01) {
    vec2 uv = vec2(P.z * sg.x, P.y) * sc;
    tpStoch(uv, vec2(dPx.z * sg.x, dPx.y) * sc, vec2(dPy.z * sg.x, dPy.y) * sc, c, n, r, m);
    n.xy *= tpNScale; n.x *= sg.x;
    vec3 t = vec3(n.xy + N.zy, abs(n.z) * N.x);
    float k = bw.x * w; aC += c * k; aN += t.zyx * k; aR += r * k; aM += m * k;
  }
  if (bw.y > 0.01) {
    vec2 uv = vec2(P.x * sg.y, P.z) * sc;
    tpStoch(uv, vec2(dPx.x * sg.y, dPx.z) * sc, vec2(dPy.x * sg.y, dPy.z) * sc, c, n, r, m);
    n.xy *= tpNScale; n.x *= sg.y;
    vec3 t = vec3(n.xy + N.xz, abs(n.z) * N.y);
    float k = bw.y * w; aC += c * k; aN += t.xzy * k; aR += r * k; aM += m * k;
  }
  if (bw.z > 0.01) {
    vec2 uv = vec2(-P.x * sg.z, P.y) * sc;
    tpStoch(uv, vec2(-dPx.x * sg.z, dPx.y) * sc, vec2(-dPy.x * sg.z, dPy.y) * sc, c, n, r, m);
    n.xy *= tpNScale; n.x *= -sg.z;
    vec3 t = vec3(n.xy + N.xy, abs(n.z) * N.z);
    float k = bw.z * w; aC += c * k; aN += t.xyz * k; aR += r * k; aM += m * k;
  }
}
`;

const SAMPLE = /* glsl */`
  vec3 tpN0 = normalize(vTpN);
  vec3 tpBW = pow(abs(tpN0), vec3(8.0)); tpBW /= (tpBW.x + tpBW.y + tpBW.z);
  vec3 tpSG = vec3(tpN0.x < 0.0 ? -1.0 : 1.0, tpN0.y < 0.0 ? -1.0 : 1.0, tpN0.z < 0.0 ? -1.0 : 1.0);
  vec3 tpPx = dFdx(vTpPos), tpPy = dFdy(vTpPos);
  float tpDist = length(vTpPos - cameraPosition);

  vec3 tpC = vec3(0.0); vec3 tpWNacc = vec3(0.0); float tpR = 0.0; float tpM = 0.0;
#ifdef TP_LOW
  float tpWF = 0.0;
#else
  float tpWF = smoothstep(140.0, 900.0, tpDist);
#endif
  if (tpWF < 0.999) tpLayer(tpNear, 1.0 - tpWF, vTpPos, tpPx, tpPy, tpN0, tpBW, tpSG, tpC, tpWNacc, tpR, tpM);
  if (tpWF > 0.001) tpLayer(tpFar, tpWF, vTpPos, tpPx, tpPy, tpN0, tpBW, tpSG, tpC, tpWNacc, tpR, tpM);
  vec3 tpWN = normalize(tpWNacc + tpN0 * 1e-4);

  // makró-variáció: nagy foltok + "kerület"-cellák, hogy messziről se legyen egyforma
  float tpM1 = tpN3(vTpPos / 520.0);
  float tpM2 = tpN3(vTpPos / 110.0 + 17.0);
  float tpCell = tpH3(floor(vTpPos / 180.0));
  float tpMacro = 0.70 + 0.38 * tpM1 + 0.16 * (tpM2 - 0.5) + 0.22 * (tpCell - 0.5);
  tpC *= tpMacro;
  tpR = clamp(tpR * (0.80 + 0.40 * tpM2), 0.06, 1.0);

  diffuseColor.rgb *= tpC;

  // procedurális ablakfények a domináns vetítési síkon
  vec3 tpE = vec3(0.0);
  if (tpLights > 0.0) {
    vec3 a = abs(tpN0);
    vec2 lp = (a.x > a.y && a.x > a.z) ? vTpPos.zy : ((a.y > a.z) ? vTpPos.xz : vTpPos.xy);
    vec2 g = lp / vec2(7.0, 5.0);
    vec2 ci = floor(g); vec2 fl = fract(g);
    float h = tpH2(ci);
    float win = step(0.84, h) * (1.0 - step(0.30, abs(fl.x - 0.5))) * (1.0 - step(0.09, abs(fl.y - 0.5)));
    float region = smoothstep(0.50, 0.72, tpN3(vTpPos / 260.0 + 3.0));
    float px = max(length(fwidth(g)), 1e-4);
    float avg = 0.16 * 0.60 * 0.18;                       // átlagos lefedettség
    float lit = mix(win, avg * 1.6, smoothstep(0.25, 0.9, px));
    vec3 col = (tpH2(ci + 7.3) < 0.75) ? vec3(1.0, 0.72, 0.42) : vec3(0.55, 0.8, 1.0);
    tpE = col * lit * region * tpLights * 2.2;
  }
`;
