// Cais da Estação — da planta em papel à maquete e ao modelo realista (three.js). Luz indireta pré-calculada; sol em tempo real.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { gunzipSync } from 'three/addons/libs/fflate.module.js';

const SUN = new THREE.Vector3(Math.sin(2.0595) * Math.cos(.6632), Math.sin(.6632), -Math.cos(2.0595) * Math.cos(.6632)); // az 118°, alt 38°
const HORIZON = new THREE.Vector3(.80, .88, .96);
const col = (r, g, b) => new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const VIEWS = {
  aerea: { p: V(80, 34, 34), t: V(24, 0, -17), f: 40 },
  rua: { p: V(66, 2.0, -17.5), t: V(27, 3.7, -20.6), f: 52 },
  entrada: { p: V(57.5, 1.75, -27), t: V(22, 3.2, -30.6), f: 49 },
  fachada: { p: V(47.5, 1.8, -11.5), t: V(34.4, 3.05, -15.4), f: 42 },
  poente: { p: V(-34, 17, 4), t: V(12, 2, -27), f: 40 },
  topo: { p: V(24, 105, -19.9), t: V(24, 0, -20), f: 40 },
};

const SKY = /* glsl */`
  float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
  vec3 skyCol(vec3 d, vec3 sun){
    float h=clamp(d.y,0.,1.); vec3 c=mix(vec3(.80,.88,.96),vec3(.13,.36,.86),pow(h,.42));
    float m=max(dot(d,sun),0.); c+=vec3(1.,.9,.72)*(.10*pow(m,6.)+.35*pow(m,90.));
    vec2 q=d.xz/(h+.14); q=mat2(.86,.5,-.5,.86)*q*vec2(.75,2.1); float a=0.,w=.5; for(int i=0;i<5;i++){ a+=w*n2(q); q=q*2.07+3.1; w*=.5; }
    c=mix(c,vec3(1.02,1.03,1.05),smoothstep(.50,.86,a)*.55*smoothstep(.02,.22,h)); return c; }`;

/* ---------- leitura da geometria compactada (ver pack.py): gzip → planos de bytes → diferenças → buffer final ---------- */
const inflar = async (b64) => { const t = atob(b64), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); if (typeof DecompressionStream === 'function') { try { return new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); } catch (e) { /* segue para a alternativa */ } } return gunzipSync(u); };
const desempacotar = (r, Z, mem) => { const buf = new ArrayBuffer(mem + 4 & ~3), T = { f: Float32Array, b: Int8Array, B: Uint8Array, H: Uint16Array, I: Uint32Array }; let o = 0;
  for (const [off, n, c, ty, un, m, mk] of Z) { const a = new T[ty](buf, off, n * c), q = new Int32Array(n);
    for (let k = 0; k < c; k++) { q.fill(0); for (let b = 0; b < mk[k]; b++) { const sh = 8 * b; for (let i = 0; i < n; i++) q[i] |= r[o + i] << sh; o += n; }
      for (let i = 0; i < n; i++) { const v = q[i]; let d = (v >>> 1) ^ -(v & 1); if (m === 9) { const j = i & 3; if (j === 3) d += q[i - 3] + q[i - 1] - q[i - 2]; else if (j) d += q[i - 1]; else if (i) d += q[i - 4]; } else if (m && i >= m) d += q[i - m]; q[i] = d; a[i * c + k] = d * un; } } }
  return buf; };
const pausa = () => new Promise((r) => setTimeout(r)); // deixa o ecrã respirar entre passos pesados

