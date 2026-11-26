/**
 * brain.js — Motor Determinista del Establo (Skogestad Seco vs. CIGR 2002 Acoplado)
 * Sincronizado con init_params.m (Molina de Aragon, PATM = 89.5 kPa en CIGR)
 */
"use strict";

// 1. CONSTANTES FISICAS, BIOCLIMATICAS Y ENERGETICAS (equivalentes a init_params.m)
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

// Perfil horario real de 96 horas — Invierno nominal enero 2026 (05/01 00:00h -> 08/01 23:00h) en °C
// Cada fila corresponde a 24 horas (00h a 23h)
var T_MAX_AMARILLA_96H = [
  // Dia 1 (05/01): caida nocturna desde +2.0 °C hasta -10.9 °C
  -4.8, -4.9, -5.0, -5.0, -4.9, -4.8, -4.5, -3.8, -2.6, -1.3, -0.1,  0.9,
   1.5,  1.9,  2.0,  1.8,  0.6, -1.4, -3.5, -5.5, -7.4, -9.0, -10.2, -10.9,
  // Dia 2 (06/01): minima extrema de -13.6 °C a las 06h y rebote solar a +3.0 °C
  -10.7, -10.4, -10.8, -11.6, -12.4, -13.1, -13.6, -13.4, -11.5, -8.8, -5.8, -2.8,
  -0.2,   1.8,   2.8,   3.0,   1.5,  -1.0,  -3.6,  -6.0,  -8.0,  -9.6, -10.8, -11.5,
  // Dia 3 (07/01): minima de -12.1 °C, subida a +4.7 °C y entrada de masa templada
  -11.8, -11.9, -12.0, -12.0, -12.1, -12.1, -12.0, -11.4, -9.2, -6.2, -3.0,  0.2,
   2.6,   4.1,   4.7,   4.5,   3.4,   2.1,   1.2,   0.8,   1.1,  1.5,  1.4,  0.8,
  // Dia 4 (08/01): helada debil de -2.5 °C y recuperacion hasta +5.7 °C
   0.1, -0.6, -1.3, -1.9, -2.3, -2.5, -2.4, -1.8, -0.6,  0.9,  2.4,  3.8,
   4.9,  5.5,  5.7,  5.4,  4.7,  3.9,  3.2,  2.7,  2.3,  2.0,  1.9,  1.8
];

var T_MIN_AZUL_96H = [
  // Dia 1 (05/01)
  -5.1, -5.2, -5.3, -5.3, -5.2, -5.1, -4.9, -4.3, -3.1, -1.8, -0.6,  0.4,
   1.0,  1.4,  1.5,  1.3,  0.0, -2.0, -4.1, -6.1, -8.0, -9.6, -10.8, -11.6,
  // Dia 2 (06/01): minima extrema de -14.0 °C a las 06h
  -11.3, -11.0, -11.4, -12.2, -13.0, -13.6, -14.0, -13.9, -12.2, -9.6, -6.6, -3.6,
  -1.0,   1.0,   2.0,   2.2,   0.7,  -1.8,  -4.4,  -6.8,  -8.8, -10.4, -11.5, -12.2,
  // Dia 3 (07/01)
  -12.5, -12.6, -12.7, -12.7, -12.8, -12.8, -12.7, -12.1, -10.0, -7.1, -4.0, -0.8,
   1.6,   3.0,   3.6,   3.4,   2.4,   1.2,   0.4,   0.0,   0.3,  0.7,  0.6,  0.0,
  // Dia 4 (08/01)
  -0.7, -1.4, -2.1, -2.7, -3.1, -3.3, -3.2, -2.6, -1.4,  0.0,  1.4,  2.7,
   3.8,  4.4,  4.6,  4.3,  3.7,  3.0,  2.4,  2.0,  1.6,  1.4,  1.3,  1.2
];

