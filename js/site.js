// Cais da Estação: liga o scroll da página ao modelo 3D, abre o modo de exploração e o visor de folhas.
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const raiz = document.documentElement, vista = $('#vista'), canvas = $('#c'), caps = $$('.cap');
const marcar = (lista, sim) => lista.forEach((b) => b.setAttribute('aria-pressed', sim(b)));

/* ---------- 1. o que cada capítulo mostra ---------- */
const V = (p, t, f) => ({ p: { x: p[0], y: p[1], z: p[2] }, t: { x: t[0], y: t[1], z: t[2] }, f });
const vistas = { // «alto» = variante para ecrã ao alto
  aerea: { ...V([80, 34, 34], [24, 0, -17], 40), alto: V([92, 46, 40], [28, 0, -19], 40) },
  volumes: { ...V([74, 27, -46], [22, 1, -22], 38), alto: V([92, 40, -52], [24, 0, -22], 40) },
  fachada: { ...V([38.5, 1.8, -25.5], [21.5, 3.1, -26.2], 40), alto: V([41, 1.9, -25.2], [21.5, 2.8, -26.6], 42) },
  entrada: { ...V([57.5, 1.75, -27], [22, 3.2, -30.6], 49), alto: V([64, 2.2, -25.5], [24, 2.6, -30], 46) },
  patio: { ...V([62, 12, -34], [29, 0, -18], 44), alto: V([72, 17, -38], [27, 0, -20], 42) },
  poente: { ...V([-28, 22, -6], [8, 0, -31], 38), alto: V([-37, 31, -10], [3, 0, -34], 40) },
};
const estados = {
  capa: { modo: 'real', vista: 'aerea' },
  implantacao: { modo: 'papel', folha: 0 },
  piso: { modo: 'papel', folha: 1 },
  volumes: { modo: 'maquete', vista: 'volumes' },
  fachada: { modo: 'real', vista: 'fachada' },
  patio: { modo: 'real', vista: 'patio' },
  tardoz: { modo: 'real', vista: 'poente' },
};
const nomeVista = { aerea: 'aérea', volumes: 'de nascente', rua: 'da rua', fachada: 'frente de um armazém', entrada: 'da entrada', patio: 'do pátio', poente: 'de poente', topo: 'de topo' };
const folhas = [['Planta de implantação', '01', '1:200'], ['Planta do piso', '04', '1:100'], ['Planta de cobertura', '05', '1:100']];

/* ---------- 2. carimbo ---------- */
const cPeca = $('#cPeca'), cDes = $('#cDes'), cEsc = $('#cEsc'), agulha = $('#agulha');
const carimbo = (modo, onde, folha = 0) => { const f = modo === 'papel' && folhas[folha]; cPeca.textContent = f ? f[0] : (modo === 'maquete' ? 'Maquete' : 'Modelo 3D') + ', ' + nomeVista[onde]; cDes.parentNode.hidden = cEsc.parentNode.hidden = !f; if (f) { cDes.textContent = f[1]; cEsc.textContent = f[2]; } };

/* ---------- 3. modelo ---------- */
let v = null, atual = 'capa', livre = false, abertura = 0, vistaLivre = 'aerea';
const barra = $('#barra'), progresso = $('#progresso'), bE = $('#explorar');

const capituloVisivel = () => { const y = innerHeight * .72; return (caps.find((c) => { const r = c.getBoundingClientRect(); return r.top <= y && r.bottom > y; }) || (caps[0].getBoundingClientRect().top > y ? caps[0] : caps[caps.length - 1])).dataset.cap; };
const mostrar = (cap, opcoes) => { atual = cap; const e = estados[cap]; if (!v) return; clearTimeout(abertura); abertura = 0; v.ir(e, cais.margens(cap), opcoes); carimbo(e.modo, e.vista, e.folha); };
// muda quando um capítulo se mantém no ecrã um instante; assim, saltar pelo menu não dispara todos os estados do caminho
let espera = 0, candidato = 'capa';
const aoRolar = () => { if (livre) return; const c = capituloVisivel(); if (c === candidato) return; candidato = c; clearTimeout(espera); if (c !== atual) espera = setTimeout(() => { if (candidato === c && c !== atual && !livre) mostrar(c); }, 170); };
addEventListener('scroll', aoRolar, { passive: true });
let larg = innerWidth; addEventListener('resize', () => { if (innerWidth === larg) return; larg = innerWidth; if (v && !livre && !abertura) mostrar(atual, { rapido: true }); });

