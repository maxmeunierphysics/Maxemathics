/* Microanneau — interface (onglets Anneau, Mesure, Squeezing). Tout est calculé sur l'appareil. */
'use strict';
{
const P = window.PHY, $ = s => document.querySelector(s), NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids) if (c != null && c !== false) e.append(c);
  return e;
};
const sv = (tag, attrs = {}, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
const store = { get(k, d) { try { const v = localStorage.getItem('mr-' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('mr-' + k, JSON.stringify(v)); } catch (e) {} } };
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 2200); };

/* ---------- valeurs (avec des exemples par défaut : anneau SiN, FSR 75 GHz) ---------- */
const DEF = {
  tab: 'ring', lam: 1560, R: 302.9, ng: 2.1, neff: 1.9, loss: 0.03, K1: 0.2, K2: 0.2, Pin: 10, cfg: 'ap',
  mLam: 1560, mW: 0.3, mWu: 'pm', mER: 6, mNg: 2.1,
  sl: ['R', 'loss', 'K1', 'ratio', 'th'], slPlot: 'spec', link: 'off',
  nl: 'chi3', ratio: 50, esc: 60, outdB: 3, qe: 90, vis: 95, th: 20, f: 10, lw: 150, iSm: -3, iSp: 8
};
const V = Object.assign({}, DEF, store.get('v', {}));
const save = () => store.set('v', V);
const num = s => parseFloat(String(s).replace(/\s/g, '').replace(',', '.'));

/* ---------- format des nombres ---------- */
const SUP = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
function fmt(v, d = 4) {
  if (v === Infinity) return '∞';
  if (v == null || !isFinite(v)) return '—';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) {
    let e = Math.floor(Math.log10(a)), m = v / 10 ** e;
    if (Math.abs(+m.toFixed(2)) >= 10) { m /= 10; e++; }
    return m.toFixed(2).replace('.', ',') + ' × 10' + [...String(e)].map(c => SUP[c]).join('');
  }
  return v.toLocaleString('fr-FR', { maximumSignificantDigits: d });
}
const dBs = v => (v > 0 ? '+' : '') + fmt(v, 3);

/* ---------- briques d'interface ---------- */
const inputs = {}, updaters = [], segSyncs = [], lastRing = {}, lastSq = {};
function field(id, lab, unit, hint) {
  const inp = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', value: String(V[id]).replace('.', ','), 'aria-label': lab });
  inp.addEventListener('input', () => { const v = num(inp.value), ok = isFinite(v); inp.classList.toggle('err', !ok); if (ok) { V[id] = v; save(); update(); } });
  inputs[id] = inp;
  const u = el('span', { class: 'u', text: unit });
  const row = el('div', { class: 'f' }, el('label', {}, lab, hint ? el('small', { text: hint }) : null), inp, u);
  row.unit = u;
  return row;
}
const setVal = (id, v) => { V[id] = +(+v).toPrecision(5); if (inputs[id]) { inputs[id].value = String(V[id]).replace('.', ','); inputs[id].classList.remove('err'); } };
function seg(id, opts, after) {
  const g = el('span', { class: 'seg' });
  const sync = () => g.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === V[id])));
  for (const [v, t] of opts) g.append(el('button', { 'data-v': v, text: t, onclick: () => { V[id] = v; save(); sync(); after && after(); update(); } }));
  sync(); segSyncs.push(sync); return g;
}
const kpi = (label, val, unit, hl) => el('div', { class: 'kpi' + (hl ? ' hl' : '') }, el('span', { text: label }), el('b', {}, val, unit ? el('i', { text: unit }) : null));
const rows = list => el('dl', {}, ...list.filter(Boolean).flatMap(([k, v, h]) => [el('dt', {}, k, h ? el('small', { text: h }) : null), el('dd', { text: v })]));

