// brain.js - Motor de simulacion del establo (Skogestad y CIGR 2002)
"use strict";

var PARAMS = {
  V: 3000, Patm: 89.5, rho: 1.08, rhoSkog: 1.2, Cp: 1005, UA: 2000, cout: 420,
  qmin: 0.1, qmax: 15.0, QhmaxKw: 50.0, mNebMax: 0.0612,
  Ncows: 80, mCow: 650, Y1Opt: 25.0, pGest: 100, Gco2Nom: 5e-5,
  THI_umb: 68.0, THI_leche: 72.0, kLeche: 0.5,
  P_ventMaxKw: 3.0, P_nebMaxKw: 1.5, tarifaEurKwh: 0.18,
};
PARAMS.hpuNom = (5.6 * Math.pow(PARAMS.mCow, 0.75) + 22 * PARAMS.Y1Opt + 1.6e-5 * Math.pow(PARAMS.pGest, 3)) / 1000;
var PATM = PARAMS.Patm;

var SKOGESTAD_STEPS = [-2.5, -5, -10, -20, -30, -40, -30, -20, -10, -5, -2.5, 0, 5, 10, 15, 10, 5, 0];

// Invierno real enero 2026 (96 h, Molina de Aragon)
var T_MIN_AZUL_96H = [
  -5.1, -5.2, -5.3, -5.3, -5.2, -5.1, -4.9, -4.3, -3.1, -1.8, -0.6, 0.4,
   1.0,  1.4,  1.5,  1.3,  0.0, -2.0, -4.1, -6.1, -8.0, -9.6, -10.8, -11.6,
  -11.3, -11.0, -11.4, -12.2, -13.0, -13.6, -14.0, -13.9, -12.2, -9.6, -6.6, -3.6,
   -1.0,   1.0,   2.0,   2.2,   0.7,  -1.8,  -4.4,  -6.8,  -8.8, -10.4, -11.5, -12.2,
  -12.5, -12.6, -12.7, -12.7, -12.8, -12.8, -12.7, -12.1, -10.0, -7.1, -4.0, -0.8,
    1.6,   3.0,   3.6,   3.4,   2.4,   1.2,   0.4,   0.0,   0.3,  0.7,  0.6,  0.0,
   -0.7,  -1.4,  -2.1,  -2.7,  -3.1,  -3.3,  -3.2,  -2.6,  -1.4,  0.0,  1.4,  2.7,
    3.8,   4.4,   4.6,   4.3,   3.7,   3.0,   2.4,   2.0,   1.6,  1.4,  1.3,  1.2,
];

// Dia medio julio 2025 (Molina de Aragon): min 11.5 C, max 30.4 C, media 21.0 C
var T_VERANO_24H = [
  19.5, 17.9, 16.3, 14.8, 13.4, 12.2, 11.5, 12.2, 14.1, 16.9, 20.2, 23.4,
  26.2, 28.3, 29.6, 30.3, 30.4, 29.8, 28.7, 27.2, 25.5, 23.7, 22.0, 20.6,
];

// Suaviza el inicio desde 0 C para no activar calefactor en t = 0
function iniciarDesdeCero(serie, horas) {
  var copia = serie.slice();
  if (copia[0] >= 0) { return copia; }
  for (var h = 0; h < horas; h++) {
    copia[h] = Math.round(copia[h] * (h / horas) * 10) / 10;
  }
  return copia;
}

var T_INVIERNO_96H = iniciarDesdeCero(T_MIN_AZUL_96H, 4);
var T_UTOPICO_96H = iniciarDesdeCero(T_MIN_AZUL_96H.map(function (t) { return Math.round((2.5 * t - 9) * 10) / 10; }), 6);
var T_VERANO_96H = [].concat(T_VERANO_24H, T_VERANO_24H, T_VERANO_24H, T_VERANO_24H);