// Garantiza que el perfil climatico nunca arranque por debajo de 0 °C (evita activar calefactor u2 en t = 0)
function asegurarInicioDesdeCero(series, horasRampa) {
  var out = series.slice();
  if (out[0] >= 0) { return out; }
  var n = Math.min(horasRampa || 4, out.length - 1);
  for (var h = 0; h < n; h++) {
    out[h] = Math.round((out[h] * (h / n)) * 10) / 10; // Transicion suave desde 0.0 °C hasta la curva real
  }
  return out;
}

// Invierno utopico extremo: misma tendencia horaria exacta (r = 1.0) escalada a T_utop = 2.5*T - 9.0
// Rango: 0.0 °C en t = 0, minima de -44.0 °C (Dia 2, 06h) hasta +2.5 °C (Dia 4, 14h)
var T_INVIERNO_REAL_96H = asegurarInicioDesdeCero(T_MIN_AZUL_96H, 4);
var T_INVIERNO_UTOPICO_96H = asegurarInicioDesdeCero(T_MIN_AZUL_96H.map(function (t) {
  return Math.round((2.5 * t - 9.0) * 10) / 10;
}), 6);

function getWinterOutdoorTemp(tHours, series) {
  var s = series || T_INVIERNO_REAL_96H;
  var n = s.length; // 96
  if (tHours <= 0) { return s[0]; }
  if (tHours >= n - 1) { return s[n - 1]; }
  var i0 = Math.floor(tHours);
  var alpha = tHours - i0;
  return s[i0] * (1 - alpha) + s[i0 + 1] * alpha;
}

// Verano tipico en Aragon — Dia medio mapeado de julio 2025 (AEMET Molina de Aragon)
// Media mensual de minimas = 11.5 °C (06h) | Media de maximas = 30.4 °C (16h) | Media 24h = 21.0 °C
var T_VERANO_DIA_MEDIO_24H = [
  19.5, 17.9, 16.3, 14.8, 13.4, 12.2, 11.5, 12.2, 14.1, 16.9, 20.2, 23.4,
  26.2, 28.3, 29.6, 30.3, 30.4, 29.8, 28.7, 27.2, 25.5, 23.7, 22.0, 20.6,
];
var T_VERANO_TIPICO_96H = [].concat(
  T_VERANO_DIA_MEDIO_24H, T_VERANO_DIA_MEDIO_24H, T_VERANO_DIA_MEDIO_24H, T_VERANO_DIA_MEDIO_24H
);

// Perfiles climaticos (en CIGR: hrExt AEMET Molina de Aragon; en Skogestad no se usa humedad)
var CLIMA_PRESETS = {
  skogestad:        { hrExt: 83.7 },
  invierno:         { hrExt: 83.7, series: T_INVIERNO_REAL_96H },
  invierno_utopico: { hrExt: 83.7, series: T_INVIERNO_UTOPICO_96H },
  verano_tipico:    { hrExt: 47.0, series: T_VERANO_TIPICO_96H },
};

// 2. UTILIDADES, PSICROMETRIA (SOLO CIGR, kPa) Y METABOLISMO CIGR
var limitar  = function (x, mn, mx) { return x < mn ? mn : (x > mx ? mx : x); };
var leerDato = function (v, def) { return (v === undefined || v === null) ? def : v; };
var presionSaturacion = function (T) { return 0.61078 * Math.exp((17.27 * T) / (T + 237.3)); };
var calcularTHI = function (T, RH) { return (1.8 * T + 32) - (0.55 - 0.0055 * RH) * (1.8 * T - 26.8); };
var caudalAire  = function (u1) { return PARAMS.qmin + (u1 / 100) * (PARAMS.qmax - PARAMS.qmin); };

function calcularPsicrometriaDesdeHR(T, HR) {
  var hr = limitar(HR, 0, 100), P_sat = presionSaturacion(T), Pv = (hr / 100) * P_sat;
  var w = (0.622 * Pv) / Math.max(1e-6, PATM - Pv);
  return { T: T, HR: hr, P_sat: P_sat, Pv: Pv, w: w, w_gkg: w * 1000 };
}