/* ---------- graphique SVG minimal ---------- */
function ticks(a, b, n = 5) {
  const st0 = (b - a) / n, mag = 10 ** Math.floor(Math.log10(st0)), f = st0 / mag, st = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag, out = [];
  for (let v = Math.ceil(a / st) * st; v <= b + st * 1e-9; v += st) out.push(+v.toPrecision(10));
  return out;
}
function chart(fig) {
  const svg = sv('svg'); fig.append(svg); let D = null;
  const draw = () => {
    const W = fig.clientWidth, H = fig.clientHeight; if (!D || W < 20) return;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.replaceChildren();
    const ml = 46, mr = 10, mt = 10, mb = 38, [x0, x1] = D.xr, [y0, y1] = D.yr;
    const X = x => ml + (x - x0) / (x1 - x0) * (W - ml - mr), Y = y => mt + (1 - (y - y0) / (y1 - y0)) * (H - mt - mb);
    const g = sv('g', { 'font-size': 11, fill: 'var(--mut)' }); svg.append(g);
    for (const t of ticks(y0, y1, 5)) { g.append(sv('line', { x1: ml, x2: W - mr, y1: Y(t), y2: Y(t), stroke: 'var(--line)' })); g.append(sv('text', { x: ml - 6, y: Y(t) + 4, 'text-anchor': 'end' }, fmt(t, 3))); }
    for (const t of ticks(x0, x1, W < 420 ? 4 : 6)) g.append(sv('text', { x: X(t), y: H - mb + 16, 'text-anchor': 'middle' }, fmt(t, 3)));
    g.append(sv('text', { x: (ml + W - mr) / 2, y: H - 4, 'text-anchor': 'middle' }, D.xl));
    g.append(sv('text', { x: 12, y: mt + (H - mt - mb) / 2, 'text-anchor': 'middle', transform: `rotate(-90 12 ${mt + (H - mt - mb) / 2})` }, D.yl));
    for (const h of D.hlines || []) svg.append(sv('line', { x1: ml, x2: W - mr, y1: Y(h), y2: Y(h), stroke: 'var(--mut)', 'stroke-width': 1 }));
    for (const s of D.series) {
      const d = s.xs.map((x, i) => (i ? 'L' : 'M') + X(x).toFixed(1) + ' ' + Y(Math.max(y0, Math.min(y1, s.ys[i]))).toFixed(1)).join('');
      svg.append(sv('path', { d, fill: 'none', stroke: s.color, 'stroke-width': s.w || 2.2, 'stroke-dasharray': s.dash || 'none', 'stroke-linejoin': 'round' }));
    }
    for (const m of D.marks || []) if (m.x >= x0 && m.x <= x1) svg.append(sv('line', { x1: X(m.x), x2: X(m.x), y1: mt, y2: H - mb, stroke: m.color || 'var(--ink)', 'stroke-dasharray': '4 4', 'stroke-width': 1.2 }));
  };
  const ro = new ResizeObserver(draw); ro.observe(fig);
  return d => { D = d; draw(); };
}
const legend = items => el('div', { class: 'leg' }, ...items.map(([c, t, dash]) => el('span', {}, el('i', { style: `background:${c};${dash ? 'opacity:.6' : ''}` }), t)));

/* =========================================================
   Onglet ANNEAU
   ========================================================= */
const ringOut = el('div'), ringKpi = el('div', { class: 'kpis' }), ringFig = el('div', { class: 'fig' }), ringLeg = el('div');
const k2Row = field('K2', 'Couplage bus 2 (κ₂²)', '%', 'puissance couplée au bus de sortie');
const drawRing = chart(ringFig);
$('#ring').append(
  el('div', { class: 'stack' },
    el('div', { class: 'card' }, el('h2', { text: 'Géométrie et matériau' }),
      field('lam', 'Longueur d’onde λ₀', 'nm'),
      field('R', 'Rayon R', 'µm', 'L = 2πR'),
      field('ng', 'Indice de groupe ng', '', 'fixe le FSR'),
      field('neff', 'Indice effectif neff', '', 'ordre de résonance (0 = ignorer)'),
      field('loss', 'Pertes de propagation', 'dB/cm')),
    el('div', { class: 'card' }, el('h2', { text: 'Couplage' }),
      el('div', { class: 'segrow' }, el('span', { text: 'Configuration' }), seg('cfg', [['ap', 'All-pass'], ['ad', 'Add-drop']])),
      field('K1', 'Couplage bus 1 (κ₁²)', '%', 'puissance couplée, t₁² = 1 − κ₁²'),
      k2Row,
      field('Pin', 'Puissance dans le bus', 'mW', 'pour la puissance intracavité'))),
  el('div', { class: 'stack' },
    ringKpi,
    el('div', { class: 'card' }, el('h2', { text: 'Transmission autour d’une résonance' }), ringFig, ringLeg),
    el('div', { class: 'card' }, el('h2', { text: 'Tous les résultats' }), ringOut,
      el('div', { style: 'margin-top:12px' }, el('button', { class: 'btn', text: 'Envoyer η_esc et largeur vers Squeezing', onclick: () => {
        const r = ringNow(); if (!r) return;
        setVal('esc', r.etaEsc * 100); setVal('lw', r.dnu / 1e6); save(); showTab('sq'); update(); toast('η_esc et largeur repris de l’anneau');
      } })))));
