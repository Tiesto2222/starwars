// Ostrom a Citadella ellen – WebXR VR szimuláció (Meta Quest 3)
// Saját tervezésű gépek és állomás; PBR textúrák: ambientCG (CC0); modellek: saját GLB (CC0)
// Hangok: saját, Web Audio API-val generált lézer- és robbanáshangok (js/audio.js)
import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { loadTextureSet, withRepeat } from './textures.js';
import { createStationMaterial } from './stationMaterial.js';
import { loadKit, createKitMaterial, buildClusters } from './kitbash.js';
import { LaserAudio } from './audio.js';

const statusEl = document.getElementById('status');
const setStatus = t => { statusEl.textContent = t; };
const tick = () => new Promise(r => setTimeout(r, 30));
const LOW = new URLSearchParams(location.search).get('q') === 'low';

/* ================= Véletlen + zaj (csak a csillagos éghez és a bolygóhoz) ================= */
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const rand = mulberry32(20261205);
const rr = (a,b) => a + (b-a)*rand();
const ri = n => Math.floor(rand()*n);
function hash2(x,y,s){let h=Math.imul(x|0,374761393)^Math.imul(y|0,668265263)^Math.imul(s|0,1442695041);h=Math.imul(h^(h>>>13),1274126177);h^=h>>>16;return (h>>>0)/4294967296;}
function vnoise(x,y,s,p){
  let xi=Math.floor(x), yi=Math.floor(y); const xf=x-xi, yf=y-yi;
  const u=xf*xf*(3-2*xf), v=yf*yf*(3-2*yf); let x1=xi+1;
  if(p){ xi=((xi%p)+p)%p; x1=((x1%p)+p)%p; }
  const a=hash2(xi,yi,s), b=hash2(x1,yi,s), c=hash2(xi,yi+1,s), d=hash2(x1,yi+1,s);
  return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v;
}
function fbm(x,y,s,oct,p){let f=0,a=0.5,fr=1,n=0;for(let i=0;i<oct;i++){f+=a*vnoise(x*fr,y*fr,s+i*31,p?p*fr:0);n+=a;fr*=2;a*=0.5;}return f/n;}
function cv(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return [c,c.getContext('2d')];}

/* ================= Renderer / scene ================= */
const renderer = new THREE.WebGLRenderer({antialias:true, logarithmicDepthBuffer:true, powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local');
renderer.xr.setFoveation(1.0);
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth/window.innerHeight, 0.05, 600000);
const rig = new THREE.Group();
scene.add(rig); rig.add(camera);
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth/window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const R = 3000;                      // állomás sugara (m)
const D2R = Math.PI/180;
const V = (x,y,z) => new THREE.Vector3(x,y,z);
const Yaxis = V(0,1,0), Zaxis = V(0,0,1);
const sunDir = V(0.8,0.45,0.35).normalize();

/* ================= Hang ================= */
const audio = new LaserAudio();
const startAudio = () => audio.start();
document.addEventListener('click', startAudio);
renderer.xr.addEventListener('sessionstart', startAudio);
const LP=V(0,0,0), LF=V(0,0,0), LU=V(0,0,0), LQ=new THREE.Quaternion();
function updateListener(){
  if(!audio.ctx) return;
  const cam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
  cam.getWorldPosition(LP); cam.getWorldQuaternion(LQ);
  LF.set(0,0,-1).applyQuaternion(LQ); LU.set(0,1,0).applyQuaternion(LQ);
  audio.updateListener(LP, LF, LU);
}
const rigToWorld = p => rig.localToWorld(p.clone());

/* ================= Égbolt, bolygó, sprite-ok (procedurális – nem fémfelületek) ================= */
function makeSpaceTexture(){
  const w=512,h=256; const [lc,lg]=cv(w,h); const id=lg.createImageData(w,h); const d=id.data;
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const u=x/w, v=y/h;
    const off=v-0.5-0.13*Math.sin(u*Math.PI*2+0.6);
    const band=Math.exp(-(off*off)/(2*0.07*0.07));
    const n=fbm(u*6,v*3,11,6,6), n2=fbm(u*12,v*6,47,5,12), dust=fbm(u*24,v*12,91,4,24);
    const dens=Math.max(0,n*1.6-0.62)*(0.25+band*1.3);
    const lane=Math.max(0,1-Math.max(0,dust*1.8-0.7)*band*1.5);
    const i=(y*w+x)*4;
    d[i]  =Math.min(255,3+dens*(120*n2+40)*lane+band*14*lane);
    d[i+1]=Math.min(255,4+dens*(50*n2+30)*lane+band*12*lane);
    d[i+2]=Math.min(255,9+dens*(90+60*(1-n2))*lane+band*18*lane);
    d[i+3]=255;
  }
  lg.putImageData(id,0,0);
  const W=4096,H=2048; const [c,g]=cv(W,H);
  g.imageSmoothingEnabled=true; g.imageSmoothingQuality='high'; g.drawImage(lc,0,0,W,H);
  for(let k=0;k<16000;k++){
    const u=rand(), v=rand();
    const off=v-0.5-0.13*Math.sin(u*Math.PI*2+0.6);
    const band=Math.exp(-(off*off)/(2*0.09*0.09));
    if(rand()>0.25+0.75*band) continue;
    const b=Math.pow(rand(),4), x=u*W, y=v*H, t=rand();
    const col=t<0.15?'255,210,170':t<0.35?'180,205,255':'245,245,255';
    g.fillStyle=`rgba(${col},${0.25+0.75*b})`;
    const s=0.8+b*1.6; g.fillRect(x,y,s,s);
    if(b>0.55){const r=3+b*7;const gr=g.createRadialGradient(x,y,0,x,y,r);gr.addColorStop(0,`rgba(${col},${0.5*b})`);gr.addColorStop(1,`rgba(${col},0)`);g.fillStyle=gr;g.fillRect(x-r,y-r,2*r,2*r);}
  }
  const tex=new THREE.CanvasTexture(c); tex.colorSpace=THREE.SRGBColorSpace; tex.mapping=THREE.EquirectangularReflectionMapping;
  return tex;
}
function makePlanetTexture(){
  const w=1024,h=512; const [c,g]=cv(w,h); const id=g.createImageData(w,h); const d=id.data;
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const u=x/w, v=y/h;
    const warp=fbm(u*8,v*4,7,4,8);
    const lat=v+(warp-0.5)*0.07;
    const bands=Math.sin(lat*Math.PI*18+fbm(u*4,v*12,3,3,4)*4);
    const t=0.5+0.5*bands, fine=fbm(u*32,v*16,19,3,32);
    const pole=Math.pow(Math.abs(v-0.5)*2,3); const k=(1-pole*0.55);
    const i=(y*w+x)*4;
    d[i]=(120+76*t+fine*24)*k; d[i+1]=(92+78*t+fine*20)*k; d[i+2]=(72+68*t+fine*18)*k*1.02; d[i+3]=255;
  }
  g.putImageData(id,0,0);
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; return t;
}
function makeGlowTexture(){
  const S=128; const [c,g]=cv(S,S); const gr=g.createRadialGradient(S/2,S/2,0,S/2,S/2,S/2);
  gr.addColorStop(0,'rgba(255,255,255,1)'); gr.addColorStop(0.18,'rgba(255,255,255,0.75)');
  gr.addColorStop(0.45,'rgba(255,255,255,0.18)'); gr.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle=gr; g.fillRect(0,0,S,S); return new THREE.CanvasTexture(c);
}
function makeExplosionTexture(){
  const S=256; const [c,g]=cv(S,S);
  for(let k=0;k<70;k++){ const a=rand()*Math.PI*2, r=Math.pow(rand(),1.5)*70; const x=S/2+Math.cos(a)*r, y=S/2+Math.sin(a)*r, rad=rr(18,55);
    const gr=g.createRadialGradient(x,y,0,x,y,rad); const hot=1-r/70;
    gr.addColorStop(0,`rgba(255,${Math.floor(170+85*hot)},${Math.floor(60+170*hot*hot)},${0.35+0.4*hot})`); gr.addColorStop(1,'rgba(255,90,10,0)');
    g.fillStyle=gr; g.fillRect(x-rad,y-rad,rad*2,rad*2); }
  const gr=g.createRadialGradient(S/2,S/2,0,S/2,S/2,S/2); gr.addColorStop(0,'rgba(255,255,240,1)'); gr.addColorStop(0.25,'rgba(255,220,150,0.6)'); gr.addColorStop(1,'rgba(255,120,40,0)');
  g.globalCompositeOperation='lighter'; g.fillStyle=gr; g.fillRect(0,0,S,S);
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; return t;
}
function makeSmokeTexture(){
  const S=128; const [c,g]=cv(S,S);
  for(let k=0;k<40;k++){ const a=rand()*Math.PI*2, r=rand()*30; const x=S/2+Math.cos(a)*r, y=S/2+Math.sin(a)*r, rad=rr(14,34);
    const gr=g.createRadialGradient(x,y,0,x,y,rad); const l=60+ri(50); gr.addColorStop(0,`rgba(${l},${l},${l+5},0.25)`); gr.addColorStop(1,`rgba(${l},${l},${l},0)`);
    g.fillStyle=gr; g.fillRect(x-rad,y-rad,rad*2,rad*2); }
  return new THREE.CanvasTexture(c);
}