function calcularPsicrometriaDesdeW(T, w) {
  var wLim = Math.max(0, w), P_sat = presionSaturacion(T);
  var HR = limitar(((wLim * PATM) / (0.622 + wLim) / P_sat) * 100, 0, 100);
  var Pv = (HR / 100) * P_sat;
  var wInt = (0.622 * Pv) / Math.max(1e-6, PATM - Pv);
  return { T: T, HR: HR, P_sat: P_sat, Pv: Pv, w: wInt, w_estado: wLim, w_gkg: wInt * 1000 };
}

var calcularHR = function (T, w) { return calcularPsicrometriaDesdeW(T, w).HR; };
var calcularWExterior = function (Tout, hrExt) { return calcularPsicrometriaDesdeHR(Tout, hrExt).w; };

function metabolismoCIGR(T, THI, thiUmb) {
  var leche = Math.max(0, PARAMS.Y1Opt - PARAMS.kLeche * Math.max(0, THI - thiUmb));
  var hpu = (5.6 * Math.pow(PARAMS.mCow, 0.75) + 22 * leche + 1.6e-5 * Math.pow(PARAMS.pGest, 3)) / 1000;
  var Phi_tot = hpu * (1000 + 4 * (20 - T));
  var Phi_s = hpu * (0.71 * (1000 + 4 * (20 - T)) - 0.408 * Math.pow(Math.max(0, T), 2));
  var Phi_lat = Phi_tot - Phi_s;
  var h_fg = (2501 - 2.361 * T) * 1000;
  return { leche: leche, hpu: hpu, Phi_tot: Phi_tot, Phi_s: Phi_s, Phi_lat: Phi_lat, h_fg: h_fg };
}

// 3. PERFIL EXTERIOR Tout(t)
function obtenerTout(t, escenario, toutIni, toutFin, tEscalonH, manualSteps, manualMode) {
  if (escenario === "skogestad") {
    return t < 2000 ? 0 : SKOGESTAD_STEPS[Math.min(17, Math.floor((t - 2000) / 4000))];
  }
  if (escenario === "manual") {
    var tH = t / 3600;
    if (manualSteps && manualSteps.length) {
      if (tH <= manualSteps[0].tH) { return manualSteps[0].T; }
      for (var i = 0; i < manualSteps.length - 1; i++) {
        if (tH < manualSteps[i + 1].tH) {
          if (manualMode === "ramp") {
            var frac = (tH - manualSteps[i].tH) / Math.max(1e-6, manualSteps[i + 1].tH - manualSteps[i].tH);
            return manualSteps[i].T + frac * (manualSteps[i + 1].T - manualSteps[i].T);
          }
          return manualSteps[i].T;
        }
      }
      return manualSteps[manualSteps.length - 1].T;
    }
    return tH < tEscalonH ? toutIni : toutFin;
  }
  var p = CLIMA_PRESETS[escenario] || CLIMA_PRESETS.invierno;
  if (p.series) { return getWinterOutdoorTemp(t / 3600, p.series); }
  return p.Tmedia + p.Tamplitud * Math.sin((2 * Math.PI * (t / 3600 - p.faseH)) / p.periodoH);
}

// 4. CONTROLADORES: MODELO ARC (Skogestad) Y CONTROL ESTANDAR (SIN ARC)
function crearControladores(conLat) {
  var pis = [
    { id: "TC3", act: "u1", pv: "T", sp: 5,    P: -10,    Ti: 350,  xI: 100 },
    { id: "CC2", act: "u1", pv: "c", sp: 1000, P: -0.1,   Ti: 350,  xI: 10  },
    { id: "TC2", act: "u1", pv: "T", sp: 0,    P: -10/3,  Ti: 1050, xI: 100 },
    { id: "CC1", act: "u1", pv: "c", sp: 3000, P: -0.02,  Ti: 1750, xI: 10  },
    { id: "TC1", act: "u1", pv: "T", sp: 20,   P: -10,    Ti: 350,  xI: 100 },
    { id: "TC",  act: "u2", pv: "T", sp: 4,    P: 22,     Ti: 350,  xI: 10  },
  ];
  if (conLat) {
    pis.push({ id: "TC4", act: "u3", pv: "T",  sp: 22, P: -22, Ti: 350, xI: 0   });
    pis.push({ id: "CC4", act: "u3", pv: "RH", sp: 78, P: 5,   Ti: 350, xI: 100 });
  }
  return pis;
}