function ringNow() {
  const ok = V.lam > 0 && V.R > 0 && V.ng > 0 && V.loss >= 0 && V.K1 > 0 && V.K1 < 100 && (V.cfg === 'ap' || (V.K2 > 0 && V.K2 < 100));
  if (!ok) return null;
  return P.ring({ lam: V.lam * 1e-9, R: V.R * 1e-6, ng: V.ng, neff: V.neff, lossdB: V.loss, K1: V.K1 / 100, K2: V.K2 / 100, addDrop: V.cfg === 'ad', Pin: V.Pin * 1e-3 });
}
function updateRing() {
  const ad = V.cfg === 'ad'; k2Row.hidden = !ad;
  const r = ringNow(); lastRing.r = r;
  if (!r) { ringKpi.replaceChildren(el('p', { class: 'note', text: 'Vérifie les valeurs : rayon, indices et couplages doivent être positifs, couplage < 100 %.' })); ringOut.replaceChildren(); drawRing(null); return; }
  const fwPm = r.FWHMm * 1e12;
  ringKpi.replaceChildren(
    kpi('Q chargé', fmt(r.QL), '', true),
    kpi('Largeur FWHM', fwPm >= 1000 ? fmt(fwPm / 1000) : fmt(fwPm), fwPm >= 1000 ? 'nm' : 'pm'),
    kpi('FSR', fmt(r.FSRHz / 1e9), 'GHz'),
    kpi(ad ? 'Extinction (through)' : 'Extinction', fmt(r.ER, 3), 'dB'));
  ringOut.replaceChildren(rows([
    ['Régime de couplage', r.regime, ad ? 'comparaison t₁ / (a·t₂)' : 'comparaison t₁ / a'],
    ['Q intrinsèque Q_i', fmt(r.Qi)],
    ['Q de couplage bus 1 Q_c1', fmt(r.Qc1)],
    ad ? ['Q de couplage bus 2 Q_c2', fmt(r.Qc2)] : null,
    ['Largeur Δν (FWHM)', fmt(r.dnu / 1e6) + ' MHz'],
    ['FSR (longueur d’onde)', fmt(r.FSRm * 1e9) + ' nm'],
    ['Finesse', fmt(r.F)],
    ['Durée de vie des photons τ', fmt(r.tau * 1e9) + ' ns'],
    ['t₁ / κ₁', fmt(r.t1, 5) + ' / ' + fmt(r.k1, 4)],
    ad ? ['t₂ / κ₂', fmt(r.t2, 5) + ' / ' + fmt(r.k2, 4)] : null,
    ['a (transmission sur un tour)', fmt(r.a, 6), 'en amplitude'],
    ['Transmission through à résonance', fmt(r.Tthru * 100, 3) + ' %'],
    ad ? ['Transmission drop à résonance', fmt(r.Tdrop * 100, 3) + ' %'] : null,
    ['Efficacité d’extraction η_esc', fmt(r.etaEsc * 100, 3) + ' %', 'vers le bus 1 : Q_L / Q_c1'],
    ['Surtension |E_anneau/E_bus|²', fmt(r.build)],
    ['Puissance intracavité', fmt(r.Pcirc) + ' W', `pour ${fmt(V.Pin)} mW dans le bus, à résonance`],
    ['Circonférence L', fmt(r.L * 1e3) + ' mm'],
    r.m ? ['Ordre m / résonance la plus proche', `${r.m} / ${fmt(r.lamRes * 1e9, 7)} nm`, 'λ_m = neff·L / m'] : null
  ]));
  const span = Math.min(3 * r.FWHMm, r.FSRm / 2), useNm = span > 2e-9, k = useNm ? 1e9 : 1e12, xs = [], th = [], dr = [];
  for (let i = 0; i <= 400; i++) { const d = -span + 2 * span * i / 400, s = P.spectrum(r, ad, 2 * Math.PI * d / r.FSRm); xs.push(d * k); th.push(s.thru); dr.push(s.drop); }
  drawRing(lastRing.plot = { xr: [-span * k, span * k], yr: [0, 1], xl: `Désaccord Δλ (${useNm ? 'nm' : 'pm'})`, yl: 'Transmission', series: [{ xs, ys: th, color: 'var(--co2)' }].concat(ad ? [{ xs, ys: dr, color: 'var(--or)' }] : []) });
  ringLeg.replaceChildren(legend([['var(--co2)', 'Through']].concat(ad ? [['var(--or)', 'Drop']] : [])));
}