var CLIMA_PRESETS = {
  skogestad:        { hrExt: 83.7 },
  invierno:         { hrExt: 83.7, series: T_INVIERNO_96H },
  invierno_utopico: { hrExt: 83.7, series: T_UTOPICO_96H },
  verano_tipico:    { hrExt: 47.0, series: T_VERANO_96H },
};

// Psicrometria (kPa) y metabolismo CIGR
function limitar(x, min, max) {
  return x < min ? min : (x > max ? max : x);
}

function presionSaturacion(T) {
  return 0.61078 * Math.exp((17.27 * T) / (T + 237.3));
}

function calcularTHI(T, RH) {
  return (1.8 * T + 32) - (0.55 - 0.0055 * RH) * (1.8 * T - 26.8);
}

function psicrometriaDesdeHR(T, HR) {
  var hr = limitar(HR, 0, 100);
  var P_sat = presionSaturacion(T);
  var Pv = (hr / 100) * P_sat;
  var w = (0.622 * Pv) / Math.max(1e-6, PATM - Pv);
  return { HR: hr, P_sat: P_sat, Pv: Pv, w: w, w_gkg: w * 1000 };
}

function psicrometriaDesdeW(T, w) {
  var wLim = Math.max(0, w);
  var P_sat = presionSaturacion(T);
  var PvRaw = (wLim * PATM) / (0.622 + wLim);
  var HR = limitar((PvRaw / P_sat) * 100, 0, 100);
  var Pv = (HR / 100) * P_sat;
  var wInt = (0.622 * Pv) / Math.max(1e-6, PATM - Pv);
  return { HR: HR, P_sat: P_sat, Pv: Pv, w: wInt, w_gkg: wInt * 1000 };
}

function metabolismoCIGR(T, THI, thiUmb) {
  var leche = Math.max(0, PARAMS.Y1Opt - PARAMS.kLeche * Math.max(0, THI - thiUmb));
  var hpu = (5.6 * Math.pow(PARAMS.mCow, 0.75) + 22 * leche + 1.6e-5 * Math.pow(PARAMS.pGest, 3)) / 1000;
  var Phi_tot = hpu * (1000 + 4 * (20 - T));
  var Phi_s = hpu * (0.71 * (1000 + 4 * (20 - T)) - 0.408 * Math.pow(Math.max(0, T), 2));
  return { leche: leche, hpu: hpu, Phi_tot: Phi_tot, Phi_s: Phi_s, Phi_lat: Phi_tot - Phi_s, h_fg: (2501 - 2.361 * T) * 1000 };
}

// Temperatura exterior Tout(t)
function obtenerTout(t, escenario, manualSteps, manualMode) {
  if (escenario === "skogestad") {
    return t < 2000 ? 0 : SKOGESTAD_STEPS[Math.min(17, Math.floor((t - 2000) / 4000))];
  }
  var tH = t / 3600;
  if (escenario === "manual" && manualSteps && manualSteps.length) {
    if (tH <= manualSteps[0].tH) { return manualSteps[0].T; }
    for (var i = 0; i < manualSteps.length - 1; i++) {
      if (tH < manualSteps[i + 1].tH) {
        if (manualMode === "ramp") {
          var f = (tH - manualSteps[i].tH) / Math.max(1e-6, manualSteps[i + 1].tH - manualSteps[i].tH);
          return manualSteps[i].T + f * (manualSteps[i + 1].T - manualSteps[i].T);
        }
        return manualSteps[i].T;
      }
    }
    return manualSteps[manualSteps.length - 1].T;
  }
  var s = (CLIMA_PRESETS[escenario] || CLIMA_PRESETS.invierno).series;
  if (tH <= 0) { return s[0]; }
  if (tH >= s.length - 1) { return s[s.length - 1]; }
  var i0 = Math.floor(tH);
  return s[i0] + (tH - i0) * (s[i0 + 1] - s[i0]);
}