/* ================= Globális objektumok ================= */
let glowTex, explTex, smokeTex, detSet, hullSet, stationMat;
const P=V(0,0,0), TAN=V(0,0,0), UP=V(0,1,0), RAD=V(0,0,0), LOOK=V(0,0,0), FWD=V(0,0,-1), RIGHT=V(1,0,0), RUP=V(0,1,0);
const M4=new THREE.Matrix4(), Q=new THREE.Quaternion(), TMP=V(0,0,0), TMP2=V(0,0,0);

function glowSprite(color, scale, opacity=1){
  const m=new THREE.SpriteMaterial({map:glowTex,color,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,opacity,toneMapped:false});
  const s=new THREE.Sprite(m); s.scale.setScalar(scale); return s;
}
// th: szög a pálya mentén (fok), lat: oldalirányú eltolás méterben
function surfDir(thDeg, lat){ const th=thDeg*D2R, ph=lat/R; return V(Math.sin(ph), Math.sin(th)*Math.cos(ph), Math.cos(th)*Math.cos(ph)); }
// helyi bázis a felszínen: X = pálya menti irány, Y = felfelé
function surfFrame(thDeg, lat, yaw, alt=0){
  const th=thDeg*D2R;
  const up=surfDir(thDeg,lat);
  const along=V(0, Math.cos(th), -Math.sin(th)).normalize();
  const side=new THREE.Vector3().crossVectors(along, up).normalize();
  const x=along.clone().applyAxisAngle(up,yaw), z=side.clone().applyAxisAngle(up,yaw);
  const m=new THREE.Matrix4().makeBasis(x, up, z);
  m.setPosition(up.clone().multiplyScalar(R+alt));
  return m;
}

/* ---------- PBR anyagok a gépekhez ---------- */
function pbrMat(set, color, rep=2, extra={}){
  const s=withRepeat(set, rep);
  return new THREE.MeshStandardMaterial(Object.assign({map:s.color, normalMap:s.normal, roughnessMap:s.rough, metalnessMap:s.metal, color, metalness:0.6, roughness:1}, extra));
}