async function arrancar() {
  const { createReal } = await import('./visualizador.js');
  v = await createReal({ canvas, box: vista, quadro: cais.quadro, margens: cais.margens('capa'), vistas, folha0: cais.folha0, poupar: !/fixo/.test(location.search), onProgress: (p) => { const n = Math.round(p * 100); barra.style.width = n + '%'; bE.textContent = `A preparar 3D, ${n} %`; }, onCam: (r) => agulha.setAttribute('transform', `rotate(${(-r * 180 / Math.PI).toFixed(1)})`) });
  window.__v = v; v.livre(false, cais.margens('capa')); v.papel0(); v.invalidate(); v.frame(performance.now());
  canvas.classList.add('on'); progresso.classList.add('fim'); setTimeout(() => { $('#mesa').remove(); progresso.remove(); }, 600); bE.disabled = false; bE.innerHTML = 'Explorar<span> o modelo</span>'; v.start(); v.pedir(1);
  v.onModo = (m) => { if (livre) { marcar($$('[data-modo]'), (b) => b.dataset.modo === m); return; } if (atual === 'capa') carimbo(m, 'aerea'); };
  const c = capituloVisivel(); if (c !== 'capa') { mostrar(c); return; }
  // abertura: a planta fica um instante e os armazéns sobem dela
  abertura = setTimeout(() => { abertura = 0; v.setModo('real', { intro: true, mg: cais.margens('capa') }); }, Math.max(1100, 2600 - (performance.now() - cais.tFolha)));
}
arrancar().catch((e) => { console.error(e); progresso.remove(); bE.hidden = true; $('#dica').textContent = 'Este navegador não consegue abrir o modelo 3D. As peças desenhadas estão mais abaixo.'; });

/* ---------- 4. explorar em ecrã inteiro ---------- */
const comandos = $('#comandos'), gF = $('#gFolhas'), gV = $('#gVistas'), gR = $('#gRodar'), bR = $('#rodar'), zero = { l: 0, r: 0, t: 0, b: 0 }; let foco = null;
const paineis = (papel) => { gF.hidden = !papel; gV.hidden = gR.hidden = papel; };
const margensLivre = () => ({ ...zero, b: innerWidth < 900 ? 124 : 76 });
const abrir = () => { if (!v || livre) return; clearTimeout(abertura); abertura = 0; livre = true; foco = document.activeElement; const e = estados[atual], papel = e.modo === 'papel'; raiz.classList.add('explora'); comandos.hidden = false; vistaLivre = vistas[e.vista] || papel ? e.vista || 'aerea' : 'aerea';
  marcar($$('[data-modo]'), (b) => b.dataset.modo === e.modo); marcar($$('[data-vista]'), (b) => b.dataset.vista === e.vista); marcar($$('[data-folha]'), (b) => +b.dataset.folha === (e.folha || 0)); paineis(papel); bR.setAttribute('aria-pressed', false);
  requestAnimationFrame(() => { v.livre(true, zero); v.ir(e, papel ? margensLivre() : zero); v.pedir(1); v.pedir(2); }); $('#fechar').focus({ preventScroll: true }); history.pushState({ explora: 1 }, ''); };
const fechar = (deHistorico) => { if (!livre) return; livre = false; raiz.classList.remove('explora'); comandos.hidden = true; v.livre(false, zero); requestAnimationFrame(() => { candidato = capituloVisivel(); mostrar(candidato); }); foco && foco.focus({ preventScroll: true }); if (deHistorico !== true && history.state && history.state.explora) history.back(); };
bE.addEventListener('click', abrir); canvas.addEventListener('click', () => { if (!livre) abrir(); }); $('#fechar').addEventListener('click', () => fechar()); addEventListener('popstate', () => fechar(true));
$$('[data-modo]').forEach((b) => b.addEventListener('click', () => { const m = b.dataset.modo, era = v.modo === 'papel'; paineis(m === 'papel'); if (m === 'papel') { bR.setAttribute('aria-pressed', false); marcar($$('[data-folha]'), (x) => +x.dataset.folha === v.folha); } else if (era) marcar($$('[data-vista]'), (x) => x.dataset.vista === 'aerea'); v.setModo(m, { mg: m === 'papel' ? margensLivre() : zero }); marcar($$('[data-modo]'), (x) => x === b); }));
$$('[data-folha]').forEach((b) => b.addEventListener('click', () => { marcar($$('[data-folha]'), (x) => x === b); v.setFolha(+b.dataset.folha, true, margensLivre()); }));
$$('[data-vista]').forEach((b) => b.addEventListener('click', () => { marcar($$('[data-vista]'), (x) => x === b); v.goTo(b.dataset.vista, false, 2000, 0, zero); }));
bR.addEventListener('click', () => { v.controls.autoRotate = !v.controls.autoRotate; bR.setAttribute('aria-pressed', v.controls.autoRotate); v.invalidate(); });