// Controladores ARC y Estandar (sin ARC)
function crearControladores(conLat) {
  var pis = [
    { id: "TC3", act: "u1", pv: "T", sp: 5,    P: -10,   Ti: 350,  xI: 100 },
    { id: "CC2", act: "u1", pv: "c", sp: 1000, P: -0.1,  Ti: 350,  xI: 10  },
    { id: "TC2", act: "u1", pv: "T", sp: 0,    P: -10/3, Ti: 1050, xI: 100 },
    { id: "CC1", act: "u1", pv: "c", sp: 3000, P: -0.02, Ti: 1750, xI: 10  },
    { id: "TC1", act: "u1", pv: "T", sp: 20,   P: -10,   Ti: 350,  xI: 100 },
    { id: "TC",  act: "u2", pv: "T", sp: 4,    P: 22,    Ti: 350,  xI: 10  },
  ];
  if (conLat) {
    pis.push({ id: "TC4", act: "u3", pv: "T",  sp: 22, P: -22, Ti: 350, xI: 0   });
    pis.push({ id: "CC4", act: "u3", pv: "RH", sp: 78, P: 5,   Ti: 350, xI: 100 });
  }
  return pis;
}

function pasoControlARC(pis, cMed, TMed, RHMed, conLat, dt, integrar) {
  var v = {}, err = {}, i, p;
  for (i = 0; i < pis.length; i++) {
    p = pis[i];
    var med = p.pv === "c" ? cMed : (p.pv === "RH" ? RHMed : TMed);
    err[p.id] = p.sp - med;
    v[p.id] = limitar(p.P * err[p.id] + p.xI, -1000, 1000);
  }
  var sel = 50, lazo = "NOMINAL";
  if (v.TC3 < sel) { sel = v.TC3; lazo = "TC3"; }
  if (v.CC2 > sel) { sel = v.CC2; lazo = "CC2"; }
  if (v.TC2 < sel) { sel = v.TC2; lazo = "TC2"; }
  if (v.CC1 > sel) { sel = v.CC1; lazo = "CC1"; }
  if (v.TC1 > sel) { sel = v.TC1; lazo = "TC1"; }

  var u = { u1: limitar(sel, 0, 100), u2: limitar(v.TC, 0, 100) };
  if (conLat) { u.u3 = limitar(Math.min(v.TC4, v.CC4), 0, 100); }
  if (integrar) {
    for (i = 0; i < pis.length; i++) {
      p = pis[i];
      p.xI += dt * ((p.P / p.Ti) * err[p.id] + (u[p.act] - v[p.id]) / p.Ti);
    }
  }
  return { u1: u.u1, u2: u.u2, u3: conLat ? u.u3 : 0, lazo: lazo, v: v };
}

function pasoControlEstandar(st, TMed, conLat, dt, integrar) {
  var u1 = TMed > 20 ? 100 : 50;
  var eCal = 5 - TMed, vCal = limitar(22 * eCal + st.xI_cal, -1000, 1000), u2 = limitar(vCal, 0, 100);
  var eNeb = 22 - TMed, vNeb = conLat ? limitar(-22 * eNeb + st.xI_neb, -1000, 1000) : 0;
  var u3 = conLat ? limitar(vNeb, 0, 100) : 0;
  if (integrar) {
    st.xI_cal += dt * ((22 / 350) * eCal + (u2 - vCal) / 350);
    if (conLat) { st.xI_neb += dt * ((-22 / 350) * eNeb + (u3 - vNeb) / 350); }
  }
  return { u1: u1, u2: u2, u3: u3 };
}

