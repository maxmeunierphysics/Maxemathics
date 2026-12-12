/* Microanneau — formules physiques (aucune dépendance, aucun accès réseau).
   Conventions : coefficients d'amplitude t et κ par coupleur (t² + κ² = 1, coupleur sans pertes),
   a = transmission en amplitude sur un tour, ng pour le FSR, neff pour l'ordre de résonance. */
'use strict';
const P = (typeof window !== 'undefined' ? window : globalThis).PHY = {};
P.c = 299792458;
P.dBcm2alpha = dB => dB * 100 * Math.log(10) / 10;      // dB/cm -> 1/m (puissance)
P.alpha2dBcm = al => al * 10 / Math.log(10) / 100;

/* Anneau seul (all-pass) ou add-drop. Entrées SI sauf mention.
   p = {lam (m), R (m), ng, neff (0 = non fourni), lossdB (dB/cm), K1, K2 (couplage en puissance κ², 0..1), addDrop, Pin (W)} */
P.ring = p => {
  const L = 2 * Math.PI * p.R, lam = p.lam, nu = P.c / lam;
  const a = Math.exp(-P.dBcm2alpha(p.lossdB) * L / 2);
  const t1 = Math.sqrt(1 - p.K1), t2 = p.addDrop ? Math.sqrt(1 - p.K2) : 1;
  const ra = t1 * t2 * a;
  const FSRm = lam * lam / (p.ng * L), FSRHz = P.c / (p.ng * L);
  const FWHMm = (1 - ra) * lam * lam / (Math.PI * p.ng * L * Math.sqrt(ra));
  const QL = lam / FWHMm, dnu = nu / QL;
  const Qx = r => r >= 1 ? Infinity : Math.PI * p.ng * L * Math.sqrt(r) / (lam * (1 - r));
  const Qi = Qx(a), Qc1 = Qx(t1), Qc2 = p.addDrop ? Qx(t2) : Infinity;
  const den = (1 - ra) ** 2;
  const Tthru = p.addDrop ? (t2 * a - t1) ** 2 / den : (a - t1) ** 2 / den;
  const Tdrop = p.addDrop ? (1 - t1 * t1) * (1 - t2 * t2) * a / den : 0;
  const build = (1 - t1 * t1) / den;                    // |E_anneau / E_entrée|² à résonance
  const g = 1 / Qi + 1 / Qc1 + (p.addDrop ? 1 / Qc2 : 0);
  const etaEsc = (1 / Qc1) / g;                         // efficacité d'extraction vers le bus d'entrée
  const ref = t2 * a, tol = 0.02 * (1 - ref);
  const regime = Math.abs(t1 - ref) <= tol ? 'critique' : t1 > ref ? 'sous-couplé' : 'sur-couplé';
  let m = null, lamRes = null;
  if (p.neff > 0) { m = Math.round(p.neff * L / lam); lamRes = p.neff * L / m; }
  return {
    L, a, t1, t2, k1: Math.sqrt(p.K1), k2: p.addDrop ? Math.sqrt(p.K2) : 0, FSRm, FSRHz, FWHMm, dnu, QL, Qi, Qc1, Qc2,
    F: Math.PI * Math.sqrt(ra) / (1 - ra), Tthru, Tdrop, ER: -10 * Math.log10(Math.max(Tthru, 1e-12)), build,
    Pcirc: build * (p.Pin || 0), tau: QL / (2 * Math.PI * nu), etaEsc, regime, m, lamRes, ra
  };
};

/* Spectre autour d'une résonance : φ = 2π·δ/FSR */
P.spectrum = (r, addDrop, phi) => {
  const c = Math.cos(phi), d = 1 - 2 * r.a * r.t1 * r.t2 * c + (r.t1 * r.t2 * r.a) ** 2;
  if (!addDrop) return { thru: (r.a * r.a - 2 * r.a * r.t1 * c + r.t1 * r.t1) / d, drop: 0 };
  return { thru: (r.t2 * r.t2 * r.a * r.a - 2 * r.a * r.t1 * r.t2 * c + r.t1 * r.t1) / d, drop: (1 - r.t1 * r.t1) * (1 - r.t2 * r.t2) * r.a / d };
};

/* Mesure -> paramètres (all-pass) : largeur à mi-hauteur et transmission minimale T0.
   Deux solutions : sous-couplé (Qc > Qi) et sur-couplé (Qc < Qi). */
P.fromMeasure = ({ lam, FWHMm, T0, ng }) => {
  const QL = lam / FWHMm, s = Math.sqrt(Math.min(Math.max(T0, 0), 0.999999));
  const mk = (Qi, Qc) => ({ Qi, Qc, etaEsc: (1 / Qc) / (1 / Qi + 1 / Qc), lossdB: ng ? P.alpha2dBcm(2 * Math.PI * ng / (Qi * lam)) : null });
  return { QL, dnu: P.c / lam / QL, under: mk(2 * QL / (1 + s), 2 * QL / (1 - s)), over: mk(2 * QL / (1 - s), 2 * QL / (1 + s)) };
};

/* Squeezing d'un oscillateur paramétrique sous le seuil (modèle linéarisé standard).
   x : paramètre de pompe (χ(2) : x = √(P/Pth) ; χ(3) : x = P/Pth), eta : efficacité totale de détection,
   w = Ω/κ (fréquence de bande latérale / demi-largeur à mi-hauteur de la cavité),
   theta : bruit de phase RMS (rad), fluctuations gaussiennes de l'angle de quadrature. */
P.squeeze = ({ x, eta, w = 0, theta = 0 }) => {
  const Sm = 1 - eta * 4 * x / ((1 + x) ** 2 + w * w);
  const Sp = 1 + eta * 4 * x / ((1 - x) ** 2 + w * w);
  const c = (1 + Math.exp(-2 * theta * theta)) / 2, s = 1 - c;
  return { Sm, Sp, SmM: Sm * c + Sp * s, SpM: Sp * c + Sm * s };
};
P.dB = v => 10 * Math.log10(v);

/* Meilleur point de pompe en présence de bruit de phase */
P.optimum = (o, chi3) => {
  let best = { ratio: 0, SmM: 1 };
  for (let i = 1; i < 1000; i++) {
    const ratio = i / 1000, x = chi3 ? ratio : Math.sqrt(ratio);
    const r = P.squeeze({ ...o, x });
    if (r.SmM < best.SmM) best = { ratio, ...r };
  }
  return best;
};

/* Inversion : squeezing et anti-squeezing mesurés (linéaires, Ω ≪ κ, sans bruit de phase) -> x et η */
P.invert = (Sm, Sp) => {
  if (!(Sm < 1 && Sp > 1)) return null;
  const r = (Sp - 1) / (1 - Sm), q = Math.sqrt(r), x = (q - 1) / (q + 1);
  if (!(x > 0 && x < 1)) return null;
  return { x, eta: (1 - Sm) * (1 + x) ** 2 / (4 * x) };
};