/* ---------- Saját tervezésű vadászgép ---------- */
let wingGeoR, wingGeoL, fighterMats;
function buildWingGeos(){
  const sh=new THREE.Shape(); sh.moveTo(0.6,-1); sh.lineTo(6.6,0.6); sh.lineTo(6.6,2.0); sh.lineTo(0.6,3.2); sh.lineTo(0.6,-1);
  wingGeoR=new THREE.ExtrudeGeometry(sh,{depth:0.18,bevelEnabled:false}); wingGeoR.rotateX(Math.PI/2); wingGeoR.translate(0,0.09,0);
  wingGeoL=wingGeoR.clone(); wingGeoL.scale(-1,1,1);
  fighterMats={
    hull: pbrMat(detSet, 0xd9d5cc, 2, {metalness:0.55}),
    hullDS: pbrMat(detSet, 0xd9d5cc, 0.25, {metalness:0.55, side:THREE.DoubleSide}),
    dark: pbrMat(detSet, 0x3a3d44, 2),
  };
}
function createFighter(accent){
  const g=new THREE.Group(); const glows=[];
  const {hull,hullDS,dark}=fighterMats;
  const acc=pbrMat(detSet, accent, 1, {metalness:0.3});
  const glass=new THREE.MeshStandardMaterial({color:0x0a1020,metalness:0.95,roughness:0.08});
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.55,1.0,8,14).rotateX(-Math.PI/2),hull));
  const nose=new THREE.Mesh(new THREE.ConeGeometry(0.55,2.6,14).rotateX(-Math.PI/2),hull); nose.position.z=-5.3; g.add(nose);
  const canopy=new THREE.Mesh(new THREE.SphereGeometry(0.62,18,12),glass); canopy.scale.set(1,0.65,2); canopy.position.set(0,0.55,-1.6); g.add(canopy);
  const stripe=new THREE.Mesh(new THREE.BoxGeometry(0.3,0.05,3.2),acc); stripe.position.set(0,0.99,1.6); g.add(stripe);
  for(const s of [-1,1]){
    const w=new THREE.Mesh(s>0?wingGeoR:wingGeoL,hullDS); w.rotation.z=s*0.07; w.position.y=-0.15; g.add(w);
    const st=new THREE.Mesh(new THREE.BoxGeometry(1.6,0.2,0.5),acc); st.position.set(s*4.6,-0.15+s*0.07*4.6,1.6); st.rotation.z=s*0.07; g.add(st);
    const eng=new THREE.Mesh(new THREE.CylinderGeometry(0.5,0.62,3.6,14).rotateX(-Math.PI/2),dark); eng.position.set(s*1.35,0,3.3); g.add(eng);
    const noz=new THREE.Mesh(new THREE.CircleGeometry(0.44,18),new THREE.MeshBasicMaterial({color:0xaad8ff,toneMapped:false})); noz.position.set(s*1.35,0,5.11); g.add(noz);
    const gl=glowSprite(0x6fb6ff,3.6); gl.position.set(s*1.35,0,5.6); g.add(gl); glows.push(gl);
    const pod=new THREE.Mesh(new THREE.CylinderGeometry(0.18,0.2,2.6,8).rotateX(-Math.PI/2),dark); pod.position.set(s*6.7,-0.15+s*0.07*6.7,1.3); g.add(pod);
    const nav=glowSprite(s<0?0xff3030:0x30ff60,0.9); nav.position.set(s*6.75,-0.15+s*0.07*6.7,0); g.add(nav);
  }
  const fin=new THREE.Mesh(new THREE.BoxGeometry(0.12,1.7,2.2),hull); fin.position.set(0,1.2,3.2); fin.rotation.x=0.4; g.add(fin);
  return {obj:g,glows};
}
/* ---------- Saját tervezésű ellenséges elfogó ---------- */
function createEnemy(){
  const g=new THREE.Group(); const glows=[];
  const m=fighterMats.dark;
  const body=new THREE.Mesh(new THREE.OctahedronGeometry(1.6,0),m); body.scale.set(1,0.45,3.2); g.add(body);
  for(const s of [-1,1]){
    const w=new THREE.Mesh(new THREE.BoxGeometry(5,0.12,1.8),m); w.position.set(s*3,0,1.2); w.rotation.y=s*0.45; g.add(w);
    const b=new THREE.Mesh(new THREE.BoxGeometry(0.12,1.8,1.6),m); b.position.set(s*5.2,0,2.4); g.add(b);
  }
  const eye=glowSprite(0xff2a1a,1.4); eye.position.set(0,0.3,-4.4); g.add(eye);
  const eng=glowSprite(0xff6a20,4.5); eng.position.set(0,0,5.2); g.add(eng); glows.push(eng);
  g.visible=false; return {obj:g,glows,active:false};
}

/* ================= Lézerek és robbanások (poolok) ================= */
const bolts=[], explosions=[];
let boltMats;
function initPools(){
  const core=new THREE.CylinderGeometry(0.16,0.16,9,6,1,true).rotateX(Math.PI/2);
  const halo=new THREE.CylinderGeometry(0.55,0.55,10,8,1,true).rotateX(Math.PI/2);
  const mk=(c,o)=>new THREE.MeshBasicMaterial({color:c,toneMapped:false,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,opacity:o});
  boltMats={blue:[mk(0xd8f4ff,1),mk(0x2f9bff,0.4)], orange:[mk(0xffe6c0,1),mk(0xff5a10,0.45)]};
  for(let i=0;i<160;i++){
    const g=new THREE.Group(); const a=new THREE.Mesh(core,boltMats.blue[0]); const b=new THREE.Mesh(halo,boltMats.blue[1]);
    g.add(a,b); g.visible=false; scene.add(g);
    bolts.push({mesh:g,core:a,halo:b,vel:V(0,0,0),life:0,active:false});
  }
  for(let i=0;i<70;i++){
    const m=new THREE.SpriteMaterial({map:explTex,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,toneMapped:false});
    const s=new THREE.Sprite(m); s.visible=false; scene.add(s);
    explosions.push({spr:s,active:false,age:0,life:1,size:10,smoke:false});
  }
}
function spawnBolt(parent, from, to, speed, color='blue', scale=1, life=3){
  const b=bolts.find(b=>!b.active); if(!b) return;
  b.active=true; b.life=life; parent.add(b.mesh); b.mesh.visible=true;
  b.core.material=boltMats[color][0]; b.halo.material=boltMats[color][1];
  b.mesh.position.copy(from); TMP.copy(to).sub(from).normalize();
  b.vel.copy(TMP).multiplyScalar(speed); b.mesh.quaternion.setFromUnitVectors(Zaxis,TMP); b.mesh.scale.setScalar(scale);
}
function spawnExplosion(parent, pos, size, life=1.2, smoke=false){
  const e=explosions.find(e=>!e.active); if(!e) return;
  e.active=true; e.age=0; e.life=life; e.size=size; e.smoke=smoke;
  const m=e.spr.material;
  if(smoke){ m.map=smokeTex; m.blending=THREE.NormalBlending; m.color.setRGB(0.55,0.55,0.6); }
  else { m.map=explTex; m.blending=THREE.AdditiveBlending; m.color.setRGB(1,1,1); }
  m.rotation=rand()*Math.PI*2; m.needsUpdate=true;
  parent.add(e.spr); e.spr.position.copy(pos); e.spr.visible=true; e.spr.scale.setScalar(size*0.3);
}
function boom(parent,pos,size,life=1.2){ spawnExplosion(parent,pos,size,life,false); spawnExplosion(parent,pos,size*1.3,life*2.6,true); }

/* ================= Időzítők ================= */
const timers=[];
const after=(t,fn)=>timers.push({t,fn});

/* ================= Világ felépítése ================= */
let curve, L, station, targetGroup, targetTopMesh, targetGlow, targetBands=[], targetFire, TARGET_TOP, flashLight;
let turretPos=[], antennaPts, wingmen=[], enemies=[], cockpit, hudCtx, hudTex, radarCtx, radarTex, holo, fadeMesh, planet;
const MUZZLES=[V(-6.62,-0.44,-1.9), V(6.62,-0.44,-1.9)];   // saját szárnyvégi lézerágyúk (rig-térben)
const muzzleFlash=[];
let muzzleSide=0;
const TARGET_TH=44, TARGET_LAT=170;