// Estado inicial y avance de Euler del establo
function estadoInicial(conLat, Ncows, UA, Tout0, wExt0) {
  var q0 = PARAMS.qmin + (Tout0 >= 15 ? 1 : 0.5) * (PARAMS.qmax - PARAMS.qmin);
  if (!conLat) {
    return {
      c: PARAMS.cout + (Ncows * PARAMS.Gco2Nom * 1e6) / q0,
      T: Tout0 + (Ncows * 1000) / (PARAMS.rhoSkog * PARAMS.Cp * q0 + UA),
    };
  }
  var T = Tout0 + 6, w = wExt0 + 0.0015, c = 950;
  for (var k = 0; k < 15; k++) {
    var m = metabolismoCIGR(T, calcularTHI(T, psicrometriaDesdeW(T, w).HR), PARAMS.THI_umb);
    c = PARAMS.cout + (Ncows * PARAMS.Gco2Nom * (m.hpu / PARAMS.hpuNom) * 1e6) / q0;
    T = Tout0 + (Ncows * m.Phi_s) / (PARAMS.rho * PARAMS.Cp * q0 + UA);
    w = wExt0 + (Ncows * (m.Phi_lat / m.h_fg)) / (PARAMS.rho * q0);
  }
  return { c: c, T: T, w: w };
}

function pasoFisico(est, u, Tout, wExt, Ncows, UA, QhmaxW, dt, conLat, avanzar) {
  var q = PARAMS.qmin + (u.u1 / 100) * (PARAMS.qmax - PARAMS.qmin);
  var Qh = (u.u2 / 100) * QhmaxW;
  if (!conLat) {
    if (avanzar) {
      var cap = PARAMS.rhoSkog * PARAMS.Cp * PARAMS.V;
      est.c = Math.max(0, est.c + dt * (Ncows * PARAMS.Gco2Nom * 1e6 + q * (PARAMS.cout - est.c)) / PARAMS.V);
      est.T += dt * ((Ncows * 1000 + Qh) / cap - (q / PARAMS.V + UA / cap) * (est.T - Tout));
    }
    return { Phi_tot: 1000, Phi_s: 1000, q: q, Qh: Qh };
  }
  var pInt = psicrometriaDesdeW(est.T, est.w);
  var THI = calcularTHI(est.T, pInt.HR);
  var m = metabolismoCIGR(est.T, THI, PARAMS.THI_leche);
  var m_neb = (u.u3 / 100) * PARAMS.mNebMax;
  if (avanzar) {
    var rho = PARAMS.rho, V = PARAMS.V, Cp = PARAMS.Cp;
    est.c = Math.max(0, est.c + dt * (Ncows * PARAMS.Gco2Nom * (m.hpu / PARAMS.hpuNom) * 1e6 + q * (PARAMS.cout - est.c)) / V);
    est.T += dt * (Ncows * m.Phi_s + Qh - m_neb * m.h_fg - (rho * Cp * q + UA) * (est.T - Tout)) / (rho * Cp * V);
    est.w = Math.max(1e-6, est.w + dt * (Ncows * (m.Phi_lat / m.h_fg) + m_neb + rho * q * (wExt - est.w)) / (rho * V));
  }
  return {
    RH: pInt.HR, THI: THI, leche: m.leche, P_sat_int: pInt.P_sat, Pv_int: pInt.Pv, w_int: pInt.w, w_gkg: pInt.w_gkg,
    hpu: m.hpu, Phi_tot: m.Phi_tot, Phi_s: m.Phi_s, Phi_lat: m.Phi_lat, h_fg_kJkg: m.h_fg / 1000, q: q, Qh: Qh, m_neb: m_neb,
  };
}