// quadro: { lente(W,H,margens,fov), folha(W,H,margens,i) } — as mesmas contas que a página usa para pousar a folha em HTML
export async function createReal({ canvas, box, quadro, margens = { l: 0, r: 0, t: 0, b: 0 }, dir = 'modelo/', vistas = {}, onProgress = () => {}, onCam = () => {}, clay = true, folha0 = null, poupar = true }) {
  const DIR = dir, VS = { ...VIEWS, ...vistas }; let M = { ...margens };
  const small = Math.min(screen.width, screen.height) < 700;
  // contexto opaco: sem isto, as folhas das árvores deixam ver o fundo da página através delas
  const context = canvas.getContext('webgl2', { alpha: false, antialias: true, depth: true, stencil: false, powerPreference: 'high-performance' }); if (!context) throw new Error('WebGL 2 indisponível');
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.75 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .62;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  const ANI = Math.min(small ? 6 : 12, renderer.capabilities.getMaxAnisotropy());

  /* ---------- carregamento com progresso ---------- */
  const files = { json: 'cena.json', bin: 'geometria.json' }; const texN = ['straw', 'blades', 'wood', 'wood_n', 'concrete', 'asphalt', 'asphalt_n', 'soil', 'calcada', 'calcada_n', 'telha', 'telha_n', 'bark', 'macro', 'folhas', 'pmr', 'hatch', 'hatch_m', 'sedan', 'sedan_m', 'van', 'van_m', 'luz_g', 'luz_w', 'chapa_n', 'chapa_ao', 'roof_n'];
  const LEVE = new Set(small ? ['blades', 'folhas', 'asphalt', 'asphalt_n', 'calcada_n', 'luz_w', 'env'] : []), url = (n) => DIR + n + (LEVE.has(n) ? '_s' : '') + '.webp';
  const prog = { tex: 0, geo: 0, prep: 0 }, avanca = (k, v) => { prog[k] = v; onProgress(.40 * prog.tex + .35 * prog.geo + .25 * prog.prep); };
  const DATA = new Set(['wood_n', 'asphalt_n', 'calcada_n', 'telha_n', 'macro', 'hatch_m', 'sedan_m', 'van_m', 'chapa_n', 'chapa_ao', 'roof_n']); const CLAMP = new Set(['luz_g', 'luz_w', 'hatch', 'hatch_m', 'sedan', 'sedan_m', 'van', 'van_m', 'folhas', 'pmr']);
  const T = {}; const loader = new THREE.TextureLoader(), imgs = new THREE.ImageLoader(); let nT = 0; const maisUma = () => avanca('tex', ++nT / (texN.length + 1));
  const loadTex = async (n) => { const t = await loader.loadAsync(url(n)); await t.image.decode?.().catch(() => {}); t.colorSpace = DATA.has(n) ? THREE.NoColorSpace : THREE.SRGBColorSpace; if (!CLAMP.has(n)) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = n.startsWith('luz') ? 1 : ANI; if (/^(hatch|sedan|van|folhas)/.test(n)) t.flipY = false; T[n] = t; maisUma(); };
  const lerJson = async (u) => { const r = await fetch(DIR + u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); };
  const lerGeo = async () => { const r = await fetch(DIR + files.bin); if (!r.ok) throw new Error(files.bin + ' ' + r.status); if (!r.body?.getReader) { const d = await r.json(); avanca('geo', 1); return d; } const L = r.body.getReader(), dec = new TextDecoder(), ps = []; let n = 0; for (;;) { const { done, value } = await L.read(); if (done) break; n += value.length; ps.push(dec.decode(value, { stream: true })); avanca('geo', Math.min(1, n / 1.32e6)); } avanca('geo', 1); return JSON.parse(ps.join('')); };
  const [J, env0, [b64]] = await Promise.all([lerJson(files.json), imgs.loadAsync(url('env')).then(async (i) => { await i.decode?.().catch(() => {}); maisUma(); return i; }), lerGeo(), ...texN.map(loadTex)]);
  const buf = desempacotar(await inflar(b64), J.Z, J.mem); await pausa();
  for (const n of texN) { renderer.initTexture(T[n]); await pausa(); } avanca('prep', .3);

  const geo = (d) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, d.p, d.n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, d.N, d.n * 4), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf, d.u, d.n * 2), 2)); if (d.l != null) g.setAttribute('uv1', new THREE.BufferAttribute(new Uint16Array(buf, d.l, d.n * 2), 2, true)); if (d.c != null) g.setAttribute('ao', new THREE.BufferAttribute(new Uint8Array(buf, d.c, d.n), 1, true)); g.setIndex(new THREE.BufferAttribute(d.w === 4 ? new Uint32Array(buf, d.t, d.i) : new Uint16Array(buf, d.t, d.i), 1)); return g; };

  const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0xffffff, .00062);
  // uS: subida dos armazéns (0–1) · uQ: raio até onde a maquete já nasceu · uG: relevo do pavimento · uF: papel visível (0–1) · uR: raio do realismo
  const PAP = ['02', '05', '06'].map((k) => J.papel[k]), blank = new THREE.DataTexture(new Uint8Array([252, 251, 248, 255]), 1, 1); blank.needsUpdate = true;
  const U = { uS: { value: 1 }, uQ: { value: 4000 }, uG: { value: 1 }, uF: { value: 0 }, uP0: { value: blank }, uP1: { value: blank }, uP2: { value: blank }, uRc: { value: PAP.map((p) => new THREE.Vector4(p.x, p.z, p.w, p.h)) }, uOf: { value: V(0, 1, 1) }, uR: { value: 4000 }, uC: { value: new THREE.Vector2(27, -17) }, uMacro: { value: T.macro }, uTime: { value: 0 }, uWind: { value: 1 }, uSun: { value: SUN }, uHz: { value: HORIZON }, uUp: { value: V(.62, .73, .87) }, uDn: { value: V(.46, .36, .25) } };

  /* ---------- papel: as folhas do projeto projetadas à escala sobre o chão ---------- */
  const PAPER = `uniform float uF; uniform sampler2D uP0,uP1,uP2; uniform vec4 uRc[3]; uniform vec3 uOf;
    float sdB(vec2 p, vec4 r){ vec2 d=abs(p-r.xy-.5*r.zw)-.5*r.zw; return length(max(d,0.))+min(max(d.x,d.y),0.); }
    vec3 sheet(vec3 b, sampler2D t, vec4 r, float o, vec2 p, float s){ if(o>.998) return b; r.xy+=vec2(150.,-26.)*o; float d=sdB(p,r), w=max(fwidth(d),.02); vec2 q=(p-r.xy)/r.zw; vec3 c=texture2D(t,vec2(q.x,1.-q.y)).rgb*vec3(.988,.980,.955);
      b*=1.-.30*exp(-max(sdB(p,r+vec4(-.5*s,.7*s,0.,0.)),0.)/(1.5*s))-.16*exp(-max(d,0.)/(5.*s)); return mix(b,c,smoothstep(w,-w,d)); }
    vec3 paper(vec2 p){ float l=length(p-vec2(31.,-26.)); vec3 b=vec3(.745,.722,.678)*(1.-.20*smoothstep(50.,330.,l)); b=sheet(b,uP0,uRc[0],uOf.x,p,1.); b=sheet(b,uP1,uRc[1],uOf.y,p,.6); return sheet(b,uP2,uRc[2],uOf.z,p,.6); }`;
  const kd = 'smoothstep(0.,1.,', VR = 'uniform float uS,uQ,uG; varying float vK;';
  const RI = { // como cada tipo de objeto nasce do papel
    obj: `float kk; if(rk.y<-5.){ float t=clamp((uS+rk.y+10.)/.55,0.,1.); kk=t*t*(3.-2.*t); } else { float d0=rk.y<0.?distance((modelMatrix*vec4(transformed,1.)).xz,vec2(27.,-17.)):rk.y; kk=${kd}(uQ-d0)/(14.+.10*d0)); } transformed.y-=rk.x*(1.-kk); vK=kk;`,
    gnd: 'transformed.y=mix(-.17,transformed.y,uG); vK=1.;',
    land: `float d0=distance(position.xz,vec2(27.,-17.)); transformed.y=mix(-.2,transformed.y,${kd}(uQ-d0)/(20.+.3*d0))); vK=1.;`,
    tree: `\n#ifdef USE_INSTANCING\nfloat d0=distance(instanceMatrix[3].xz,vec2(27.,-17.)); transformed*=${kd}(uQ-d0-3.)/(15.+.2*d0));\n#endif\nvK=1.;`,
    none: 'vK=1.;' };
  let KIND = 'none';

  /* ---------- remendo comum a todos os materiais ---------- */
  const patch = (m, o = {}) => { const kind = o.kind ?? KIND, pap = kind === 'obj' || kind === 'gnd' || kind === 'land';
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U, o.u || {});
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp; varying vec2 vU0; varying float vAo; uniform float uTime,uWind; ${VR} ${kind === 'obj' ? 'attribute vec2 rk;' : ''} ${o.vp || ''}\n${o.ao ? 'attribute float ao;' : ''}`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${o.vn || ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvU0=uv; vAo=${o.ao ? 'ao' : '1.'};\n${o.v || ''}\n${RI[kind]}`)
        .replace('#include <project_vertex>', `#include <project_vertex>\nvec4 wpp=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nwpp=instanceMatrix*wpp;\n#endif\nvWp=(modelMatrix*wpp).xyz;`);
      let f = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWp; varying vec2 vU0; varying float vAo; uniform float uR; uniform vec2 uC; uniform sampler2D uMacro; uniform vec3 uSun,uHz,uUp,uDn; float kClay,kSun=1.; varying float vK; ${pap ? PAPER : ''} ${o.fp || ''}`)
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]', 'kSun = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]').replace(/(vDirectionalShadowCoord\[ i \] \) : 1\.0;)/, '$1 directLight.color *= kSun;'))
        .replace('#include <colorspace_fragment>', `#include <colorspace_fragment>\n${kind === 'obj' ? 'if(uF>0.&&vK<.999&&inverseTransformDirection(normal,viewMatrix).y>.8) gl_FragColor.rgb=mix(gl_FragColor.rgb,paper(vWp.xz)*mix(vec3(.60,.63,.70),vec3(1.),kSun),1.-smoothstep(.35,.92,vK));' : pap ? 'if(uF>0.) gl_FragColor.rgb=mix(gl_FragColor.rgb,paper(vWp.xz)*mix(vec3(.60,.63,.70),vec3(1.),kSun),uF);' : ''}`)
        .replace('#include <map_fragment>', o.map ?? '#include <map_fragment>')
        .replace('#include <color_fragment>', `#include <color_fragment>\n${o.f || ''}\nfloat dC=distance(vWp.xz,uC)+4.*(texture2D(uMacro,vWp.xz/60.).r-.5)+vWp.y*.6; kClay=smoothstep(uR-5.,uR,dC); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(${o.clay ?? '.52'}),kClay);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.r || ''}\nroughnessFactor=mix(roughnessFactor,1.,kClay);`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${o.m || ''}\nmetalnessFactor*=1.-kClay;`)
        .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace('irradiance += lightMapIrradiance;', 'irradiance += lightMapIrradiance; float occ=clamp(dot(lightMapIrradiance,vec3(.5305)),0.,1.);')
          .replace('irradiance += getIBLIrradiance( geometryNormal );', `\n#ifndef USE_LIGHTMAP\nvec3 nW=inverseTransformDirection(geometryNormal,viewMatrix); irradiance += PI*mix(uDn,uUp,nW.y*.5+.5)*vAo; float occ=vAo*vAo;\n#endif\n`)
          .replace('radiance += iblRadiance;', 'radiance += iblRadiance*occ*(1.-kClay);'))
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${o.end || ''}`)
        .replace('#include <fog_fragment>', '').replace('#include <tonemapping_fragment>', '#ifdef USE_FOG\n float fF=1.-exp(-fogDensity*fogDensity*vFogDepth*vFogDepth); gl_FragColor.rgb=mix(gl_FragColor.rgb,uHz*.93,fF);\n#endif\n#include <tonemapping_fragment>');
      if (o.nrm) f = f.replace('#include <normal_fragment_begin>', o.nrm);
      s.fragmentShader = f;
    };
    m.customProgramCacheKey = () => m.name + kind + JSON.stringify([o.map, o.f, o.v, o.end]);
    return m;
  };
  const LM = { G: T.luz_g, W: T.luz_w }; LM.G.channel = LM.W.channel = 1;
  const std = (name, g, p, o) => patch(Object.assign(new THREE.MeshStandardMaterial({ lightMap: LM[g] || null, lightMapIntensity: 1.6 * Math.PI, ...p }), { name: name + g }), o);
  const rep = (n, x, y = x) => { const t = T[n].clone(); t.repeat.set(1 / x, 1 / y); return t; };
  const NS = (x) => new THREE.Vector2(x, x);
  const F1 = (x) => Number(x).toFixed(3); const mac = (s, a, ch = "g") => `diffuseColor.rgb*=1.+${F1(a)}*(texture2D(uMacro,vU0/${F1(s)}).${ch}-.5);`;
  const grd = (a = .5, b = .35) => `diffuseColor.rgb*=1.+${F1(a)}*(texture2D(uMacro,vWp.xz/23.).g-.5)+${F1(b)}*(texture2D(uMacro,vWp.xz/71.+.3).b-.5);`;
  const field = { u: { tS: { value: T.straw }, tB: { value: T.blades }, tO: { value: T.soil } }, fp: 'uniform sampler2D tS,tB,tO;', map: `
      vec2 p=vWp.xz; float dist=length(vViewPosition); mat2 r1=mat2(.8,.6,-.6,.8); vec3 m0=texture2D(uMacro,p/210.).rgb, m1=texture2D(uMacro,p/47.+.21).rgb;
      vec3 a=texture2D(tS,p/19.).rgb, b=texture2D(tS,r1*p/27.+.37).rgb; vec3 c=mix(a,b,smoothstep(.40,.60,m0.r));
      vec3 bl=mix(texture2D(tB,p/1.7).rgb,texture2D(tB,r1*p/2.3).rgb,.5)/vec3(.215,.165,.085); c*=mix(mix(vec3(1.),bl,.62),vec3(1.),smoothstep(10.,75.,dist));
      vec3 so=texture2D(tO,p/3.).rgb*texture2D(tO,r1*p/11.).rgb/vec3(.42,.17,.075)*1.05; float s=smoothstep(.64,.80,m0.g*.62+m1.g*.42+(m1.r-.5)*.16); c=mix(c,so*1.15,s*.62);
      vec3 m2=texture2D(uMacro,r1*p/19.+.6).rgb; c*=vec3(.80,.745,.665)*(1.+.55*(m0.b-.5)+.45*(m1.b-.5)+.75*(m2.g-.5)); c=c*c/(c+.07)*1.24; c=mix(c,c*vec3(.72,.88,.66),smoothstep(.50,.78,m1.r*.6+m2.r*.45)*.7);
      float far=smoothstep(280.,900.,length(p-vec2(22.,-20.))); c=mix(c,vec3(.115,.120,.060)*(1.+1.5*(texture2D(uMacro,p/90.).g-.42)),far*.85);
      diffuseColor.rgb=c;` };
  const soilO = { u: field.u, fp: 'uniform sampler2D tS,tB,tO; float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }', map: `vec2 p=vWp.xz; vec3 a=texture2D(tO,p/3.).rgb, b=texture2D(tO,mat2(.8,.6,-.6,.8)*p/.9).rgb; vec3 k2=texture2D(uMacro,p/6.3).rgb; diffuseColor.rgb=mix(vec3(.36,.155,.075),mix(a,b,.5),.55)*(1.+.55*(texture2D(uMacro,p/17.).g-.5)+.35*(k2.g-.5))*(.93+.14*step(.5,h1(floor(p*22.))));` };
  const MAT = {
    chapa: (g) => std('chapa', g, { color: col(80, 84, 88), roughness: .46, metalness: .15, normalMap: rep('chapa_n', .608, 1), normalScale: NS(1), aoMap: null }, { u: { tA: { value: T.chapa_ao } }, fp: 'uniform sampler2D tA;', f: 'diffuseColor.rgb*=mix(.72,1.06,texture2D(tA,vec2(vU0.x/.608,.5)).r);' + mac(9, .16) + mac(41, .12, 'b') }),
    cobertura: (g) => std('cob', g, { color: col(88, 94, 100), roughness: .42, metalness: .2, normalMap: rep('roof_n', 1, 1), normalScale: NS(1) }, { f: mac(13, .22) + mac(47, .16, 'b') + 'float rb=abs(fract(vU0.x*3.)-.5), fr=1.-smoothstep(.12,.42,fwidth(vU0.x*3.)); diffuseColor.rgb*=.93+fr*(.07+.22*smoothstep(.10,.06,rb)-.42*smoothstep(.05,.0,abs(rb-.115))); float s1=abs(fract(vU0.x)-.5),f1=1.-smoothstep(.10,.45,fwidth(vU0.x)); diffuseColor.rgb*=1.-f1*(1.-fr)*.30*smoothstep(.40,.47,s1);' }),
    viroc: (g) => std('viroc', g, { color: col(196, 199, 198), map: rep('concrete', 2.5), roughness: .8 }, { f: `float jx=abs(fract(vU0.x/1.25)-.5); diffuseColor.rgb*=1.-.72*smoothstep(.4935,.4965,jx);diffuseColor.rgb*=1.+.10*(texture2D(uMacro,vec2(floor(vU0.x/1.25)*.137,.4)).r-.5);` }),
    metal: (g) => std('metal', g, { color: col(76, 79, 82), roughness: .40, metalness: .1 }, { f: mac(5, .08) }),
    madeira: (g) => std('madeira', g, { color: 0xffffff, map: T.wood, normalMap: T.wood_n, normalScale: NS(.5), roughness: .62 }, { f: 'diffuseColor.rgb*=vec3(.80,.655,.545);' + `diffuseColor.rgb*=.80+.20*smoothstep(0.,.9,vWp.y);` }),
    escuro: (g) => std('escuro', g, { color: col(34, 28, 22), roughness: 1 }),
    portao: (g) => std('portao', g, { color: col(132, 137, 145), roughness: .38, metalness: .25 }, { f: mac(3, .06) }),
    aluminio: (g) => std('alu', g, { color: col(186, 190, 194), roughness: .34, metalness: .55 }),
    inox: (g) => std('inox', g, { color: col(205, 206, 208), roughness: .18, metalness: 1 }),
    galv: (g) => std('galv', g, { color: col(160, 164, 168), roughness: .45, metalness: .7 }),
    interior: (g) => std('int', g, { color: col(214, 213, 208), roughness: .95 }), piso: (g) => std('piso', g, { color: col(166, 165, 160), map: rep('concrete', 3), roughness: .5 }), aco: (g) => std('aco', g, { color: col(120, 124, 128), roughness: .6 }),
    lum: (g) => std('lum', g, { color: 0xffffff, emissive: new THREE.Color(1, .93, .82), emissiveIntensity: 1.1 }),
    campo: (g) => std('campo', g, { roughness: 1 }, field), campo_longe: (g) => std('campo', g, { roughness: 1 }, field), terra: (g) => std('terra', g, { roughness: 1 }, soilO),
    berma: (g) => std('berma', g, { roughness: 1 }, { ...soilO, map: soilO.map + 'diffuseColor.rgb=mix(diffuseColor.rgb*vec3(1.0,1.28,1.5),vec3(.44,.36,.26),.62)*(1.+.35*(texture2D(tO,p/.7).g/.16-1.))*(.72+.46*h1(floor(p*26.))*(.4+.6*h1(floor(p*9.))))*(1.+.5*(texture2D(uMacro,p/5.).g-.5));' }),
    estrada: (g) => std('estrada', g, { color: col(255, 243, 232), map: rep('asphalt', 2.2), normalMap: rep('asphalt_n', 2.2), normalScale: NS(.5), roughness: .92 }, { f: grd(.26, .34) + 'diffuseColor.rgb*=vec3(.96,.93,.89)*pow(texture2D(map,vMapUv*.37+.2).g/.175,.38);' }),
    betuminoso: (g) => std('betum', g, { color: col(208, 206, 206), map: rep('asphalt', 2.2), normalMap: rep('asphalt_n', 2.2), normalScale: NS(.6), roughness: .88 }, { f: grd(.34, .40) + 'float st=smoothstep(.56,.74,texture2D(uMacro,vWp.xz/13.+.4).g); diffuseColor.rgb*=vec3(.73,.695,.665)*(1.-.16*st)*pow(texture2D(map,vMapUv*.37+.2).g/.175,.38);' }),
    tinta: (g) => std('tinta', g, { color: col(226, 226, 222), roughness: .7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, map: rep('asphalt', 2.2) }, { map: 'float ws=texture2D(map,vMapUv).g; diffuseColor.rgb*=mix(.62,1.05,smoothstep(.10,.20,ws))*(1.+.35*(texture2D(uMacro,vWp.xz/9.).g-.5));' }),
    pmr: (g) => std('pmr', g, { color: col(216, 216, 214), map: T.pmr, roughness: .7, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }, { f: grd(.3, .1) + 'float gy=dot(diffuseColor.rgb,vec3(.33)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(gy)+.05,.22*step(diffuseColor.r,.4));' }),
    lancil: (g) => std('lancil', g, { color: col(214, 210, 200), map: rep('concrete', 2.1), roughness: .9 }, { f: mac(3, .2) }), passeio: (g) => std('passeio', g, { color: col(212, 208, 198), map: rep('concrete', 1.8), roughness: .88 }, { f: 'vec2 jj=abs(fract(vec2(vWp.x*.9933-vWp.z*-.1158,vWp.z*.9933+vWp.x*-.1158)/vec2(.8,.8))-.5); diffuseColor.rgb*=1.-.38*smoothstep(.490,.496,max(jj.x,jj.y));' + grd(.25, .2) }),
    logradouro: (g) => std('logr', g, { color: col(206, 200, 188), map: rep('concrete', 3.1), roughness: .9 }, { f: grd(.35, .3) }), ladrilho: (g) => std('ladr', g, { color: col(196, 148, 116), map: rep('concrete', 2.), roughness: .85 }, { f: 'vec2 jj=abs(fract(vWp.xz/.4)-.5); diffuseColor.rgb*=1.-.3*smoothstep(.48,.492,max(jj.x,jj.y));' + grd(.4, .2) }),
    calcada: (g) => std('calc', g, { map: rep('calcada', 1.2), normalMap: rep('calcada_n', 1.2), normalScale: NS(.8), roughness: .85 }, { f: grd(.25, .2) }),
    muro: (g) => std('muro', g, { color: col(206, 209, 202), map: rep('concrete', 3.7), roughness: .92 }, { f: mac(7, .12) + 'diffuseColor.rgb*=.84+.16*smoothstep(-.2,.5,vWp.y);' }), muro_betao: (g) => std('mbet', g, { color: col(196, 194, 188), map: rep('concrete', 2.3), roughness: .9 }, { f: mac(3, .28) + 'float jx=abs(fract(vU0.x/2.4)-.5); diffuseColor.rgb*=1.-.45*smoothstep(.4965,.4985,jx);diffuseColor.rgb*=.80+.20*smoothstep(-.25,.35,vWp.y);' }),
    reboco: (g) => std('reboco', g, { color: new THREE.Color(1.16, 1.14, 1.09), map: rep('concrete', 4), roughness: .95 }, { f: mac(8, .10) + 'diffuseColor.rgb*=.86+.14*smoothstep(0.,1.1,vWp.y);' }), branco: (g) => std('branco', g, { color: col(235, 235, 232), roughness: .5 }),
    telha: (g) => std('telha', g, { map: T.telha, normalMap: T.telha_n, normalScale: NS(.9), roughness: .88 }, { f: mac(9, .40) + mac(3.3, .22, 'r') }),
  };
  const world = new THREE.Group(); scene.add(world); const glassGeos = [];
  const depthM = (kind) => { const m = new THREE.MeshDepthMaterial(); m.onBeforeCompile = (s) => { Object.assign(s.uniforms, { uS: U.uS, uQ: U.uQ, uG: U.uG }); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VR} ${kind === 'obj' ? 'attribute vec2 rk;' : ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${RI[kind]}`); }; m.customProgramCacheKey = () => 'sombra' + kind; return m; }, dObj = depthM('obj');
  const riseAttr = (g, d) => { const id = new Uint8Array(buf, d.r, d.n), a = new Float32Array(d.n * 2); id.forEach((k, i) => { a[i * 2] = J.rise[k][0]; a[i * 2 + 1] = J.rise[k][1]; }); g.setAttribute('rk', new THREE.BufferAttribute(a, 2)); return g; };
  for (const [k, d] of Object.entries(J.mesh)) {
    const [g, n] = k.split(':'); if (n === 'vidro' || (n === 'janela')) { glassGeos.push([n, riseAttr(geo(d), d)]); continue; }
    KIND = d.r != null ? 'obj' : g === 'H' ? 'land' : 'gnd';
    if (n === 'cobertura') { const a = new Float32Array(buf, d.u, d.n * 2); for (let i = 0; i < a.length; i += 2) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; } }
    const me = new THREE.Mesh(d.r != null ? riseAttr(geo(d), d) : geo(d), MAT[n](g)); me.name = k; me.receiveShadow = g !== 'H'; me.castShadow = g === 'W'; if (me.castShadow) { me.material.shadowSide = THREE.DoubleSide; me.customDepthMaterial = dObj; } world.add(me);
  }
  KIND = 'gnd'; const under = new THREE.Mesh(new THREE.PlaneGeometry(260, 220).rotateX(-Math.PI / 2).translate(0, -.25, 0), std('fundo', 'H', { roughness: 1 })); under.position.set(27, 0, -17); under.receiveShadow = true; world.add(under); KIND = 'none'; // tapa os vazios sob os armazéns enquanto só há papel

  /* ---------- céu e sol ---------- */
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4500, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uSun: U.uSun, uF: U.uF }, vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*vec4(mat3(modelViewMatrix)*position,1.); gl_Position=p.xyww; }', fragmentShader: `varying vec3 d; uniform vec3 uSun; uniform float uF; ${SKY} void main(){ vec3 dn=normalize(d); vec3 k=skyCol(dn,uSun); k*=mix(vec3(1.),vec3(.62,.90,1.22),smoothstep(0.,.35,dn.y)); gl_FragColor=vec4(k,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\ngl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.596,.578,.542),uF); }` })); sky.frustumCulled = false; sky.renderOrder = 5; scene.add(sky);
  const sun = new THREE.DirectionalLight(new THREE.Color(1, .92, .80), 8); sun.castShadow = true; const SZ = small ? 3072 : 4096; sun.shadow.mapSize.set(SZ, SZ); sun.target.position.set(24, 0, -21); sun.position.copy(sun.target.position).addScaledVector(SUN, 200);
  Object.assign(sun.shadow.camera, { left: -72, right: 72, top: 58, bottom: -58, near: 60, far: 330 }); sun.shadow.bias = -.0002; sun.shadow.normalBias = .035; sun.shadow.radius = 1.6; scene.add(sun, sun.target);

  /* ---------- árvores ---------- */
  const TINT = { carob: [.50, .50, .62], olive: [.55, .60, .66], citrus: [.60, .60, .60], shrub: [.52, .50, .46] };
  const leafM = (kind, cast) => patch(Object.assign(new THREE.MeshStandardMaterial({ map: T.folhas, alphaTest: .40, side: THREE.DoubleSide, roughness: .62, color: new THREE.Color(...TINT[kind]) }), { name: 'leaf' + kind, alphaToCoverage: true }), {
    kind: 'tree', ao: true, clay: '.23', nrm: 'vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;',
    v: 'vec3 ip=vec3(0.);\n#ifdef USE_INSTANCING\nip=instanceMatrix[3].xyz;\n#endif\nfloat sw=uWind*.028*max(position.y-.6,0.)*.35; transformed.x+=sw*sin(uTime*1.3+ip.x*.7+position.y*.8+position.z*.6); transformed.z+=sw*.8*sin(uTime*1.7+ip.z*.6+position.x*.9);',
    map: 'vec4 tx=texture2D(map,vMapUv); vec2 dx=dFdx(vMapUv)*vec2(' + (small ? '1024.,512.' : '2048.,1024.') + '),dy=dFdy(vMapUv)*vec2(' + (small ? '1024.,512.' : '2048.,1024.') + '); float ml=max(0.,.5*log2(max(dot(dx,dx),dot(dy,dy)))); tx.a*=1.+min(ml,4.)*.17; diffuseColor*=tx;', f: 'diffuseColor.rgb*=mix(.62,1.,vAo);',
    end: 'float tr=pow(clamp(dot(normalize(-geometryViewDir),(viewMatrix*vec4(uSun,0.)).xyz)*.5+.5,0.,1.),3.); reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.80,1.05,.45)*tr*vAo*.45*(1.-kClay); reflectedLight.directSpecular*=.45; reflectedLight.indirectSpecular*=.5;' });
  const barkM = patch(Object.assign(new THREE.MeshStandardMaterial({ map: T.bark, roughness: 1 }), { name: 'bark' }), { kind: 'tree', ao: true, clay: '.30' }), dTree = [depthM('tree'), depthM('tree')];
  const leafMs = {}; const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), UPV = V(0, 1, 0), c3 = new THREE.Color();
  const inst = (list, cast) => { const by = {}; list.forEach((t) => (by[t[0]] ??= []).push(t)); for (const [k, L] of Object.entries(by)) { const kind = k.match(/^[a-z]+/)[0], tr = J.trees[k]; leafMs[kind] ??= leafM(kind); for (const part of ['leaf', 'bark']) { if (!tr[part]) continue; const im = new THREE.InstancedMesh(geo(tr[part]), part === 'leaf' ? leafMs[kind] : barkM, L.length); L.forEach((t, i) => { const y = t[5] ?? -.17; m4.compose(V(t[1], y, -t[2]), q4.setFromAxisAngle(UPV, t[4]), V(t[3], t[3], t[3])); im.setMatrixAt(i, m4); const b = .86 + .28 * ((i * .618 + t[1] * .13) % 1 + 1) % 1; if (part === 'leaf') im.setColorAt(i, c3.setRGB(.84 + .28 * (((i * .618) % 1)), .86 + .22 * (((i * .618) % 1)), .84 + .20 * (((i * .37) % 1)))); }); im.castShadow = cast; if (cast) im.customDepthMaterial = dTree[part === 'leaf' ? 0 : 1]; im.receiveShadow = cast; im.computeBoundingSphere(); world.add(im); } } };
  inst(J.near, true); inst(J.mid.map((t, i) => [t[0] + 'M' + (i % 2), t[1], t[2], t[3], (i * 2.4) % 6.28, t[4] - .05]), false);
  const KN = ['carob', 'olive', 'citrus', 'shrub'], fa = new Float32Array(buf, J.far.o, J.far.n * 5), far = []; for (let i = 0; i < J.far.n; i += small ? 2 : 1) far.push([KN[fa[i * 5]] + 'F', fa[i * 5 + 1], fa[i * 5 + 2], fa[i * 5 + 3], i % 6.28, fa[i * 5 + 4]]); inst(far, false);
  // sombras das árvores fora da zona do mapa de sombras
  { const L = J.mid.filter((t) => Math.abs(t[4] + .2) < .15), im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -60, uniforms: { uMacro: U.uMacro, uQ: U.uQ }, vertexShader: 'varying vec2 u; varying vec2 w; void main(){ u=uv*2.-1.; vec4 p=instanceMatrix*vec4(position,1.); w=p.xz; gl_Position=projectionMatrix*modelViewMatrix*p; }', fragmentShader: 'varying vec2 u,w; uniform sampler2D uMacro; uniform float uQ; void main(){ float r=length(u)+.35*(texture2D(uMacro,w/7.).g-.5); gl_FragColor=vec4(.035,.035,.05,.74*(1.-smoothstep(.55,.95,r))*smoothstep(8.,40.,uQ-distance(w,vec2(27.,-17.)))); }' }), L.length); const R = { carob: [4.1, 6], olive: [2.5, 4.4], citrus: [1.1, 2.2], shrub: [.65, .95] }, a = Math.atan2(-SUN.x, -SUN.z); L.forEach((t, i) => { const [r, h] = R[t[0]], s = t[3], len = 2 * r * s + .7 * h * s, off = .58 * h * s * 1.28; m4.compose(V(t[1] - SUN.x / Math.cos(.6632) * off, -.10, -t[2] - SUN.z / Math.cos(.6632) * off), q4.setFromAxisAngle(UPV, a), V(2.1 * r * s, 1, len)); im.setMatrixAt(i, m4); }); im.frustumCulled = false; im.renderOrder = 1; world.add(im); }

  /* ---------- erva ---------- */
  { const a = new Float32Array(buf, J.grass.o, J.grass.n * 4), n = small ? J.grass.n >> 1 : J.grass.n, g = new THREE.BufferGeometry(), P = [], uv = [], ix = []; for (let k = 0; k < 2; k++) { const c = Math.cos(k * 1.57), s = Math.sin(k * 1.57), b = P.length / 3; for (const [x, y] of [[-.5, 0], [.5, 0], [.5, 1], [-.5, 1]]) { P.push(x * c, y, x * s); uv.push(x + .5, 1 - y); } ix.push(b, b + 1, b + 2, b, b + 2, b + 3); } g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(8).fill([0, 1, 0]).flat(), 3)); g.setIndex(ix);
    const gm = patch(Object.assign(new THREE.MeshStandardMaterial({ map: T.folhas, alphaTest: .35, side: THREE.DoubleSide, roughness: 1, color: new THREE.Color(.62, .60, .55) }), { name: 'grass', alphaToCoverage: true }), { clay: '.55', nrm: 'vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;', vp: 'varying float vY; varying float vCell; uniform float uR2; uniform vec2 uC2;', u: { uR2: U.uR, uC2: U.uC }, fp: 'varying float vY; varying float vCell;', v: 'vec3 ip=instanceMatrix[3].xyz; vY=position.y; vCell=fract(ip.x*7.31+ip.z*3.17)>.5?.5:.75; float fd=(1.-smoothstep(55.,85.,distance(ip,cameraPosition)))*step(distance(ip.xz,uC2),uR2+2.); transformed*=fd; float sw=uWind*.10*position.y*position.y; transformed.x+=sw*sin(uTime*1.9+ip.x*1.1+ip.z*.4); transformed.z+=sw*.6*sin(uTime*1.5+ip.z*.9);', map: 'vec4 tx=texture2D(map,vec2(vCell+vU0.x*.25,.5+vU0.y*.5)); tx.a*=1.3; diffuseColor*=tx;', f: 'diffuseColor.rgb*=.50+.62*vY;', end: 'reflectedLight.directSpecular*=0.; reflectedLight.indirectSpecular*=0.;' });
    const im = new THREE.InstancedMesh(g, gm, n); for (let i = 0; i < n; i++) { const s = a[i * 4 + 2] * .58; m4.compose(V(a[i * 4], -.19, -a[i * 4 + 1]), q4.setFromAxisAngle(UPV, a[i * 4 + 3]), V(s * 1.05, s, s * 1.05)); im.setMatrixAt(i, m4); const b = .82 + .36 * ((i * .618) % 1); im.setColorAt(i, c3.setRGB(b, b * (.97 + .05 * ((i * .37) % 1)), b * .96)); } im.receiveShadow = true; im.computeBoundingSphere(); world.add(im); }

  /* ---------- viaturas ---------- */
  const pops = []; // [grupo, altura final, profundidade, distância]
  { const tyre = patch(Object.assign(new THREE.MeshStandardMaterial({ color: col(38, 38, 39), roughness: .9 }), { name: 'tyre' })), alloy = patch(Object.assign(new THREE.MeshStandardMaterial({ color: col(190, 192, 196), roughness: .25, metalness: .9, side: THREE.DoubleSide }), { name: 'alloy' })), dark = patch(Object.assign(new THREE.MeshStandardMaterial({ color: col(14, 14, 15), roughness: 1 }), { name: 'dark' }));
    const wells = {}; for (const [n, cx, cy, h, c, z] of J.carlist) { const d = J.cars[n], G = new THREE.Group(); G.position.set(cx, z, -cy); G.rotation.y = h + Math.PI; wells[n] ??= { body: geo(d.body), tyre: geo(d.tyre), alloy: geo(d.alloy) };
      const paint = new THREE.Color(c), bm = patch(Object.assign(new THREE.MeshPhysicalMaterial({ map: T[n], alphaTest: .5, roughness: .4, metalness: 0, clearcoat: 1, clearcoatRoughness: .04 }), { name: 'car' + n }), { u: { tM: { value: T[n + '_m'] }, uP: { value: paint } }, fp: 'uniform sampler2D tM; uniform vec3 uP;', f: 'vec3 mk=texture2D(tM,vU0).rgb; diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*uP,mk.r);', r: 'roughnessFactor=mix(mk.g,.42,mk.r);' }); bm.customProgramCacheKey = () => 'car';
      const b = new THREE.Mesh(wells[n].body, bm); b.castShadow = b.receiveShadow = true; G.add(b);
      const under = new THREE.Mesh(new THREE.BoxGeometry(d.L * .90, .30, d.W * .80), dark); under.position.y = .40; under.castShadow = true; G.add(under);
      d.wh.forEach((wx, i) => [1, -1].forEach((s) => { for (const [k, m] of [['tyre', tyre], ['alloy', alloy]]) { const w = new THREE.Mesh(wells[n][k], m); w.position.set(wx, d.rw, -s * (d.half[i] - .118)); w.scale.z = s; if (s < 0) w.scale.x = -1; w.castShadow = w.receiveShadow = true; G.add(w); } }));
      [1, -1].forEach((s) => { const mm = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), n === 'van' ? dark : bm); mm.scale.set(.07, n === 'van' ? .17 : .075, .105); mm.position.set(d.mir[0], d.mir[1] + (n === 'van' ? .22 : .10), s * (d.W / 2 + .06)); if (n !== 'van') { mm.material = bm.mirror ??= patch(Object.assign(new THREE.MeshPhysicalMaterial({ color: paint, roughness: .4, clearcoat: 1 }), { name: 'mir' })); } G.add(mm); });
      world.add(G); pops.push([G, z, 2.9, Math.hypot(cx - 27, -cy + 17)]); } }
  // sinal do ilhéu
  { const s = new THREE.Mesh(new THREE.CylinderGeometry(.32, .32, .02, 40).rotateX(Math.PI / 2), patch(Object.assign(new THREE.MeshStandardMaterial({ color: col(22, 78, 170), roughness: .4 }), { name: 'sinal' }))); s.position.set(64, 2.05, -6.95); s.rotation.y = 2.4; s.castShadow = true; world.add(s); pops.push([s, 2.05, 3, Math.hypot(64 - 27, -6.95 + 17)]); }

  /* ---------- reflexos já calculados: cubo com um nível por rugosidade (ver envbake.py), guardado em sRGB/4 ---------- */
  await pausa(); renderer.shadowMap.needsUpdate = true; const LUZ = 4; let cubo;
  { const N = env0.height * 2 / 3, corte = (x, y, n, m = n) => { const c = document.createElement('canvas'); c.width = c.height = m; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(env0, x, y, n, n, 0, 0, m, m); return c; }, face = (l) => { if (!l) return [0, 1, 2, 3, 4, 5].map((f) => corte(f * N, 0, N)); let x = 0; for (let k = 1; k < l && N >> k >= 8; k++) x += 6 * (N >> k); const n = N >> l; return n < 8 ? face(l - 1).map((c) => { const d = document.createElement('canvas'); d.width = d.height = n; d.getContext('2d').drawImage(c, 0, 0, n, n); return d; }) : [0, 1, 2, 3, 4, 5].map((f) => n === 8 ? corte(x + f * 16, N, 16, 8) : corte(x + f * n, N, n)); };
    const niveis = []; for (let l = 0; N >> l >= 4; l++) niveis.push(face(l)); cubo = new THREE.CubeTexture(niveis[0]); cubo.mipmaps = niveis.slice(1).map((image) => ({ image, width: N })); Object.assign(cubo, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter, isPMREMTexture: true, name: 'reflexos', needsUpdate: true }); scene.environment = cubo; scene.environmentIntensity = LUZ; }
  const glass = (op) => new THREE.ShaderMaterial({ transparent: !op, depthWrite: op, side: op ? THREE.FrontSide : THREE.DoubleSide, blending: op ? THREE.NormalBlending : THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { uE: { value: cubo }, uR: U.uR, uC: U.uC, uS: U.uS, uQ: U.uQ, uG: U.uG }, vertexShader: `varying vec3 w,n; attribute vec2 rk; ${VR} void main(){ vec3 transformed=position; ${RI.obj} w=transformed; n=normal; gl_Position=projectionMatrix*viewMatrix*vec4(transformed,1.); }`, fragmentShader: `varying vec3 w,n; uniform samplerCube uE; uniform float uR; uniform vec2 uC; void main(){ vec3 N=normalize(n),I=normalize(w-cameraPosition); float c=abs(dot(I,N)); if(dot(I,N)>0.) N=-N; float F=.105+.895*pow(1.-c,5.); vec3 R=reflect(I,N+vec3(.004*sin(w.y*1.7+w.z),.003*sin(w.x*2.+w.z*1.3),0.)); R.y+=.13*smoothstep(2.6,3.2,w.y); vec3 e=textureLod(uE,vec3(-R.x,R.yz),.6).rgb*4.; e=mix(e,vec3(dot(e,vec3(.25,.6,.15))),.38)*1.22; float k=smoothstep(uR-5.,uR,distance(w.xz,uC)+w.y*.6); float T=${op ? '0.' : '(1.-F)*.42'}; vec3 col=e*F*1.25+vec3(.010,.013,.016); gl_FragColor=vec4(mix(col,vec3(.55),k),1.-T*(1.-k));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
  const G1 = glass(false), G2 = glass(true); glassGeos.forEach(([n, g]) => { const me = new THREE.Mesh(g, n === 'vidro' ? G1 : G2); me.renderOrder = n === 'vidro' ? 10 : 0; world.add(me); });

  /* ---------- câmara ---------- */
  const camera = new THREE.PerspectiveCamera(40, 1, .5, 5500), controls = new OrbitControls(camera, canvas); Object.assign(controls, { enableDamping: true, dampingFactor: .07, screenSpacePanning: false, minDistance: 3, maxDistance: 230, maxPolarAngle: 1.70, autoRotateSpeed: .55, rotateSpeed: .7, zoomToCursor: true });
  let baseF = 40, dirty = 3; const dim = () => [box.clientWidth, box.clientHeight];
  const lente = () => { const [w, h] = dim(); if (!w || !h) return; camera.aspect = w / h; camera.fov = 2 * Math.atan(quadro.lente(w, h, M, baseF)) * 180 / Math.PI; camera.setViewOffset(w, h, -(M.l - M.r) / 2, -(M.t - M.b) / 2, w, h); dirty = 3; };
  const fit = () => { const [w, h] = dim(); if (!w || !h) return; renderer.setSize(w, h, false); lente(); if (controls.enabled === false && !anim) { const v = ultima && resolver(ultima); if (v) { camera.position.copy(v.p); controls.target.copy(v.t); baseF = v.f; lente(); } } };
  new ResizeObserver(fit).observe(box);
  let ultima = null, anim = null; const ease = (t) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, Q = still ? .001 : 1, sA = new THREE.Spherical(), sB = new THREE.Spherical(), vT = V(0, 0, 0);
  // vista de topo da folha i, ajustada à parte livre do ecrã
  const paperView = (i, m = M) => { const [w, h] = dim(), q = quadro.folha(w, h, m, i); return { p: V(q.x, q.D, q.z + q.D * .001), t: V(q.x, 0, q.z), f: 40 }; };
  // uma vista pode ter variante para ecrã ao alto
  const resolver = (n, m = M) => { if (typeof n !== 'string') return n; if (n.startsWith('folha')) return paperView(+n[5], m); const v = VS[n], [w, h] = dim(); return v.alto && (w - m.l - m.r) < (h - m.t - m.b) * 1.05 ? v.alto : v; };
  const goTo = (n, inst = false, dur = 2000, delay = 0, m = M) => { ultima = n; const v = resolver(n, m); if (inst || still) { anim = null; M = { ...m }; camera.position.copy(v.p); controls.target.copy(v.t); baseF = v.f; lente(); controls.update(); return; } anim = { v, m, s: performance.now() + delay, dur }; };
  const animate = (now) => { const A = anim; if (now < A.s) return; const v = A.v;
    if (!A.p0) { A.p0 = camera.position.clone(); A.t0 = controls.target.clone(); A.f0 = baseF; A.m0 = { ...M }; A.lift = Math.min(14, A.p0.distanceTo(v.p) * .16); sA.setFromVector3(vT.subVectors(A.p0, A.t0)); sB.setFromVector3(vT.subVectors(v.p, v.t)); A.a = sA.clone(); A.b = sB.clone(); A.pole = Math.min(A.a.phi, A.b.phi) < .2; if (A.b.phi < .02) A.b.theta = 0; let d = A.b.theta - A.a.theta; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI; A.dth = d; }
    const t = Math.min(1, (now - A.s) / A.dur), k = ease(t), l = (a, b) => a + (b - a) * k; controls.target.lerpVectors(A.t0, v.t, k);
    if (A.pole) camera.position.setFromSphericalCoords(l(A.a.radius, A.b.radius), l(A.a.phi, A.b.phi), A.a.theta + A.dth * k).add(controls.target); else { camera.position.lerpVectors(A.p0, v.p, k); camera.position.y += Math.sin(k * Math.PI) * A.lift; }
    baseF = l(A.f0, v.f); for (const k2 of 'lrtb') M[k2] = l(A.m0[k2], A.m[k2]); lente(); if (t >= 1) anim = null; };
  controls.addEventListener('start', () => { anim = null; }); controls.addEventListener('change', () => { dirty = 2; const t = controls.target; t.x = THREE.MathUtils.clamp(t.x, -40, 90); t.z = THREE.MathUtils.clamp(t.z, -80, 35); t.y = THREE.MathUtils.clamp(t.y, 0, 12); camera.position.y = Math.max(camera.position.y, .7); });
  /* ---------- papel → maquete → realista ---------- */
  const tw = new Map(), io = (t) => t * t * (3 - 2 * t); let modo = 'real', aviso = () => {}, timers = [];
  const track = (k, b, dur, delay = 0, e = io, end = b, from) => tw.set(k, { b, dur: dur * Q + .01, e, end, from, s: performance.now() + delay * Q });
  const later = (f, ms) => timers.push(setTimeout(f, ms * Q)), say = (m) => { modo = m; aviso(m); };
  const nav = (p) => { controls.mouseButtons.LEFT = p ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE; controls.touches.ONE = p ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE; controls.enableRotate = !p; if (p) controls.autoRotate = false; };
  const reveal = (on, dur = 3600, delay = 0) => track('uR', on ? 260 : 0, dur, delay, on ? (t) => t * t : (t) => 1 - (1 - t) ** 2, on ? 4000 : 0, (a) => a > 900 ? 260 : a);
  const rise = (view, mg = M) => { nav(false); track('uG', 1, 250); track('uS', 1, 3300, 350, (t) => t); track('uF', 0, 1500, 2700); track('uQ', 900, 3000, 2500, (t) => t * t * t, 4000); goTo(view, false, 4300, 250 * Q, mg); };
  const setModo = (m, { view = 'aerea', intro = false, mg = M } = {}) => { timers.forEach(clearTimeout); timers = []; const was = modo, flat = U.uS.value < .999 || U.uF.value > .001 || U.uQ.value < 899;
    if (m === 'papel') { const d = U.uR.value > 1 ? 650 : 0; reveal(false, 900); track('uQ', 0, 1500, d, (t) => 1 - (1 - t) ** 3, 0, (a) => Math.min(a, 700)); track('uF', 1, 900, d + 500); track('uS', 0, 2000, d + 600, (t) => t); track('uG', 0, 250, d + 1800); nav(true); goTo('folha' + folha, false, 2600, d * Q, mg); say(m); }
    else if (flat) { rise(view, mg); if (m === 'real') { reveal(true, 3600, intro ? 6400 : 5600); say('maquete'); later(() => say('real'), intro ? 6400 : 5600); } else { reveal(false, 500); say(m); } }
    else { reveal(m === 'real', was === m ? 1 : m === 'real' ? 3000 : 2600); say(m); } };
  // folhas: 0 implantação · 1 piso · 2 cobertura. As de cima entram e saem a deslizar
  let folha = 0; const nomes = ['folha02', 'folha05', 'folha06'], pedidas = {}; const pedir = (i) => pedidas[i] ??= (i === 0 && folha0 ? folha0.decode().then(() => Object.assign(new THREE.Texture(folha0), { needsUpdate: true })) : loader.loadAsync(DIR + nomes[i] + (small ? '_s' : '') + '.webp')).then((t) => { t.colorSpace = THREE.NoColorSpace; t.anisotropy = ANI; renderer.initTexture(t); U['uP' + i].value = t; dirty = 3; });
  const setFolha = async (i, mover = true, mg = null) => { await pedir(i); if (typeof mover === 'function') mover = mover(); const o = U.uOf.value, e = (t) => 1 - (1 - t) ** 3; if (i === 1 && o.z < .5) o.y = 0; if (i === 0 && o.z < .5) o.y = 1; folha = i; tw.set('f1', { obj: o, key: 'y', b: i === 1 || i === 2 && o.y < .5 ? 0 : 1, dur: 850 * Q + .01, e, s: performance.now() }); tw.set('f2', { obj: o, key: 'z', b: i === 2 ? 0 : 1, dur: 850 * Q + .01, e, s: performance.now() }); if (mover) goTo('folha' + i, false, 1100, 0, mg ?? M); };
  const papel0 = () => { U.uS.value = U.uQ.value = U.uG.value = U.uR.value = 0; U.uF.value = 1; nav(true); goTo('folha0', true); renderer.shadowMap.needsUpdate = true; modo = 'papel'; };
  let pedido = 0; const ir = ({ modo: m, vista = 'aerea', folha: f = 0 }, mg = M, { rapido = false } = {}) => { const eu = ++pedido, dur = rapido ? 1 : 2200;
    if (m === 'papel') { if (f !== folha) setFolha(f, () => pedido === eu, mg); if (modo !== 'papel') setModo('papel', { mg }); else if (f === folha) goTo('folha' + f, rapido, 1200, 0, mg); return; }
    const plano = U.uS.value < .999 || U.uF.value > .001 || U.uQ.value < 899; if (plano) { setModo(m, { view: vista, mg }); return; }
    if (m !== modo) setModo(m); goTo(vista, rapido, dur, 0, mg); };
  // modo livre: a pessoa comanda a câmara; fora dele a página rola normalmente por cima do modelo
  const livre = (on, mg = M) => { controls.enabled = on; canvas.style.touchAction = on ? 'none' : 'auto'; if (!on) controls.autoRotate = false; M = { ...mg }; fit(); };
  let nSh = 0; const growth = (k) => { const q = U.uQ.value; for (const [o, y, D, d] of pops) { const t = THREE.MathUtils.clamp((q - d) / 16, 0, 1), e = t * t * (3 - 2 * t); o.position.y = y - D * (1 - e); o.visible = e > 0; } under.visible = U.uF.value > 0 || U.uS.value < 1; if (k && (!small || nSh++ % 2 === 0)) renderer.shadowMap.needsUpdate = true; };
  let vis = true, wind = !small && !still; U.uWind.value = wind ? 1 : 0; new IntersectionObserver((e) => { vis = e[0].isIntersecting; }).observe(box);
  let meia = 0, ult = 0, lentos = 0, cortes = 0, rumo = 9; const dir2 = V(0, 0, 0);
  const ritmo = (now, ativo) => { const dt = now - ult; ult = now; if (!poupar || !ativo || dt > 400) return; lentos = dt > 42 ? lentos + 1 : Math.max(0, lentos - .5); if (lentos > 14 && cortes < 2) { cortes++; lentos = 0; renderer.setPixelRatio(Math.max(1, renderer.getPixelRatio() * .78)); fit(); } };
  const frame = (now) => { let act = (wind && U.uF.value < 1 && (meia ^= 1)) || controls.autoRotate; ritmo(now, !!(anim || tw.size)); if (anim) { animate(now); act = true; }
    let grew = 0; for (const [k, w] of tw) { if (now < w.s) continue; const O = w.obj || U[k], f = w.obj ? w.key : 'value'; w.a ??= w.from ? w.from(O[f]) : O[f]; const t = Math.min(1, (now - w.s) / w.dur); O[f] = t >= 1 ? w.end ?? w.b : w.a + (w.b - w.a) * w.e(t); if (k === 'uS' || k === 'uQ') grew = t >= 1 ? 2 : Math.max(grew, 1); if (k === 'uF') grew ||= .5; if (t >= 1) tw.delete(k); act = true; } if (grew) { if (grew === 2) nSh = 0; growth(grew >= 1); }
    controls.update(); U.uTime.value = now / 1000; if (act || dirty > 0) { dirty--; renderer.render(scene, camera); dir2.subVectors(controls.target, camera.position); const r = Math.atan2(dir2.x, -dir2.z); if (Math.abs(r - rumo) > .004) { rumo = r; onCam(r); } return true; } return false; };
  const start = () => renderer.setAnimationLoop((n) => { if (vis && !document.hidden) frame(performance.now()); });
  goTo('aerea', true); growth(true); avanca('prep', .4); await pausa(); await renderer.compileAsync(scene, camera); avanca('prep', .8); await pausa();
  if (clay) { frame(performance.now()); await pedir(0); await pausa(); papel0(); growth(true); } avanca('prep', 1);
  return { start, goTo, reveal, setModo, ir, livre, get margens() { return M; }, setFolha, paperView, pedir, papel0, tw, get modo() { return modo; }, get folha() { return folha; }, set onModo(f) { aviso = f; }, controls, camera, renderer, scene, U, frame, invalidate: () => { dirty = 3; } };
}