async function init(){
  setStatus('Égbolt generálása…'); await tick();
  glowTex=makeGlowTexture(); explTex=makeExplosionTexture(); smokeTex=makeSmokeTexture();
  const space=makeSpaceTexture(); scene.background=space;
  const pmrem=new THREE.PMREMGenerator(renderer); scene.environment=pmrem.fromEquirectangular(space).texture;

  { const n=2500, arr=new Float32Array(n*3); for(let i=0;i<n;i++){ const v=V(rr(-1,1),rr(-1,1),rr(-1,1)).normalize().multiplyScalar(450000); arr.set([v.x,v.y,v.z],i*3); }
    const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.BufferAttribute(arr,3));
    scene.add(new THREE.Points(g,new THREE.PointsMaterial({color:0xffffff,size:1.6,sizeAttenuation:false,toneMapped:false}))); }

  const sun=new THREE.DirectionalLight(0xfff1e0,3.4); sun.position.copy(sunDir).multiplyScalar(1000); scene.add(sun);
  scene.add(new THREE.HemisphereLight(0x5a6a90,0x141418,0.35));
  const sunCore=glowSprite(0xfff6e0,26000); sunCore.position.copy(sunDir).multiplyScalar(400000); scene.add(sunCore);
  const sunHalo=glowSprite(0xffd8a0,90000,0.5); sunHalo.position.copy(sunDir).multiplyScalar(410000); scene.add(sunHalo);
  flashLight=new THREE.PointLight(0xffb070,0,4000,0); scene.add(flashLight);

  planet=new THREE.Mesh(new THREE.SphereGeometry(42000,96,64),new THREE.MeshStandardMaterial({map:makePlanetTexture(),roughness:1,metalness:0}));
  planet.position.set(-110000,-30000,-170000); planet.rotation.z=0.3; scene.add(planet);
  const atm=glowSprite(0x7fa8ff,98000,0.35); atm.position.copy(planet.position).multiplyScalar(1.02); scene.add(atm);

  setStatus('PBR textúrák betöltése…'); await tick();
  [hullSet, detSet] = await Promise.all([
    loadTextureSet('hull', renderer, LOW ? '1K' : null),
    loadTextureSet('detail', renderer),
  ]);
  const missing=[...hullSet.missing, ...detSet.missing];

  setStatus('GLB modellek betöltése…'); await tick();
  let kit=null;
  try { kit = await loadKit(); } catch(e){ console.error(e); }

  setStatus('Állomás felépítése…'); await tick();
  station=new THREE.Group(); scene.add(station);
  stationMat=createStationMaterial(hullSet, { low: LOW });
  station.add(new THREE.Mesh(new THREE.SphereGeometry(R,256,128),stationMat));
  const ringMat=createStationMaterial(hullSet, { tileNear:6, tileFar:40, tint:0x8e9299, lights:0.6, low: LOW });
  const ring=new THREE.Mesh(new THREE.TorusGeometry(R*1.2,50,24,256),ringMat); ring.rotation.x=Math.PI/2; station.add(ring);
  const lightMat=new THREE.MeshBasicMaterial({color:0x5fc8ff,toneMapped:false});
  for(const yy of [-34,34]){ const l=new THREE.Mesh(new THREE.TorusGeometry(R*1.2+30,4,6,256),lightMat); l.rotation.x=Math.PI/2; l.position.y=yy; station.add(l); }
  for(let i=0;i<12;i++){ const a=i/12*Math.PI*2; const sp=new THREE.Mesh(new THREE.BoxGeometry(40,30,R*0.24),ringMat);
    sp.position.set(Math.sin(a)*R*1.09,0,Math.cos(a)*R*1.09); sp.rotation.y=a; station.add(sp); }
  for(const s of [1,-1]){ const sp=new THREE.Mesh(new THREE.CylinderGeometry(15,70,1000,16),ringMat); sp.position.y=s*(R+450); if(s<0) sp.rotation.x=Math.PI; station.add(sp);
    const lt=glowSprite(0xff4030,120); lt.position.y=s*(R+960); station.add(lt); }

  buildTarget(ringMat);
  let kitStats=null;
  if(kit){ setStatus('Felszíni szerkezetek elhelyezése (LOD-klaszterek)…'); await tick(); kitStats=populateSurface(kit); }

  setStatus('Vadászgépek építése…'); await tick();
  buildWingGeos();
  const accents=[0xc0392b,0xe0a020,0x2e86c1], bases=[V(-24,-5,-38),V(28,2,-55),V(-52,7,-80)];
  for(let i=0;i<3;i++){ const f=createFighter(accents[i]); f.base=bases[i]; f.obj.position.copy(bases[i]); rig.add(f.obj); wingmen.push(f); }
  for(let i=0;i<3;i++){ const e=createEnemy(); rig.add(e.obj); enemies.push(e); }

  buildCockpit();
  buildPath();
  initPools();

  fadeMesh=new THREE.Mesh(new THREE.SphereGeometry(4,16,12),new THREE.MeshBasicMaterial({color:0x000000,side:THREE.BackSide,transparent:true,opacity:1,depthTest:false,depthWrite:false}));
  fadeMesh.renderOrder=9999; rig.add(fadeMesh);

  resetRun();
  let msg='Kész! Nyomd meg az ENTER VR gombot.';
  if(kitStats) msg+=` (${kitStats.instances} modell, ${kitStats.clusters} LOD-klaszter)`;
  if(!kit) msg+=' FIGYELEM: a GLB modellek nem töltődtek be (assets/models/).';
  if(missing.length) msg+=' HIÁNYZÓ TEXTÚRÁK: '+missing.join(', ');
  setStatus(msg);
  const clock=new THREE.Clock();
  renderer.setAnimationLoop(()=>{ const dt=Math.min(clock.getDelta(),0.05); update(dt); renderer.render(scene,camera); });
}