function calcularControlARC(pis, cMed, TMed, RHMed, conLat, dt, integrar) {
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
  return conLat ? { u1: u.u1, u2: u.u2, u3: u.u3, lazo: lazo, v: v } : { u1: u.u1, u2: u.u2, lazo: lazo, v: v };
}

function calcularControlEstandar(st, TMed, conLat, dt, integrar) {
  var u1 = TMed > 20 ? 100 : 50;
  var eCal = 5 - TMed, vCal = limitar(22 * eCal + st.xI_cal, -1000, 1000), u2 = limitar(vCal, 0, 100);
  if (!conLat) {
    if (integrar) { st.xI_cal += dt * ((22 / 350) * eCal + (u2 - vCal) / 350); }
    return { u1: u1, u2: u2 };
  }
  var eNeb = 22 - TMed, vNeb = limitar(-22 * eNeb + st.xI_neb, -1000, 1000), u3 = limitar(vNeb, 0, 100);
  if (integrar) {
    st.xI_cal += dt * ((22 / 350) * eCal + (u2 - vCal) / 350);
    st.xI_neb += dt * ((-22 / 350) * eNeb + (u3 - vNeb) / 350);
  }
  return { u1: u1, u2: u2, u3: u3 };
}

// 5. MODELOS FISICOS DEL ESTABLO (EQUILIBRIO INICIAL + EULER)
function inicializarSkogestad(Ncows, UA, Tout0) {
  var q0 = caudalAire(Tout0 >= 15 ? 100 : 50);
  var T0 = Tout0 + (Ncows * 1000) / (PARAMS.rhoSkog * PARAMS.Cp * q0 + UA);
  var c0 = PARAMS.cout + (Ncows * PARAMS.Gco2Nom * 1e6) / q0;
  return { c: c0, T: T0 };
}

function inicializarCIGR(Ncows, UA, Tout0, wExt0) {
  var q0 = caudalAire(Tout0 >= 15 ? 100 : 50);
  var T = Tout0 + 6, w = wExt0 + 0.0015, c = 950;
  for (var k = 0; k < 15; k++) {
    var m = metabolismoCIGR(T, calcularTHI(T, calcularHR(T, w)), PARAMS.THI_umb);
    c = PARAMS.cout + (Ncows * PARAMS.Gco2Nom * (m.hpu / PARAMS.hpuNom) * 1e6) / q0;
    T = Tout0 + (Ncows * m.Phi_s) / (PARAMS.rho * PARAMS.Cp * q0 + UA);
    w = wExt0 + (Ncows * (m.Phi_lat / m.h_fg)) / (PARAMS.rho * q0);
  }
  return { c: c, T: T, w: w };
}