/* =========================================================
   Onglet MESURE
   ========================================================= */
const measKpi = el('div', { class: 'kpis' }), measOut = el('div');
const wRow = field('mW', 'Largeur mesurée (FWHM)', 'pm');
$('#meas').append(
  el('div', { class: 'stack' },
    el('div', { class: 'card' }, el('h2', { text: 'Résonance mesurée (all-pass)' }),
      field('mLam', 'Longueur d’onde', 'nm'),
      el('div', { class: 'segrow' }, el('span', { text: 'Unité de la largeur' }), seg('mWu', [['pm', 'pm'], ['MHz', 'MHz']])),
      wRow,
      field('mER', 'Extinction', 'dB', 'profondeur du creux de transmission'),
      field('mNg', 'Indice de groupe ng', '', 'pour convertir en dB/cm (0 = ignorer)')),
    el('p', { class: 'note', text: 'Une mesure en transmission seule ne distingue pas sous- et sur-couplage : les deux solutions sont données. La phase, ou l’évolution avec le gap de couplage, permet de trancher.' })),
  el('div', { class: 'stack' }, measKpi, measOut));
function updateMeas() {
  wRow.unit.textContent = V.mWu;
  if (!(V.mLam > 0 && V.mW > 0 && V.mER >= 0)) { measKpi.replaceChildren(el('p', { class: 'note', text: 'Vérifie les valeurs saisies.' })); measOut.replaceChildren(); return; }
  const lam = V.mLam * 1e-9, FWHMm = V.mWu === 'pm' ? V.mW * 1e-12 : lam * lam * V.mW * 1e6 / P.c;
  const T0 = 10 ** (-V.mER / 10), m = P.fromMeasure({ lam, FWHMm, T0, ng: V.mNg > 0 ? V.mNg : 0 });
  measKpi.replaceChildren(kpi('Q chargé', fmt(m.QL), '', true), kpi(V.mWu === 'pm' ? 'Largeur Δν' : 'Largeur Δλ', V.mWu === 'pm' ? fmt(m.dnu / 1e6) : fmt(FWHMm * 1e12), V.mWu === 'pm' ? 'MHz' : 'pm'),
    kpi('Transmission T₀', fmt(T0 * 100, 3), '%'), kpi('Durée de vie τ', fmt(m.QL / (2 * Math.PI * P.c / lam) * 1e9, 3), 'ns'));
  const sol = (title, s, key) => el('div', { class: 'sol' }, el('h3', { text: title }),
    rows([['Q_i (intrinsèque)', fmt(s.Qi)], ['Q_c (couplage)', fmt(s.Qc)], ['η_esc', fmt(s.etaEsc * 100, 3) + ' %'], s.lossdB != null ? ['Pertes', fmt(s.lossdB, 3) + ' dB/cm'] : null]),
    el('button', { class: 'btn', style: 'margin-top:10px;width:100%', text: 'Utiliser pour le squeezing', onclick: () => { setVal('esc', s.etaEsc * 100); setVal('lw', m.dnu / 1e6); save(); showTab('sq'); update(); toast('η_esc et largeur repris de la mesure (' + key + ')'); } }));
  measOut.replaceChildren(el('div', { class: 'two' }, sol('Sous-couplé', m.under, 'sous-couplé'), sol('Sur-couplé', m.over, 'sur-couplé')));
}

/* =========================================================
   Onglet SQUEEZING
   ========================================================= */