/* ---------- Felszín: három méretszint, ütközésmentes elhelyezés, klaszterek ---------- */
function populateSurface(kit){
  const placements=[];
  const grid=new Map(); const CELL=60;
  const occupied=(x,y,r)=>{
    const cx=Math.floor(x/CELL), cy=Math.floor(y/CELL), n=Math.ceil((r+90)/CELL);
    for(let i=-n;i<=n;i++) for(let j=-n;j<=n;j++){
      const l=grid.get((cx+i)+','+(cy+j)); if(!l) continue;
      for(const c of l) if((c.x-x)**2+(c.y-y)**2 < (c.r+r)**2) return true;
    }
    return false;
  };
  const mark=(x,y,r)=>{ const k=Math.floor(x/CELL)+','+Math.floor(y/CELL); if(!grid.has(k)) grid.set(k,[]); grid.get(k).push({x,y,r}); };
  const tX=TARGET_TH*D2R*R; mark(tX, TARGET_LAT, 110);
  const tint=new THREE.Color();

  function place(name, count, thMin, thMax, latMin, latMax, opts={}){
    const r=kit[name].radius; let made=0, tries=0;
    while(made<count && tries<count*25){
      tries++;
      const th=rr(thMin,thMax); const s=rand()<0.5?-1:1; const lat=s*rr(latMin,latMax);
      const x=th*D2R*R;
      if(occupied(x,lat,r)) continue;
      mark(x,lat,r);
      const yaw=(opts.freeYaw? rr(0,Math.PI*2) : ri(4)*Math.PI/2) + (opts.jitter? rr(-0.08,0.08):0);
      const m=surfFrame(th,lat,yaw, opts.sink??-0.5);
      if(opts.scale){ const k=rr(opts.scale[0],opts.scale[1]); m.scale(V(k,opts.scaleY? rr(opts.scaleY[0],opts.scaleY[1])*k:k,k)); }
      const l=rr(0.75,1.12); tint.setRGB(l, l, l*rr(0.98,1.05));
      placements.push({name, matrix:m, tint:tint.clone(), key:Math.floor(th/7)+'_'+Math.floor((lat+2000)/800)});
      if(opts.onPlace) opts.onPlace(m);
      made++;
    }
  }
  // 1) NAGY szerkezetek – a pálya alatti folyosót szabadon hagyják
  place('reactor_stack', 46, 4, 66, 230, 1750, {scale:[0.85,1.3]});
  place('tower_hab', 150, 4, 66, 150, 1750, {scale:[0.75,1.25], scaleY:[0.8,1.35]});
  place('hangar_block', 130, 4, 66, 45, 1750, {scale:[0.8,1.15]});
  // 2) KÖZEPES elemek
  const tPos=V(0,0,0);
  place('turret_mount', 480, 4, 64, 0, 540, {freeYaw:true, onPlace:m=>turretPos.push(tPos.set(0,9,0).applyMatrix4(m).clone())});
  const tops=[];
  place('sensor_mast', 120, 4, 64, 40, 1100, {freeYaw:true, scale:[0.8,1.4], onPlace:m=>tops.push(V(0,45.6,0).applyMatrix4(m))});
  place('vent_array', 650, 4, 66, 0, 1100, {});
  place('pipe_manifold', 480, 4, 66, 0, 1100, {});
  // 3) APRÓ részletek – a pálya közelében, hogy közelről is legyen léptékérzet
  place('window_wall', 1300, 4, 62, 0, 480, {jitter:true});
  place('hatch_set', 2000, 4, 62, 0, 480, {freeYaw:true});
  // csővezetékek láncban (egymás után illesztett 32 m-es szakaszok)
  let chains=0;
  for(let c=0;c<200 && chains<160;c++){
    const th0=rr(4,60), lat=(rand()<0.5?-1:1)*rr(0,460); const len=3+ri(5); let ok=true;
    const xs=[]; for(let k=0;k<len;k++){ const th=th0+k*32/(R*D2R); const x=th*D2R*R; if(occupied(x,lat,15)){ok=false;break;} xs.push([th,x]); }
    if(!ok) continue;
    for(const [th,x] of xs){ mark(x,lat,15); const l=rr(0.8,1.05); tint.setRGB(l,l,l);
      placements.push({name:'pipe_run', matrix:surfFrame(th,lat,0,0), tint:tint.clone(), key:Math.floor(th/7)+'_'+Math.floor((lat+2000)/800)}); }
    chains++;
  }

  const kitMat=createKitMaterial(detSet);
  const stats=buildClusters(station, kit, placements, kitMat);

  const arr=new Float32Array(tops.length*3); tops.forEach((t,i)=>arr.set([t.x,t.y,t.z],i*3));
  const ag=new THREE.BufferGeometry(); ag.setAttribute('position',new THREE.BufferAttribute(arr,3));
  antennaPts=new THREE.Points(ag,new THREE.PointsMaterial({map:glowTex,color:0xff3020,size:16,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false}));
  station.add(antennaPts);
  return stats;
}

function buildTarget(mat){
  const d=surfDir(TARGET_TH,TARGET_LAT);
  targetGroup=new THREE.Group(); targetGroup.position.copy(d).multiplyScalar(R); targetGroup.quaternion.setFromUnitVectors(Yaxis,d);
  const base=new THREE.Mesh(new THREE.CylinderGeometry(45,62,40,32),mat); base.position.y=20; targetGroup.add(base);
  const col=new THREE.Mesh(new THREE.CylinderGeometry(26,34,150,32),mat); col.position.y=95; targetGroup.add(col);
  for(const y of [60,100,140]){ const b=new THREE.Mesh(new THREE.TorusGeometry(31,2.5,8,40),new THREE.MeshBasicMaterial({color:0x66e0ff,toneMapped:false})); b.rotation.x=Math.PI/2; b.position.y=y; targetGroup.add(b); targetBands.push(b); }
  targetTopMesh=new THREE.Mesh(new THREE.SphereGeometry(24,24,16),new THREE.MeshBasicMaterial({color:0xaaf0ff,toneMapped:false})); targetTopMesh.position.y=185; targetGroup.add(targetTopMesh);
  targetGlow=glowSprite(0x55ccff,280); targetGlow.position.y=185; targetGroup.add(targetGlow);
  targetFire=glowSprite(0xff7a30,160,0); targetFire.position.y=160; targetGroup.add(targetFire);
  station.add(targetGroup);
  TARGET_TOP=d.clone().multiplyScalar(R+185);
}

function buildPath(){
  const surf=(th,alt,lat=0)=>{ const d=surfDir(th,lat); return d.multiplyScalar(R+alt); };
  const pts=[V(3000,2600,36000),V(1900,1900,24000),V(900,1400,14000),V(250,1050,7200),surf(7,420),surf(10,220),surf(13,110)];
  for(let th=16;th<=50;th+=3) pts.push(surf(th,95));
  pts.push(surf(54,160),surf(58,350),surf(63,750),surf(69,1400),surf(76,2200),surf(84,3200));
  curve=new THREE.CatmullRomCurve3(pts,false,'centripetal'); curve.arcLengthDivisions=6000; L=curve.getLength();
}