function pasoFisico(est, ctrl, Tout, wExt, Ncows, UA, QhmaxW, dt, conLat, avanzar) {
  var q = caudalAire(ctrl.u1), Qh = (ctrl.u2 / 100) * QhmaxW;
  if (!conLat) {
    if (avanzar) {
      var cap = PARAMS.rhoSkog * PARAMS.Cp * PARAMS.V;
      est.c = Math.max(0, est.c + dt * (Ncows * PARAMS.Gco2Nom * 1e6 + q * (PARAMS.cout - est.c)) / PARAMS.V);
      est.T += dt * ((Ncows * 1000 + Qh) / cap - (q / PARAMS.V + UA / cap) * (est.T - Tout));
    }
    return { Phi_tot: 1000, Phi_s: 1000, q: q, Qh: Qh };
  }
  var pInt = calcularPsicrometriaDesdeW(est.T, est.w), THI = calcularTHI(est.T, pInt.HR);
  var m = metabolismoCIGR(est.T, THI, PARAMS.THI_leche), m_neb = (ctrl.u3 / 100) * PARAMS.mNebMax;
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

// 6. RESUMEN DE PARAMETROS EN CONSOLA
function formatearResumenParametros(out, meta) {
  var n = out.t.length; if (!n) { return "Sin datos."; }
  var iF = n - 1, en = out.energia, esCigr = out.modelType === "latent";
  var f = function (v, d) { return (typeof v === "number" && isFinite(v)) ? v.toFixed(d) : "N/A"; };
  var par = function (a, d) { return f(a[0], d) + " -> " + f(a[iF], d); };
  var vPI = out.vPI[iF] ? Object.keys(out.vPI[iF]).map(function (k) { return k + "=" + f(out.vPI[iF][k], 1) + "%"; }).join(" | ") : "";

  if (!esCigr) {
    return [
      "============================================================================",
      " RESUMEN SIMULACION (Skogestad Seco | " + out.scenario + " | rho=" + PARAMS.rhoSkog + " kg/m3)",
      "   Duracion: " + f(out.durationSec / 3600, 2) + " h (dt=" + meta.dt + " s) | Vacas=" + meta.Ncows + " | UA=" + meta.UA + " W/K | " + f(out.elapsedMs, 1) + " ms",
      " [EXTERIOR] Tout: " + par(out.Tout, 2) + " °C (modelo seco, sin balance de humedad)",
      " [INTERIOR] T_in: " + par(out.T, 2) + " °C | CO2: " + par(out.CO2, 1) + " ppm | Phi_s=" + f(out.Phi_s[iF], 1) + " W/vaca",
      " [CONTROL]  Lazo=" + out.activeLoop[iF] + " | u1=" + f(out.u1[iF], 1) + "% (" + f(out.q[iF], 2) + " m3/s) | u2=" + f(out.u2[iF], 1) + "% (" + f(out.Qh[iF] / 1000, 1) + " kW)",
      "            PIs: " + vPI,
      " [ENERGIA]  Estandar (sin ARC): " + f(en.std_kWh, 1) + " kWh (" + f(en.std_eur, 2) + " €) | ARC: " + f(en.arc_kWh, 1) + " kWh (" + f(en.arc_eur, 2) + " €) | Ahorro: " + f(en.ahorro_eur, 2) + " € (" + f(en.ahorro_pct, 1) + "%)",
      "============================================================================",
    ].join("\n");
  }

  return [
    "============================================================================",
    " RESUMEN SIMULACION (CIGR Acoplado | " + out.scenario + " | PATM=" + PATM + " kPa)",
    "   Duracion: " + f(out.durationSec / 3600, 2) + " h (dt=" + meta.dt + " s) | Vacas=" + meta.Ncows + " | UA=" + meta.UA + " W/K | " + f(out.elapsedMs, 1) + " ms",
    " [EXTERIOR] Tout: " + par(out.Tout, 2) + " °C | HR: " + par(out.HR_ext, 1) + " % | P_sat: " + par(out.P_sat_ext, 4) + " kPa | Pv: " + par(out.Pv_ext, 4) + " kPa",
    "            w_ext: " + par(out.w_ext, 6) + " kg/kg (" + par(out.w_ext_gkg, 3) + " g/kg)",
    " [INTERIOR] T_in: " + par(out.T, 2) + " °C | HR: " + par(out.RH, 2) + " % | P_sat: " + par(out.P_sat_int, 4) + " kPa | Pv: " + par(out.Pv_int, 4) + " kPa",
    "            w_int: " + par(out.w_int, 6) + " kg/kg (" + par(out.w_gkg, 3) + " g/kg) | THI: " + par(out.THI, 1) + " | Leche: " + par(out.milk, 2) + " kg/d",
    " [BALANCE]  CO2=" + f(out.CO2[iF], 1) + " ppm | Phi_tot=" + f(out.Phi_tot[iF], 1) + " W (S=" + f(out.Phi_s[iF], 1) + ", L=" + f(out.Phi_lat[iF], 1) + ") | h_fg=" + f(out.h_fg_kJkg[iF], 2) + " kJ/kg",
    " [CONTROL]  Lazo=" + out.activeLoop[iF] + " | u1=" + f(out.u1[iF], 1) + "% (" + f(out.q[iF], 2) + " m3/s) | u2=" + f(out.u2[iF], 1) + "% (" + f(out.Qh[iF] / 1000, 1) + " kW) | u3=" + f(out.u3[iF], 1) + "%",
    "            PIs: " + vPI,
    " [ENERGIA]  Estandar (sin ARC): " + f(en.std_kWh, 1) + " kWh (" + f(en.std_eur, 2) + " €) | ARC: " + f(en.arc_kWh, 1) + " kWh (" + f(en.arc_eur, 2) + " €) | Ahorro: " + f(en.ahorro_eur, 2) + " € (" + f(en.ahorro_pct, 1) + "%)",
    "============================================================================",
  ].join("\n");
}

function imprimirResumenParametros(out, meta) {
  var txt = formatearResumenParametros(out, meta);
  if (typeof console !== "undefined" && console.log) { console.log(txt); }
  return txt;
}

// 7. MOTOR DE SIMULACION COMPLETA
function runSimulation(userCfg) {
  var nowFn = (typeof performance !== "undefined" && performance.now) ? function () { return performance.now(); } : Date.now;
  var t0Reloj = nowFn(), cfg = userCfg || {};
  var modelType = leerDato(cfg.modelType, "skogestad"), scenario = leerDato(cfg.scenario, "skogestad");
  var Ncows = leerDato(cfg.Ncows, PARAMS.Ncows), UA = leerDato(cfg.UA, PARAMS.UA);
  var QhmaxKw = leerDato(cfg.QhmaxKw, PARAMS.QhmaxKw), QhmaxW = QhmaxKw * 1000;
  var toutIni = leerDato(cfg.toutInit, 0), toutFin = leerDato(cfg.toutStep, -20), tEscH = leerDato(cfg.tStepHours, 4);
  var manualMode = leerDato(cfg.manualMode, "step");
  var manualSteps = Array.isArray(cfg.manualSteps) && cfg.manualSteps.length
    ? cfg.manualSteps.map(function (s) { return { tH: Number(s.tH) || 0, T: Number(s.T) || 0 }; }).sort(function (a, b) { return a.tH - b.tH; })
    : null;
  var conLat = (modelType === "latent"), tarifa = leerDato(cfg.tarifaEurKwh, PARAMS.tarifaEurKwh);
  var durSec = scenario === "skogestad" ? 74000 : (scenario === "manual" ? leerDato(cfg.durationHours, 24) * 3600 : 345600);
  var dt = (!conLat && durSec <= 80000) ? 0.5 : 1.0, outDt = durSec <= 90000 ? 20 : 60, dtH = dt / 3600;

  var Tout0 = obtenerTout(0, scenario, toutIni, toutFin, tEscH, manualSteps, manualMode);
  var preset = CLIMA_PRESETS[scenario];
  var hrExt = conLat ? (preset ? preset.hrExt : leerDato(cfg.hrExt, 83.7)) : null;

  var est = conLat ? inicializarCIGR(Ncows, UA, Tout0, calcularWExterior(Tout0, hrExt)) : inicializarSkogestad(Ncows, UA, Tout0);
  var estStd = conLat ? { c: est.c, T: est.T, w: est.w } : { c: est.c, T: est.T };
  var pis = crearControladores(conLat), stdCtrl = conLat ? { xI_cal: 10, xI_neb: 0 } : { xI_cal: 10 };

  var nRet = dt === 0.5 ? 2 : 1;
  var cola = { c: Array(nRet).fill(est.c), T: Array(nRet).fill(est.T), TStd: Array(nRet).fill(estStd.T) };
  if (conLat) { cola.RH = Array(nRet).fill(calcularHR(est.T, est.w)); }

  var keys = conLat
    ? ["t", "Tout", "T", "CO2", "RH", "THI", "milk", "w_gkg", "HR_ext", "P_sat_ext", "Pv_ext", "w_ext", "w_ext_gkg",
       "P_sat_int", "Pv_int", "w_int", "hpu", "Phi_tot", "Phi_s", "Phi_lat", "h_fg_kJkg", "q", "Qh", "m_neb",
       "u1", "u2", "u3", "activeLoop", "vPI", "P_arc_kW", "P_std_kW", "E_arc_kWh", "E_std_kWh", "coste_arc_eur", "coste_std_eur"]
    : ["t", "Tout", "T", "CO2", "Phi_tot", "Phi_s", "q", "Qh",
       "u1", "u2", "activeLoop", "vPI", "P_arc_kW", "P_std_kW", "E_arc_kWh", "E_std_kWh", "coste_arc_eur", "coste_std_eur"];
  var out = { modelType: modelType, scenario: scenario, durationSec: durSec };
  if (conLat) { out.PATM_kPa = PATM; }
  for (var k = 0; k < keys.length; k++) { out[keys[k]] = []; }

  var eArc = [0, 0, 0], eStd = [0, 0, 0]; // [vent, cal, neb] en kWh
  var nSteps = Math.round(durSec / dt), cadaPasos = Math.round(outDt / dt);

  for (var step = 0; step <= nSteps; step++) {
    var t = step * dt, ultimo = (step === nSteps);
    var Tout = obtenerTout(t, scenario, toutIni, toutFin, tEscH, manualSteps, manualMode);
    var pExt = conLat ? calcularPsicrometriaDesdeHR(Tout, hrExt) : null;
    var ctrl = calcularControlARC(pis, cola.c[0], cola.T[0], conLat ? cola.RH[0] : 0, conLat, dt, !ultimo);
    var cStd = calcularControlEstandar(stdCtrl, cola.TStd[0], conLat, dt, !ultimo);

    var pA = [PARAMS.P_ventMaxKw * Math.pow(ctrl.u1 / 100, 3), (ctrl.u2 / 100) * QhmaxKw, conLat ? (ctrl.u3 / 100) * PARAMS.P_nebMaxKw : 0];
    var pS = [PARAMS.P_ventMaxKw * (cStd.u1 / 100), (cStd.u2 / 100) * QhmaxKw, conLat ? (cStd.u3 / 100) * PARAMS.P_nebMaxKw : 0];

    if (step % cadaPasos === 0) {
      var d = pasoFisico(est, ctrl, Tout, conLat ? pExt.w : 0, Ncows, UA, QhmaxW, dt, conLat, false);
      var ea = eArc[0] + eArc[1] + eArc[2], es = eStd[0] + eStd[1] + eStd[2];
      out.t.push(t); out.Tout.push(Tout); out.T.push(est.T); out.CO2.push(est.c);
      out.Phi_tot.push(d.Phi_tot); out.Phi_s.push(d.Phi_s); out.q.push(d.q); out.Qh.push(d.Qh);
      out.u1.push(ctrl.u1); out.u2.push(ctrl.u2); out.activeLoop.push(ctrl.lazo); out.vPI.push(ctrl.v);
      out.P_arc_kW.push(pA[0] + pA[1] + pA[2]); out.P_std_kW.push(pS[0] + pS[1] + pS[2]);
      out.E_arc_kWh.push(ea); out.E_std_kWh.push(es); out.coste_arc_eur.push(ea * tarifa); out.coste_std_eur.push(es * tarifa);
      if (conLat) {
        out.RH.push(d.RH); out.THI.push(d.THI); out.milk.push(d.leche); out.w_gkg.push(d.w_gkg);
        out.HR_ext.push(pExt.HR); out.P_sat_ext.push(pExt.P_sat); out.Pv_ext.push(pExt.Pv); out.w_ext.push(pExt.w); out.w_ext_gkg.push(pExt.w_gkg);
        out.P_sat_int.push(d.P_sat_int); out.Pv_int.push(d.Pv_int); out.w_int.push(d.w_int);
        out.hpu.push(d.hpu); out.Phi_lat.push(d.Phi_lat); out.h_fg_kJkg.push(d.h_fg_kJkg);
        out.m_neb.push(d.m_neb); out.u3.push(ctrl.u3);
      }
    }
    if (ultimo) { break; }

    for (k = 0; k < (conLat ? 3 : 2); k++) { eArc[k] += pA[k] * dtH; eStd[k] += pS[k] * dtH; }
    pasoFisico(est, ctrl, Tout, conLat ? pExt.w : 0, Ncows, UA, QhmaxW, dt, conLat, true);
    pasoFisico(estStd, cStd, Tout, conLat ? pExt.w : 0, Ncows, UA, QhmaxW, dt, conLat, true);

    cola.c.push(est.c); cola.c.shift();
    cola.T.push(est.T); cola.T.shift();
    cola.TStd.push(estStd.T); cola.TStd.shift();
    if (conLat) { cola.RH.push(calcularHR(est.T, est.w)); cola.RH.shift(); }
  }

  var totArc = eArc[0] + eArc[1] + eArc[2], totStd = eStd[0] + eStd[1] + eStd[2], ah = totStd - totArc;
  out.energia = {
    tarifaEurKwh: tarifa,
    arc_kWh: totArc, arc_eur: totArc * tarifa, arc_vent_kWh: eArc[0], arc_cal_kWh: eArc[1], arc_neb_kWh: eArc[2],
    std_kWh: totStd, std_eur: totStd * tarifa, std_vent_kWh: eStd[0], std_cal_kWh: eStd[1], std_neb_kWh: eStd[2],
    ahorro_kWh: ah, ahorro_eur: ah * tarifa, ahorro_pct: totStd > 1e-6 ? (ah / totStd) * 100 : 0,
  };
  out.elapsedMs = nowFn() - t0Reloj;

  var meta = { Ncows: Ncows, UA: UA, QhmaxW: QhmaxW, dt: dt };
  out.reporteTexto = formatearResumenParametros(out, meta);
  if (leerDato(cfg.mostrarResumenConsola, true)) { imprimirResumenParametros(out, meta); }
  return out;
}

var BarnBrainAPI = {
  PARAMS: PARAMS, PATM: PATM, CLIMA_PRESETS: CLIMA_PRESETS, SKOGESTAD_STEPS: SKOGESTAD_STEPS,
  T_MAX_AMARILLA_96H: T_MAX_AMARILLA_96H, T_MIN_AZUL_96H: T_MIN_AZUL_96H,
  T_INVIERNO_UTOPICO_96H: T_INVIERNO_UTOPICO_96H, getWinterOutdoorTemp: getWinterOutdoorTemp,
  presionSaturacion: presionSaturacion, calcularPsicrometriaDesdeHR: calcularPsicrometriaDesdeHR,
  calcularPsicrometriaDesdeW: calcularPsicrometriaDesdeW, calcularWExterior: calcularWExterior,
  calcularHR: calcularHR, calcularTHI: calcularTHI,
  formatearResumenParametros: formatearResumenParametros, imprimirResumenParametros: imprimirResumenParametros,
  runSimulation: runSimulation,
};
if (typeof window !== "undefined") { window.BarnBrain = BarnBrainAPI; }
if (typeof module !== "undefined" && module.exports) { module.exports = BarnBrainAPI; }