/* ---------- 5. áreas: a linha da tabela acende o armazém na planta, e vice-versa ---------- */
const acender = (u) => $$('[data-u]').forEach((x) => x.classList.toggle('on', x.dataset.u === u));
$$('[data-u]').forEach((x) => { x.addEventListener('pointerenter', () => acender(x.dataset.u)); x.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') acender(null); }); x.addEventListener('click', () => acender(x.dataset.u)); });

/* ---------- autoria: barra com três pontos que abre no contacto, com o rato ou ao toque ---------- */
const autoria = $('#autoria'), fim = $('.fim');
if (autoria && fim && 'IntersectionObserver' in window) {
  // cada letra leva a distância ao «i», para o nome sair do ponto
  let n = 2; const i = $('.dslogo .i');
  [$('.dslogo b'), i, $('.dslogo .l')].forEach((el) => [...el.childNodes].filter((no) => no.nodeType === 3).forEach((no) => no.replaceWith(...[...no.data].map((c) => { if (c === ' ') return c; const s = document.createElement('span'); s.className = 'n'; s.textContent = c; s.style.setProperty('--n', c === 'ı' ? 0 : c === 'd' ? 1 : n++); return s; }))));
  [['.dslogo .f', 1], ['.dslogo .tag', n + 1]].forEach(([q, v]) => { $(q).classList.add('n'); $(q).style.setProperty('--n', v); });
  [-1, 1, 0].forEach((x) => { const p = document.createElement('span'); p.className = x ? 'ponto' : 'ponto meio'; p.style.setProperty('--x', x); i.append(p); });
  autoria.classList.add('pronta');

  const razoes = new Set(); let relogio = 0;
  const acertar = (razao, sim) => {
    razoes[sim ? 'add' : 'delete'](razao); const abre = razoes.size > 0; if (abre === autoria.classList.contains('aberta')) return;
    autoria.classList.toggle('aberta', abre); clearTimeout(relogio);
    if (abre) relogio = setTimeout(() => autoria.classList.add('vivo'), 850); else autoria.classList.remove('vivo');
  };
  // abre com 60 % do contacto à vista e só volta a fechar abaixo de um terço
  const [fecha, abre] = [34, 60].map((v) => { const m = document.createElement('span'); m.className = 'marca-fim'; m.style.top = v + '%'; fim.append(m); return m; });
  const olho = new IntersectionObserver((es) => es.forEach((e) => {
    const passou = e.isIntersecting || e.boundingClientRect.top < 0;
    if (e.target === fim) autoria.classList.toggle('perto', e.isIntersecting);
    else if (e.target === abre) { if (passou) acertar('scroll', true); }
    else if (!passou) { acertar('scroll', false); acertar('toque', false); }
  }));
  [fim, fecha, abre].forEach((e) => olho.observe(e));
  autoria.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && acertar('rato', true));
  autoria.addEventListener('pointerleave', () => acertar('rato', false));
  autoria.addEventListener('click', () => autoria.classList.contains('aberta') || acertar('toque', true));
  autoria.addEventListener('focusin', () => acertar('foco', true)); autoria.addEventListener('focusout', () => acertar('foco', false));

  // a teia do logótipo só é pedida perto do fim da página
  const pedir = new IntersectionObserver((es) => { if (!es.some((e) => e.isIntersecting)) return; pedir.disconnect(); fetch('imagens/diferent-spots-teia.svg').then((r) => r.ok ? r.text() : Promise.reject(r.status)).then((t) => { $('.dot', autoria).innerHTML = t; }).catch(() => {}); }, { rootMargin: '700px 0px' });
  pedir.observe(fim);
}

/* ---------- 6. visor de folhas e imagens, com zoom ---------- */
const visor = $('#visor'), palco = $('.vpalco'), im = $('.vpalco img'), titulo = $('#vTitulo'), st = { s: 1, x: 0, y: 0, min: 1, w: 1, h: 1 }; let antes = null, pedidoImg = 0;
const aplicar = () => { im.style.transform = `translate(${st.x}px,${st.y}px) scale(${st.s})`; };
const prender = () => { const W = palco.clientWidth, H = palco.clientHeight, w = st.w * st.s, h = st.h * st.s; st.x = w <= W ? (W - w) / 2 : Math.min(0, Math.max(W - w, st.x)); st.y = h <= H ? (H - h) / 2 : Math.min(0, Math.max(H - h, st.y)); };
const ajustar = () => { const g = innerWidth < 620 ? 0 : 28; st.min = Math.min((palco.clientWidth - 2 * g) / st.w, (palco.clientHeight - 2 * g) / st.h); st.s = st.min; prender(); aplicar(); };
const zoom = (f, cx = palco.clientWidth / 2, cy = palco.clientHeight / 2) => { const n = Math.min(Math.max(st.s * f, st.min), Math.max(2, st.min * 1.5)), k = n / st.s; st.x = cx - (cx - st.x) * k; st.y = cy - (cy - st.y) * k; st.s = n; prender(); aplicar(); };
const abrirVisor = (src, texto, leve) => { antes = document.activeElement; visor.hidden = false; document.body.style.overflow = 'hidden'; titulo.textContent = texto; const eu = ++pedidoImg, por = (i) => { st.w = i.naturalWidth; st.h = i.naturalHeight; im.style.width = st.w + 'px'; im.style.height = st.h + 'px'; im.src = i.src; ajustar(); }; im.alt = texto; if (leve.complete && leve.naturalWidth) por(leve); const cheia = new Image(); cheia.onload = () => { if (eu === pedidoImg && !visor.hidden) por(cheia); }; cheia.src = src; $('#vFechar').focus(); };
const fecharVisor = () => { visor.hidden = true; document.body.style.overflow = ''; im.removeAttribute('src'); antes && antes.focus({ preventScroll: true }); };
$$('.des').forEach((b) => b.dataset.src && b.addEventListener('click', () => abrirVisor(b.dataset.src, `Desenho ${b.dataset.des}, ${b.dataset.titulo.toLowerCase()}, escala ${b.dataset.escala}`, $('img', b))));
$$('[data-img]').forEach((b) => b.addEventListener('click', () => abrirVisor(b.dataset.img, $('figcaption', b.parentNode).textContent, $('img', b))));
$('#vFechar').addEventListener('click', fecharVisor); $$('[data-z]').forEach((b) => b.addEventListener('click', () => b.dataset.z === 'tudo' ? ajustar() : zoom(b.dataset.z === 'mais' ? 1.6 : 1 / 1.6)));
palco.addEventListener('wheel', (e) => { e.preventDefault(); const r = palco.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0016)), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
palco.addEventListener('dblclick', (e) => { const r = palco.getBoundingClientRect(); if (st.s > st.min * 1.05) ajustar(); else zoom(3, e.clientX - r.left, e.clientY - r.top); });
const dedos = new Map(); let pinca = 0;
palco.addEventListener('pointerdown', (e) => { palco.setPointerCapture(e.pointerId); dedos.set(e.pointerId, [e.clientX, e.clientY]); palco.classList.add('arrasta'); if (dedos.size === 2) { const [a, b] = [...dedos.values()]; pinca = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
palco.addEventListener('pointermove', (e) => { const p = dedos.get(e.pointerId); if (!p) return; const q = [e.clientX, e.clientY]; dedos.set(e.pointerId, q); if (dedos.size === 2) { const [a, b] = [...dedos.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), r = palco.getBoundingClientRect(); st.x += (q[0] - p[0]) / 2; st.y += (q[1] - p[1]) / 2; zoom(d / pinca, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); pinca = d; } else { st.x += q[0] - p[0]; st.y += q[1] - p[1]; prender(); aplicar(); } });
['pointerup', 'pointercancel'].forEach((n) => palco.addEventListener(n, (e) => { dedos.delete(e.pointerId); if (!dedos.size) palco.classList.remove('arrasta'); }));
addEventListener('resize', () => { if (!visor.hidden) ajustar(); });

addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!visor.hidden) fecharVisor(); else if (livre) fechar(); } else if (!visor.hidden) { if (e.key === '+' || e.key === '=') zoom(1.6); else if (e.key === '-') zoom(1 / 1.6); else if (e.key === '0') ajustar(); else if (e.key === 'Tab') { const f = $$('button', visor), i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus(); } } });