function buildCockpit(){
  cockpit=new THREE.Group(); rig.add(cockpit);
  const mat=pbrMat(detSet, 0x50545c, 0.5);
  const dark=pbrMat(detSet, 0x1c1e22, 0.5, {roughness:1.2});
  const hull=pbrMat(detSet, 0xd9d5cc, 1, {metalness:0.55, side:THREE.DoubleSide});
  const add=(geo,m,x,y,z,rx=0,ry=0,rz=0)=>{ const o=new THREE.Mesh(geo,m); o.position.set(x,y,z); o.rotation.set(rx,ry,rz); cockpit.add(o); return o; };
  add(new THREE.BoxGeometry(1.1,0.16,0.45),mat,0,-0.44,-0.64,0.35);
  add(new THREE.BoxGeometry(1.15,0.04,0.22),dark,0,-0.29,-0.74,-0.1);
  for(const s of [-1,1]){
    add(new THREE.BoxGeometry(0.12,0.1,1.5),mat,s*0.62,-0.34,-0.15);
    const con=add(new THREE.BoxGeometry(0.22,0.12,0.6),mat,s*0.46,-0.52,-0.12);
    for(let i=0;i<10;i++){ const b=new THREE.Mesh(new THREE.BoxGeometry(0.018,0.008,0.018),new THREE.MeshBasicMaterial({color:[0xff4040,0x40ff80,0xffc040,0x40c0ff][ri(4)],toneMapped:false}));
      b.position.set(rr(-0.08,0.08),0.062,rr(-0.25,0.25)); con.add(b); }
  }
  const bowF=add(new THREE.TorusGeometry(0.8,0.022,8,48,Math.PI),dark,0,-0.3,-0.66,-0.5);
  const bowR=add(new THREE.TorusGeometry(0.84,0.025,8,48,Math.PI),dark,0,-0.3,0.4,0.2);
  const rail=(a,b,r)=>{ const len=a.distanceTo(b); const o=new THREE.Mesh(new THREE.CylinderGeometry(r,r,len,8),dark); o.position.copy(a).add(b).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(Yaxis,TMP.copy(b).sub(a).normalize()); cockpit.add(o); };
  rig.updateMatrixWorld(true);
  for(const a of [Math.PI/2, Math.PI*0.2, Math.PI*0.8]) rail(cockpit.worldToLocal(bowF.localToWorld(V(Math.cos(a)*0.8,Math.sin(a)*0.8,0))),cockpit.worldToLocal(bowR.localToWorld(V(Math.cos(a)*0.84,Math.sin(a)*0.84,0))),0.014);
  add(new THREE.CylinderGeometry(0.15,0.62,3.2,18).rotateX(-Math.PI/2),hull,0,-0.66,-2.45);
  add(new THREE.BoxGeometry(1.35,0.38,2.4),hull,0,-0.8,0.1);
  for(const s of [-1,1]){
    const w=new THREE.Mesh(s>0?wingGeoR:wingGeoL,fighterMats.hullDS); w.position.set(0,-0.9,0.8); w.rotation.z=s*0.07; cockpit.add(w);
    add(new THREE.CylinderGeometry(0.5,0.62,3.6,14).rotateX(-Math.PI/2),fighterMats.dark,s*1.35,-0.85,3.9);
    const gl=glowSprite(0x6fb6ff,3.6); gl.position.set(s*1.35,-0.85,6.2); cockpit.add(gl);
    // szárnyvégi lézerágyú: ház + cső + torkolattűz
    const m=MUZZLES[s<0?0:1];
    add(new THREE.CylinderGeometry(0.2,0.22,1.6,10).rotateX(-Math.PI/2),fighterMats.dark,m.x,m.y,1.9);
    add(new THREE.CylinderGeometry(0.07,0.09,2.8,8).rotateX(-Math.PI/2),dark,m.x,m.y,-0.4);
    add(new THREE.CylinderGeometry(0.11,0.11,0.25,8).rotateX(-Math.PI/2),fighterMats.dark,m.x,m.y,m.z+0.15);
    const fl=glowSprite(0x9fdcff,2.6,0); fl.position.copy(m); cockpit.add(fl); muzzleFlash.push(fl);
  }
  const [hc,hg]=cv(1024,512); hudCtx=hg; hudTex=new THREE.CanvasTexture(hc); hudTex.colorSpace=THREE.SRGBColorSpace; hudTex.anisotropy=renderer.capabilities.getMaxAnisotropy();
  add(new THREE.PlaneGeometry(0.36,0.18),new THREE.MeshBasicMaterial({map:hudTex,toneMapped:false}),0,-0.33,-0.53,-0.55);
  const [rc,rg]=cv(512,512); radarCtx=rg; radarTex=new THREE.CanvasTexture(rc); radarTex.colorSpace=THREE.SRGBColorSpace;
  add(new THREE.PlaneGeometry(0.17,0.17),new THREE.MeshBasicMaterial({map:radarTex,toneMapped:false}),-0.31,-0.34,-0.55,-0.55,0.3);
  holo=new THREE.Group(); holo.position.set(0.31,-0.27,-0.56); cockpit.add(holo);
  const hm=new THREE.MeshBasicMaterial({color:0x4fe0ff,wireframe:true,transparent:true,opacity:0.55,blending:THREE.AdditiveBlending,toneMapped:false,depthWrite:false});
  holo.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.04,2),hm));
  const hr=new THREE.Mesh(new THREE.TorusGeometry(0.05,0.002,4,40),hm); hr.rotation.x=Math.PI/2; holo.add(hr);
  const pl=new THREE.PointLight(0x9fc0ff,1.2,2.5,2); pl.position.set(0,0.15,-0.25); cockpit.add(pl);
}

/* ---------- Saját fegyver: váltakozó bal/jobb szárnyágyú ---------- */
// space: 'rig' – a cél a rig terében van (pl. elfogó); 'world' – világtérben (felszín, célpont)
function playerFire(space, aim, shots=3, gap=0.11){
  for(let j=0;j<shots;j++) after(j*gap, ()=>{
    const i=muzzleSide; muzzleSide=1-muzzleSide;
    const m=MUZZLES[i];
    if(space==='rig') spawnBolt(rig, m, aim, 1500, 'blue', 1.1, 2);
    else spawnBolt(scene, rigToWorld(m), aim, 1500, 'blue', 1.1, 2);
    muzzleFlash[i].material.opacity=1;
    audio.laser('player');
  });
}

/* ================= Állapot / futás ================= */
const S={};
let T=0;
function resetRun(){
  Object.assign(S,{s:0,alt:30000,speed:0,wMax:0,fade:1,first:true,targetDone:false,attackStarted:false,enemyCD:2,flakCD:0,turretCD:0,groundCD:1,spawnCount:0,flash:0,hudT:0,kills:0});
  timers.length=0;
  bolts.forEach(b=>{b.active=false;b.mesh.visible=false;});
  explosions.forEach(e=>{e.active=false;e.spr.visible=false;});
  enemies.forEach(e=>{e.active=false;e.obj.visible=false;});
  targetTopMesh.visible=true; targetGlow.visible=true; targetBands.forEach(b=>b.visible=true); targetFire.material.opacity=0;
}

function bezier(e,k,out){ const a=e.a,b=e.b,c=e.c,i=1-k; return out.set(i*i*a.x+2*i*k*c.x+k*k*b.x, i*i*a.y+2*i*k*c.y+k*k*b.y, i*i*a.z+2*i*k*c.z+k*k*b.z); }
function spawnEnemy(){
  const e=enemies.find(e=>!e.active); if(!e) return;
  const s=rand()<0.5?-1:1;
  e.a=V(s*rr(80,320),rr(-100,180),-2200); e.c=V(s*rr(0,100),rr(-30,60),-600); e.b=V(-s*rr(20,140),rr(-60,90),500);
  e.t=0; e.dur=rr(4.5,6); e.kill=(S.spawnCount%2===1); e.shot=false; e.fireCD=0.5; e.side=s; e.pos=V(0,0,0);
  S.spawnCount++; e.active=true; e.obj.visible=true;
}
function pickTurret(minA,maxA,maxLat){
  if(!turretPos.length) return null;
  for(let i=0;i<30;i++){ const t=turretPos[ri(turretPos.length)]; TMP2.copy(t).sub(rig.position);
    const a=TMP2.dot(FWD); if(a>minA&&a<maxA&&Math.abs(TMP2.dot(RIGHT))<maxLat) return t; }
  return null;
}
function wingWorld(i){ return wingmen[i].obj.getWorldPosition(V(0,0,0)); }