// Simulacion completa
function runSimulation(cfg) {
  cfg = cfg || {};
  var modelType = cfg.modelType || "skogestad";
  var scenario = cfg.scenario || "skogestad";
  var conLat = modelType === "latent";
  var Ncows = cfg.Ncows || PARAMS.Ncows;
  var UA = cfg.UA || PARAMS.UA;
  var QhmaxKw = cfg.QhmaxKw || PARAMS.QhmaxKw;
  var QhmaxW = QhmaxKw * 1000;
  var tarifa = cfg.tarifaEurKwh || PARAMS.tarifaEurKwh;
  var durSec = scenario === "skogestad" ? 74000 : (scenario === "manual" ? (cfg.durationHours || 24) * 3600 : 345600);
  var dt = (!conLat && durSec <= 80000) ? 0.5 : 1.0;
  var outDt = durSec <= 90000 ? 20 : 60;
  var dtH = dt / 3600;

  var manualSteps = Array.isArray(cfg.manualSteps) && cfg.manualSteps.length
    ? cfg.manualSteps.map(function (s) { return { tH: Number(s.tH) || 0, T: Number(s.T) || 0 }; }).sort(function (a, b) { return a.tH - b.tH; })
    : null;
  var manualMode = cfg.manualMode || "step";

  var Tout0 = obtenerTout(0, scenario, manualSteps, manualMode);
  var preset = CLIMA_PRESETS[scenario];
  var hrExt = conLat ? (preset ? preset.hrExt : (cfg.hrExt || 83.7)) : 0;

  var est = estadoInicial(conLat, Ncows, UA, Tout0, conLat ? psicrometriaDesdeHR(Tout0, hrExt).w : 0);
  var estStd = conLat ? { c: est.c, T: est.T, w: est.w } : { c: est.c, T: est.T };
  var pis = crearControladores(conLat);
  var stdCtrl = { xI_cal: 10, xI_neb: 0 };

  var nRet = dt === 0.5 ? 2 : 1;
  var colaC = Array(nRet).fill(est.c);
  var colaT = Array(nRet).fill(est.T);
  var colaTStd = Array(nRet).fill(estStd.T);
  var colaRH = conLat ? Array(nRet).fill(psicrometriaDesdeW(est.T, est.w).HR) : null;

  var out = {
    modelType: modelType, scenario: scenario, durationSec: durSec, PATM_kPa: PATM,
    t: [], Tout: [], T: [], CO2: [], Phi_tot: [], Phi_s: [], q: [], Qh: [],
    u1: [], u2: [], activeLoop: [], vPI: [],
    P_arc_kW: [], P_std_kW: [], E_arc_kWh: [], E_std_kWh: [], coste_arc_eur: [], coste_std_eur: [],
  };
  if (conLat) {
    ["RH", "THI", "milk", "w_gkg", "HR_ext", "P_sat_ext", "Pv_ext", "w_ext", "w_ext_gkg",
     "P_sat_int", "Pv_int", "w_int", "hpu", "Phi_lat", "h_fg_kJkg", "m_neb", "u3"].forEach(function (k) { out[k] = []; });
  }

  var eArc = [0, 0, 0], eStd = [0, 0, 0];
  var nSteps = Math.round(durSec / dt), cada = Math.round(outDt / dt);

  for (var step = 0; step <= nSteps; step++) {
    var t = step * dt, fin = step === nSteps;
    var Tout = obtenerTout(t, scenario, manualSteps, manualMode);
    var pExt = conLat ? psicrometriaDesdeHR(Tout, hrExt) : null;
    var ctrl = pasoControlARC(pis, colaC[0], colaT[0], conLat ? colaRH[0] : 0, conLat, dt, !fin);
    var cStd = pasoControlEstandar(stdCtrl, colaTStd[0], conLat, dt, !fin);

    var pA = [PARAMS.P_ventMaxKw * Math.pow(ctrl.u1 / 100, 3), (ctrl.u2 / 100) * QhmaxKw, conLat ? (ctrl.u3 / 100) * PARAMS.P_nebMaxKw : 0];
    var pS = [PARAMS.P_ventMaxKw * (cStd.u1 / 100), (cStd.u2 / 100) * QhmaxKw, conLat ? (cStd.u3 / 100) * PARAMS.P_nebMaxKw : 0];

    if (step % cada === 0) {
      var d = pasoFisico(est, ctrl, Tout, conLat ? pExt.w : 0, Ncows, UA, QhmaxW, dt, conLat, false);
      var ea = eArc[0] + eArc[1] + eArc[2], es = eStd[0] + eStd[1] + eStd[2];
      out.t.push(t); out.Tout.push(Tout); out.T.push(est.T); out.CO2.push(est.c);
      out.Phi_tot.push(d.Phi_tot); out.Phi_s.push(d.Phi_s); out.q.push(d.q); out.Qh.push(d.Qh);
      out.u1.push(ctrl.u1); out.u2.push(ctrl.u2); out.activeLoop.push(ctrl.lazo); out.vPI.push(ctrl.v);
      out.P_arc_kW.push(pA[0] + pA[1] + pA[2]); out.P_std_kW.push(pS[0] + pS[1] + pS[2]);
      out.E_arc_kWh.push(ea); out.E_std_kWh.push(es); out.coste_arc_eur.push(ea * tarifa); out.coste_std_eur.push(es * tarifa);
      if (conLat) {
        out.RH.push(d.RH); out.THI.push(d.THI); out.milk.push(d.leche); out.w_gkg.push(d.w_gkg);
        out.HR_ext.push(pExt.HR); out.P_sat_ext.push(pExt.P_sat); out.Pv_ext.push(pExt.Pv);
        out.w_ext.push(pExt.w); out.w_ext_gkg.push(pExt.w_gkg);
        out.P_sat_int.push(d.P_sat_int); out.Pv_int.push(d.Pv_int); out.w_int.push(d.w_int);
        out.hpu.push(d.hpu); out.Phi_lat.push(d.Phi_lat); out.h_fg_kJkg.push(d.h_fg_kJkg);
        out.m_neb.push(d.m_neb); out.u3.push(ctrl.u3);
      }
    }
    if (fin) { break; }

    for (var j = 0; j < 3; j++) { eArc[j] += pA[j] * dtH; eStd[j] += pS[j] * dtH; }
    pasoFisico(est, ctrl, Tout, conLat ? pExt.w : 0, Ncows, UA, QhmaxW, dt, conLat, true);
    pasoFisico(estStd, cStd, Tout, conLat ? pExt.w : 0, Ncows, UA, QhmaxW, dt, conLat, true);

    colaC.push(est.c); colaC.shift();
    colaT.push(est.T); colaT.shift();
    colaTStd.push(estStd.T); colaTStd.shift();
    if (conLat) { colaRH.push(psicrometriaDesdeW(est.T, est.w).HR); colaRH.shift(); }
  }

  var totArc = eArc[0] + eArc[1] + eArc[2], totStd = eStd[0] + eStd[1] + eStd[2], ah = totStd - totArc;
  out.energia = {
    tarifaEurKwh: tarifa,
    arc_kWh: totArc, arc_eur: totArc * tarifa, arc_vent_kWh: eArc[0], arc_cal_kWh: eArc[1], arc_neb_kWh: eArc[2],
    std_kWh: totStd, std_eur: totStd * tarifa, std_vent_kWh: eStd[0], std_cal_kWh: eStd[1], std_neb_kWh: eStd[2],
    ahorro_kWh: ah, ahorro_eur: ah * tarifa, ahorro_pct: totStd > 1e-6 ? (ah / totStd) * 100 : 0,
  };
  return out;
}

var BarnBrainAPI = {
  PARAMS: PARAMS, PATM: PATM, CLIMA_PRESETS: CLIMA_PRESETS, SKOGESTAD_STEPS: SKOGESTAD_STEPS,
  presionSaturacion: presionSaturacion, calcularTHI: calcularTHI,
  calcularPsicrometriaDesdeHR: psicrometriaDesdeHR, calcularPsicrometriaDesdeW: psicrometriaDesdeW,
  runSimulation: runSimulation,
};
if (typeof window !== "undefined") { window.BarnBrain = BarnBrainAPI; }
if (typeof module !== "undefined" && module.exports) { module.exports = BarnBrainAPI; }