const sqKpi = el('div', { class: 'kpis' }), sqOut = el('div'), sqFig = el('div', { class: 'fig' }), invOut = el('div');
const drawSq = chart(sqFig);
$('#sq').append(
  el('div', { class: 'stack' },
    el('div', { class: 'card' }, el('h2', { text: 'Source' }),
      el('div', { class: 'segrow' }, el('span', { text: 'Non-linéarité' }), seg('nl', [['chi3', 'χ(3) Kerr'], ['chi2', 'χ(2)']])),
      field('ratio', 'Pompe P / P_seuil', '%', 'sous le seuil'),
      field('lw', 'Largeur de la cavité (FWHM)', 'MHz', 'κ/2π, largeur totale chargée'),
      field('f', 'Fréquence d’analyse Ω/2π', 'MHz', 'bande latérale mesurée'),
      el('div', { style: 'padding:10px 0 4px' }, el('button', { class: 'btn', text: '← Reprendre η_esc et largeur de l’anneau', onclick: () => { const r = ringNow(); if (!r) return; setVal('esc', r.etaEsc * 100); setVal('lw', r.dnu / 1e6); save(); update(); toast('Valeurs reprises de l’onglet Anneau'); } }))),
    el('div', { class: 'card' }, el('h2', { text: 'Pertes et bruit' }),
      field('esc', 'Extraction η_esc', '%', 'Q_L / Q_c'),
      field('outdB', 'Pertes de sortie', 'dB', 'puce → détecteur (coupleur, fibre, optiques)'),
      field('qe', 'Efficacité quantique', '%', 'des photodiodes'),
      field('vis', 'Visibilité homodyne', '%', 'entre en V²'),
      field('th', 'Bruit de phase (RMS)', 'mrad', 'gigue de l’angle de quadrature'))),
  el('div', { class: 'stack' },
    sqKpi,
    el('div', { class: 'card' }, el('h2', { text: 'Bruit mesuré selon la pompe' }), sqFig,
      legend([['var(--ok)', 'Squeezing mesuré'], ['var(--or)', 'Anti-squeezing mesuré'], ['var(--mut)', 'Squeezing sans bruit de phase', true]])),
    el('div', { class: 'card' }, el('h2', { text: 'Détails' }), sqOut,
      el('p', { class: 'note', text: 'Modèle linéarisé d’un oscillateur paramétrique dégénéré sous le seuil : S∓ = 1 ∓ η·4x / ((1 ± x)² + (Ω/κ)²), κ = demi-largeur. Bruit de phase gaussien : S_mes = S·⟨cos²θ⟩ + S_autre·⟨sin²θ⟩. Ne tient pas compte de l’épuisement de la pompe, des effets thermiques ni du décalage Kerr de la résonance.' })),
    el('div', { class: 'card' }, el('h2', { text: 'Depuis une mesure : estimer η et la pompe' }),
      field('iSm', 'Squeezing mesuré', 'dB', 'valeur négative'),
      field('iSp', 'Anti-squeezing mesuré', 'dB', 'valeur positive'),
      invOut,
      el('p', { class: 'note', text: 'Suppose Ω ≪ κ et un bruit de phase négligeable. Avec du bruit de phase, η est sous-estimée.' }))));