function destroyTarget(){
  S.targetDone=true;
  const top=TARGET_TOP.clone(), mid=targetGroup.localToWorld(V(0,90,0));
  boom(scene,top,650,2.6); after(0.25,()=>boom(scene,mid,320,2));
  for(let i=0;i<7;i++) after(0.3+i*0.3,()=>{ const p=top.clone().add(V(rr(-120,120),rr(-140,60),rr(-120,120))); boom(scene,p,rr(80,180),1.6); audio.boom(p,0.9,1.2); });
  targetTopMesh.visible=false; targetGlow.visible=false; targetBands.forEach(b=>b.visible=false);
  flashLight.position.copy(top); S.flash=1; audio.boom(null,1.3,3.2);
}

function update(dt){
  T+=dt;
  const u=Math.min(S.s/L,1);
  curve.getPointAt(u,P); curve.getTangentAt(u,TAN);
  S.alt=P.length()-R; S.speed=120+0.032*Math.max(0,S.alt); S.s+=S.speed*dt;
  rig.position.copy(P);
  const w=THREE.MathUtils.clamp(1-(S.alt-250)/2600,0,1); S.wMax=Math.max(S.wMax,w);
  UP.set(0,1,0).lerp(RAD.copy(P).normalize(),S.wMax).normalize();
  M4.lookAt(P,LOOK.copy(P).add(TAN),UP); Q.setFromRotationMatrix(M4);
  if(S.first){ rig.quaternion.copy(Q); S.first=false; } else rig.quaternion.slerp(Q,1-Math.exp(-2.5*dt));
  rig.updateMatrixWorld(true);
  FWD.set(0,0,-1).applyQuaternion(rig.quaternion); RIGHT.set(1,0,0).applyQuaternion(rig.quaternion); RUP.set(0,1,0).applyQuaternion(rig.quaternion);
  updateListener();

  const endZone=S.s>L-S.speed*3;
  S.fade=endZone?Math.min(1,S.fade+dt/2.5):Math.max(0,S.fade-dt/2.5);
  fadeMesh.material.opacity=S.fade; fadeMesh.visible=S.fade>0.001;
  if(endZone&&S.fade>=1){ resetRun(); return; }

  for(let i=timers.length-1;i>=0;i--){ timers[i].t-=dt; if(timers[i].t<=0){ const f=timers[i].fn; timers.splice(i,1); f(); } }

  wingmen.forEach((wm,i)=>{ const b=wm.base;
    wm.obj.position.set(b.x+Math.sin(T*0.5+i*2)*3,b.y+Math.sin(T*0.8+i)*1.6,b.z+Math.sin(T*0.33+i*1.3)*4);
    wm.obj.rotation.z=Math.sin(T*0.6+i)*0.12; wm.glows.forEach(g=>g.scale.setScalar(3.6*(0.9+0.1*Math.random()))); });

  // ---- ellenséges elfogók ----
  S.enemyCD-=dt;
  if(S.alt<15000&&S.alt>1600&&!S.targetDone&&S.enemyCD<=0){ spawnEnemy(); S.enemyCD=rr(3.5,5.5); }
  for(const e of enemies){ if(!e.active) continue;
    e.t+=dt; const k=e.t/e.dur; if(k>=1){ e.active=false; e.obj.visible=false; continue; }
    bezier(e,k,e.pos); e.obj.position.copy(e.pos); bezier(e,Math.min(1,k+0.01),TMP2);
    M4.lookAt(e.pos,TMP2,Yaxis); e.obj.quaternion.setFromRotationMatrix(M4); e.obj.rotateZ(e.side*0.5*Math.sin(k*Math.PI));
    e.glows.forEach(g=>g.scale.setScalar(4.5*(0.85+0.15*Math.random())));
    e.fireCD-=dt;
    if(k>0.15&&k<0.55&&e.fireCD<=0){ e.fireCD=0.28;
      spawnBolt(rig,e.pos,V(rr(-25,25),rr(-12,15),10),1100,'orange',1,2.5);
      audio.laser('enemy', rigToWorld(e.pos)); }                       // abból az irányból szól, ahonnan lő
    if(e.kill&&!e.shot&&k>0.3){ e.shot=true; const tt=(0.5-k)*e.dur; const aim=bezier(e,0.5,V(0,0,0));
      for(let i=0;i<2;i++) for(let j=0;j<3;j++) after(j*0.12+i*0.06,()=>{ const from=wingmen[i].obj.position.clone(); spawnBolt(rig,from,aim,Math.max(700,from.distanceTo(aim)/Math.max(0.2,tt-j*0.12)),'blue',1,2); audio.laser('ally', rigToWorld(from)); });
      after(Math.max(0,tt-0.45), ()=>playerFire('rig', aim, 3, 0.1));      // a saját gép is rálő
      after(tt,()=>{ if(!e.active) return; boom(rig,e.pos.clone(),32,1.1); audio.boom(rigToWorld(e.pos),0.9,1.6); e.active=false; e.obj.visible=false; S.kills++; });
    }
  }

  // ---- légvédelmi tűz ----
  S.flakCD-=dt;
  if(S.alt>700&&S.alt<9000&&!S.targetDone&&S.flakCD<=0){ S.flakCD=rr(0.2,0.55);
    const p=rig.position.clone().addScaledVector(FWD,rr(350,1400)).addScaledVector(RIGHT,rr(-300,300)).addScaledVector(RUP,rr(-150,260));
    boom(scene,p,rr(25,55),0.8); audio.boom(p,0.7,0.9); }

  // ---- felszíni lövegek ----
  S.turretCD-=dt;
  if(S.alt<1500&&S.turretCD<=0){ S.turretCD=S.alt<700?(S.targetDone?0.3:0.12):0.35;
    const t=pickTurret(120,S.alt<700?1400:2500,700);
    if(t){ const aim=rig.position.clone().addScaledVector(FWD,rr(30,140)).add(V(rr(-1,1),rr(-1,1),rr(-1,1)).normalize().multiplyScalar(rr(15,45)));
      spawnBolt(scene,t,aim,700,'orange',2.2,3); spawnExplosion(scene,t,9,0.2); audio.laser('turret', t); } }

  // ---- felszíni csapások (felváltva a kísérők és a saját gép) ----
  S.groundCD-=dt;
  if(S.alt<500&&!S.attackStarted&&S.groundCD<=0){ S.groundCD=1.1;
    const t=pickTurret(350,900,300);
    if(t){
      let tt;
      if(rand()<0.4){ playerFire('world', t.clone(), 3, 0.1); tt=rig.position.distanceTo(t)/1500+0.2; }
      else { const i=ri(3); for(let j=0;j<2;j++) after(j*0.09,()=>{ const from=wingWorld(i); spawnBolt(scene,from,t,1300,'blue',1.4,2); audio.laser('ally', from); });
        tt=wingWorld(i).distanceTo(t)/1300+0.09; }
      const hit=t.clone(); after(tt,()=>{ boom(scene,hit,rr(18,32),1.2); audio.boom(hit,0.8,1.2); }); } }

  // ---- fő célpont ----
  const dT=rig.position.distanceTo(TARGET_TOP);
  if(!S.attackStarted&&dT<900){ S.attackStarted=true;
    for(let i=0;i<3;i++) for(let j=0;j<4;j++) after(j*0.2+i*0.1,()=>{ const from=wingWorld(i); const to=TARGET_TOP.clone().add(V(rr(-10,10),rr(-10,10),rr(-10,10)));
      spawnBolt(scene,from,to,1400,'blue',1.6,2); audio.laser('ally', from); after(from.distanceTo(to)/1400,()=>spawnExplosion(scene,to,rr(25,45),0.4)); });
    playerFire('world', TARGET_TOP.clone(), 6, 0.12);
    after(1.7,destroyTarget); }
  targetGlow.material.opacity=0.75+0.25*Math.sin(T*6);
  if(S.targetDone) targetFire.material.opacity=0.6+0.4*Math.random();

  S.flash=Math.max(0,S.flash-dt*0.5); flashLight.intensity=S.flash*S.flash*60;
  for(const f of muzzleFlash) f.material.opacity=Math.max(0,f.material.opacity-dt*14);

  for(const b of bolts){ if(!b.active) continue; b.mesh.position.addScaledVector(b.vel,dt); b.life-=dt; if(b.life<=0){ b.active=false; b.mesh.visible=false; } }
  for(const e of explosions){ if(!e.active) continue; e.age+=dt; const k=e.age/e.life;
    if(k>=1){ e.active=false; e.spr.visible=false; continue; }
    const m=e.spr.material;
    if(e.smoke){ e.spr.scale.setScalar(e.size*(0.4+k*1.1)); m.opacity=0.55*(1-k)*Math.min(1,k*6); }
    else { e.spr.scale.setScalar(e.size*(0.35+0.65*(1-Math.pow(1-k,3)))); m.opacity=Math.pow(1-k,1.6); m.color.setRGB(1,1-0.35*k,1-0.75*k); } }

  if(antennaPts) antennaPts.material.opacity=Math.sin(T*3.2)>0.55?1:0.12;
  holo.rotation.y+=dt*0.8; planet.rotation.y+=dt*0.004;
  audio.setEngine(S.speed);

  S.hudT-=dt; if(S.hudT<=0){ S.hudT=0.15; drawHUD(dT); drawRadar(); }
  if(!renderer.xr.isPresenting) camera.rotation.set(look.pitch,look.yaw,0,'YXZ');
}