function updateSq() {
  const chi3 = V.nl === 'chi3';
  const etaOut = 10 ** (-V.outdB / 10), eta = (V.esc / 100) * etaOut * (V.qe / 100) * (V.vis / 100) ** 2;
  const ok = V.ratio > 0 && V.ratio < 100 && V.lw > 0 && V.f >= 0 && eta >= 0 && eta <= 1 && V.th >= 0;
  if (!ok) { lastSq.ok = false; sqKpi.replaceChildren(el('p', { class: 'note', text: 'Vérifie les valeurs : pompe entre 0 et 100 % du seuil, efficacités ≤ 100 %.' })); sqOut.replaceChildren(); drawSq(null); }
  else {
    const w = V.f / (V.lw / 2), theta = V.th / 1000, x = chi3 ? V.ratio / 100 : Math.sqrt(V.ratio / 100);
    const s = P.squeeze({ x, eta, w, theta }), opt = P.optimum({ eta, w, theta }, chi3);
    Object.assign(lastSq, { ok: true, s, opt, eta, w, theta, chi3 });
    sqKpi.replaceChildren(
      kpi('Squeezing mesuré', dBs(P.dB(s.SmM)), 'dB', true),
      kpi('Anti-squeezing', dBs(P.dB(s.SpM)), 'dB'),
      kpi('Efficacité totale η', fmt(eta * 100, 3), '%'),
      kpi('Sans bruit de phase', dBs(P.dB(s.Sm)), 'dB'));
    sqOut.replaceChildren(rows([
      ['Paramètre de pompe x', fmt(x, 4), chi3 ? 'x = P/P_seuil (gain ∝ puissance)' : 'x = √(P/P_seuil) (gain ∝ amplitude)'],
      ['Ω / κ', fmt(w, 3), 'fréquence d’analyse / demi-largeur'],
      ['Pompe optimale', fmt(opt.ratio * 100, 3) + ' %', 'du seuil, avec ce bruit de phase'],
      ['Meilleur squeezing possible', dBs(P.dB(opt.SmM)) + ' dB', `anti-squeezing ${dBs(P.dB(opt.SpM))} dB à ce point`],
      ['Limite imposée par les pertes', dBs(P.dB(1 - eta)) + ' dB', '1 − η, au seuil, à Ω → 0'],
      ['Détail de η', `${fmt(V.esc, 3)} % × ${fmt(etaOut * 100, 3)} % × ${fmt(V.qe, 3)} % × ${fmt((V.vis / 100) ** 2 * 100, 3)} %`, 'extraction × sortie × QE × V²']
    ]));
    const xs = [], ym = [], yp = [], yi = [];
    for (let i = 1; i < 300; i++) { const rr = i / 300, xx = chi3 ? rr : Math.sqrt(rr), q = P.squeeze({ x: xx, eta, w, theta }); xs.push(rr * 100); ym.push(P.dB(q.SmM)); yp.push(P.dB(q.SpM)); yi.push(P.dB(q.Sm)); }
    const lo = Math.max(-25, Math.floor(Math.min(...yi, ...ym) - 1)), hi = Math.min(30, Math.ceil(Math.max(...yp.slice(0, 270)) + 1)); // échelle jusqu'à 90 % du seuil
    drawSq(lastSq.plot = { xr: [0, 100], yr: [lo, Math.max(hi, 1)], xl: 'Pompe P / P_seuil (%)', yl: 'Bruit / grenaille (dB)', hlines: [0],
      series: [{ xs, ys: yi, color: 'var(--mut)', dash: '5 4', w: 1.6 }, { xs, ys: ym, color: 'var(--ok)' }, { xs, ys: yp, color: 'var(--or)' }],
      marks: [{ x: V.ratio, color: 'var(--co2)' }] });
  }
  /* inversion */
  const inv = P.invert(10 ** (V.iSm / 10), 10 ** (V.iSp / 10));
  if (!inv) { invOut.replaceChildren(el('p', { class: 'note', text: 'Entre un squeezing négatif et un anti-squeezing positif, avec |anti-squeezing| > |squeezing|.' })); return; }
  const rest = 10 ** (-V.outdB / 10) * (V.qe / 100) * (V.vis / 100) ** 2;
  invOut.replaceChildren(rows([
    ['Efficacité totale η', fmt(inv.eta * 100, 3) + ' %', 'pertes équivalentes : ' + fmt(-P.dB(inv.eta), 3) + ' dB'],
    ['Paramètre de pompe x', fmt(inv.x, 4)],
    ['Pompe estimée', fmt((chi3 ? inv.x : inv.x * inv.x) * 100, 3) + ' %', 'du seuil (' + (chi3 ? 'χ(3)' : 'χ(2)') + ')'],
    ['η_esc déduite', rest > 0 ? fmt(inv.eta / rest * 100, 3) + ' %' : '—', 'avec les pertes de sortie, QE et visibilité ci-dessus']
  ]));
}


/* =========================================================
   Onglet CURSEURS : curseurs choisis d'un côté, graphique et résultats de l'autre
   ========================================================= */
const SL = [ // id, libellé, unité, min, max, échelle log, groupe
  ['lam', 'Longueur d’onde λ₀', 'nm', 1200, 2000, false, 'Anneau'],
  ['R', 'Rayon R', 'µm', 5, 3000, true, 'Anneau'],
  ['ng', 'Indice de groupe ng', '', 1.3, 4.5, false, 'Anneau'],
  ['loss', 'Pertes de propagation', 'dB/cm', 0.001, 10, true, 'Anneau'],
  ['K1', 'Couplage bus 1 (κ₁²)', '%', 0.001, 60, true, 'Anneau'],
  ['K2', 'Couplage bus 2 (κ₂²)', '%', 0.001, 60, true, 'Anneau'],
  ['Pin', 'Puissance dans le bus', 'mW', 0.1, 1000, true, 'Anneau'],
  ['ratio', 'Pompe P / P_seuil', '%', 1, 99.9, false, 'Squeezing'],
  ['esc', 'Extraction η_esc', '%', 1, 100, false, 'Squeezing'],
  ['outdB', 'Pertes de sortie', 'dB', 0, 20, false, 'Squeezing'],
  ['qe', 'Efficacité quantique', '%', 30, 100, false, 'Squeezing'],
  ['vis', 'Visibilité homodyne', '%', 50, 100, false, 'Squeezing'],
  ['th', 'Bruit de phase (RMS)', 'mrad', 0, 300, false, 'Squeezing'],
  ['f', 'Fréquence d’analyse Ω/2π', 'MHz', 0.1, 10000, true, 'Squeezing'],
  ['lw', 'Largeur de la cavité', 'MHz', 1, 10000, true, 'Squeezing']
];
const N = 1000;
const toPos = (d, v) => { const [, , , lo, hi, lg] = d; v = Math.min(hi, Math.max(lo, v)); return Math.round(N * (lg ? Math.log(v / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo))); };
const fromPos = (d, p) => { const [, , , lo, hi, lg] = d; const v = lg ? lo * (hi / lo) ** (p / N) : lo + (hi - lo) * p / N; return +v.toPrecision(4); };
const slList = el('div'), slChoose = el('div', { class: 'chips', hidden: true }), slKpi = el('div', { class: 'kpis' }), slFig = el('div', { class: 'fig slfig' }), slLeg = el('div'), slNote = el('p', { class: 'note' });
const drawSl = chart(slFig), slRows = {};
function renderChooser() {
  slChoose.replaceChildren(...['Anneau', 'Squeezing'].map(g => el('div', { class: 'grp' }, el('b', { text: g }),
    ...SL.filter(d => d[6] === g).map(d => el('button', { class: 'chip', text: d[1], 'aria-pressed': String(V.sl.includes(d[0])), onclick: () => {
      V.sl = V.sl.includes(d[0]) ? V.sl.filter(x => x !== d[0]) : [...V.sl, d[0]]; save(); renderChooser(); renderSliders(); update();
    } })))));
}
function renderSliders() {
  for (const k in slRows) delete slRows[k];
  const ds = SL.filter(d => V.sl.includes(d[0]));
  slList.replaceChildren(...(ds.length ? ds.map(d => {
    const val = el('b'), rng = el('input', { type: 'range', min: 0, max: N, step: 1, value: toPos(d, V[d[0]]), 'aria-label': d[1] });
    rng.addEventListener('input', () => { setVal(d[0], fromPos(d, +rng.value)); save(); update(); });
    const row = el('div', { class: 'sr' }, el('div', { class: 'srt' }, el('span', { text: d[1] }), val), rng,
      el('div', { class: 'srm' }, el('span', { text: fmt(d[3]) + ' ' + d[2] }), el('span', { text: d[5] ? 'échelle log' : '' }), el('span', { text: fmt(d[4]) + ' ' + d[2] })));
    slRows[d[0]] = { d, val, rng, row };
    return row;
  }) : [el('p', { class: 'note', text: 'Aucun curseur : touche « Choisir les curseurs ».' })]));
}
function updateSl() {
  for (const id in slRows) {
    const { d, val, rng } = slRows[id], locked = V.link === 'on' && (id === 'esc' || id === 'lw');
    val.textContent = fmt(V[id]) + (d[2] ? ' ' + d[2] : '') + (locked ? ' · lié' : '');
    rng.disabled = locked;
    if (document.activeElement !== rng) rng.value = toPos(d, V[id]);
  }
  const r = lastRing.r;
  if (V.slPlot === 'spec') {
    if (!r) { slKpi.replaceChildren(); drawSl(null); slNote.textContent = 'Paramètres de l’anneau invalides.'; return; }
    slNote.textContent = 'Régime : ' + r.regime + (V.cfg === 'ad' ? ' · drop à résonance ' + fmt(r.Tdrop * 100, 3) + ' %' : '');
    slKpi.replaceChildren(kpi('Q chargé', fmt(r.QL), '', true), kpi('Largeur', fmt(r.dnu / 1e6, 3), 'MHz'), kpi('Extinction', fmt(r.ER, 3), 'dB'), kpi('η_esc', fmt(r.etaEsc * 100, 3), '%'));
    drawSl(lastRing.plot);
    slLeg.replaceChildren(legend([['var(--co2)', 'Through']].concat(V.cfg === 'ad' ? [['var(--or)', 'Drop']] : [])));
    return;
  }
  if (!lastSq.ok) { slKpi.replaceChildren(); drawSl(null); slNote.textContent = 'Paramètres de squeezing invalides.'; return; }
  const q = lastSq, s = q.s;
  slKpi.replaceChildren(kpi('Squeezing', dBs(P.dB(s.SmM)), 'dB', true), kpi('Anti-squeezing', dBs(P.dB(s.SpM)), 'dB'), kpi('η totale', fmt(q.eta * 100, 3), '%'), kpi('Meilleur possible', dBs(P.dB(q.opt.SmM)), 'dB'));
  slNote.textContent = `Pompe optimale : ${fmt(q.opt.ratio * 100, 3)} % du seuil` + (V.link === 'on' ? ' · η_esc et largeur suivent l’anneau' : '');
  slLeg.replaceChildren(legend([['var(--ok)', 'Squeezing mesuré'], ['var(--or)', 'Anti-squeezing mesuré'], ['var(--mut)', 'Sans bruit de phase', true]]));
  if (V.slPlot === 'sq') { drawSl(q.plot); return; }
  const xs = [], ym = [], yp = [], yi = [], fmax = 3 * V.lw, x = q.chi3 ? V.ratio / 100 : Math.sqrt(V.ratio / 100);
  for (let i = 0; i <= 300; i++) { const f = fmax * i / 300, w = f / (V.lw / 2), z = P.squeeze({ x, eta: q.eta, w, theta: q.theta }); xs.push(f); ym.push(P.dB(z.SmM)); yp.push(P.dB(z.SpM)); yi.push(P.dB(z.Sm)); }
  const lo = Math.max(-25, Math.floor(Math.min(...yi, ...ym) - 1)), hi = Math.min(30, Math.ceil(Math.max(...yp) + 1));
  drawSl({ xr: [0, fmax], yr: [lo, Math.max(hi, 1)], xl: 'Fréquence d’analyse Ω/2π (MHz)', yl: 'Bruit / grenaille (dB)', hlines: [0],
    series: [{ xs, ys: yi, color: 'var(--mut)', dash: '5 4', w: 1.6 }, { xs, ys: ym, color: 'var(--ok)' }, { xs, ys: yp, color: 'var(--or)' }], marks: [{ x: V.f, color: 'var(--co2)' }] });
}
$('#sl').append(
  el('div', { class: 'slside' },
    el('div', { class: 'card' }, slList),
    el('div', { class: 'card' },
      el('div', { class: 'segrow' }, el('span', { text: 'Graphique' }), seg('slPlot', [['spec', 'Spectre'], ['sq', 'S vs pompe'], ['sqf', 'S vs Ω']])),
      el('div', { class: 'segrow' }, el('span', { text: 'Anneau' }), seg('cfg', [['ap', 'All-pass'], ['ad', 'Add-drop']])),
      el('div', { class: 'segrow' }, el('span', { text: 'Non-linéarité' }), seg('nl', [['chi3', 'χ(3)'], ['chi2', 'χ(2)']])),
      el('div', { class: 'segrow' }, el('span', {}, 'Lier le squeezing à l’anneau', el('small', { class: 'sub2', text: 'η_esc et largeur calculés depuis l’anneau' })), seg('link', [['off', 'Non'], ['on', 'Oui']])),
      el('div', { style: 'padding:10px 0 2px' }, el('button', { class: 'btn', text: 'Choisir les curseurs', onclick: () => { slChoose.hidden = !slChoose.hidden; } })),
      slChoose)),
  el('div', { class: 'slplot' }, slKpi, el('div', { class: 'card' }, slFig, slLeg, slNote)));
renderChooser(); renderSliders();

/* ---------- onglets ---------- */
function showTab(t) {
  V.tab = t; save();
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.t === t)));
  for (const id of ['ring', 'meas', 'sq', 'sl']) $('#' + id).hidden = id !== t;
  scrollTo(0, 0);
}
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => showTab(b.dataset.t));
function update() {
  updateRing();
  if (V.link === 'on' && lastRing.r) { setVal('esc', lastRing.r.etaEsc * 100); setVal('lw', lastRing.r.dnu / 1e6); }
  updateMeas(); updateSq(); updateSl(); segSyncs.forEach(f => f());
}
const setHH = () => document.documentElement.style.setProperty('--hh', document.querySelector('header').offsetHeight + 'px');
addEventListener('resize', setHH); setHH();
showTab(V.tab); update();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