function drawHUD(dT){
  const g=hudCtx; g.fillStyle='#020a10'; g.fillRect(0,0,1024,512);
  g.strokeStyle='#1d8fb0'; g.lineWidth=6; g.strokeRect(8,8,1008,496);
  let phase;
  if(S.targetDone) phase='VISSZAVONULÁS – CÉL MEGSEMMISÍTVE';
  else if(S.alt>12000) phase='MEGKÖZELÍTÉS';
  else if(S.alt>700) phase='VÉDELMI ZÓNA – ELFOGÓK!';
  else phase='FELSZÍNI TÁMADÁS';
  g.fillStyle=S.targetDone?'#8dff9a':(S.alt<12000?'#ffb347':'#5ff2ff');
  g.font='bold 46px monospace'; g.fillText(phase,32,72);
  g.fillStyle='#5ff2ff'; g.font='40px monospace';
  const fmt=n=>Math.round(n).toLocaleString('hu-HU');
  g.fillText('TÁV. A CÉLIG:  '+(S.targetDone?'—':fmt(dT)+' m'),32,150);
  g.fillText('MAGASSÁG:      '+fmt(Math.max(0,S.alt))+' m',32,210);
  g.fillText('SEBESSÉG:      '+fmt(S.speed*3.6)+' km/h',32,270);
  g.fillText('LELŐTT ELFOGÓ: '+S.kills,32,330);
  g.fillText('PAJZS:',32,410);
  const sh=S.alt<1500?0.62+0.1*Math.sin(T*3):(S.alt<9000?0.85:1);
  g.strokeStyle='#5ff2ff'; g.lineWidth=3; g.strokeRect(220,375,740,46);
  g.fillStyle=sh>0.7?'#36d6ff':'#ffb347'; g.fillRect(224,379,732*sh,38);
  if(Math.sin(T*8)>0&&S.alt<9000&&!S.targetDone){ g.fillStyle='#ff4a3a'; g.font='bold 36px monospace'; g.fillText('▲ FIGYELEM: ELLENSÉGES TŰZ',220,480); }
  hudTex.needsUpdate=true;
}
function drawRadar(){
  const g=radarCtx, c=256; g.fillStyle='#020a10'; g.fillRect(0,0,512,512);
  g.strokeStyle='#1c6f86'; g.lineWidth=2; for(const r of [80,160,240]){ g.beginPath(); g.arc(c,c,r,0,Math.PI*2); g.stroke(); }
  g.beginPath(); g.moveTo(c,10); g.lineTo(c,502); g.moveTo(10,c); g.lineTo(502,c); g.stroke();
  const a=(T*2)%(Math.PI*2); g.fillStyle='rgba(80,230,255,0.15)'; g.beginPath(); g.moveTo(c,c); g.arc(c,c,240,a,a+0.5); g.fill();
  const sc=240/2400;
  const blip=(x,z,col,r)=>{ const px=c+x*sc, py=c+z*sc; if(Math.hypot(px-c,py-c)>245) return; g.fillStyle=col; g.beginPath(); g.arc(px,py,r,0,Math.PI*2); g.fill(); };
  g.fillStyle='#ffffff'; g.beginPath(); g.moveTo(c,c-12); g.lineTo(c-8,c+8); g.lineTo(c+8,c+8); g.fill();
  wingmen.forEach(w=>blip(w.obj.position.x,w.obj.position.z,'#5fd0ff',7));
  enemies.forEach(e=>{ if(e.active) blip(e.pos.x,e.pos.z,'#ff4a3a',9); });
  if(!S.targetDone){ const t=rig.worldToLocal(TARGET_TOP.clone()); blip(t.x,t.z,'#ffd040',12); }
  radarTex.needsUpdate=true;
}

const look={yaw:0,pitch:0,drag:false};
renderer.domElement.addEventListener('pointerdown',()=>{look.drag=true;});
window.addEventListener('pointerup',()=>{look.drag=false;});
window.addEventListener('pointermove',e=>{ if(!look.drag) return; look.yaw-=e.movementX*0.004; look.pitch=THREE.MathUtils.clamp(look.pitch-e.movementY*0.004,-1.4,1.4); });

init().catch(err=>{ console.error(err); setStatus('Hiba: '+err.message); });
