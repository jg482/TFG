// app.js - Interfaz de graficas, exportacion .mat y visor 3D
"use strict";

var CHARTS = [
  {
    id: "temp", canvasId: "chartTemp", legendId: "legendTemp", onlyLatent: false,
    thresholds: [
      { value: 20, label: "TC1 20°C", color: "#dc2626" },
      { value: 4,  label: "TC 4°C",   color: "#ea580c" },
      { value: 0,  label: "TC2 0°C",  color: "#0284c7" },
    ],
    series: [
      { key: "Tout", name: "T", sub: "out", html: "T<sub>out</sub>", unit: "°C", color: "#767167", w: 1.6, dec: 1, ov: false },
      { key: "T",    name: "T", sub: "in",  html: "T<sub>in</sub>",  unit: "°C", color: "#1b4965", skog: "#181715", w: 2.3, dec: 2, ov: true },
    ],
  },
  {
    id: "co2", canvasId: "chartCO2", legendId: "legendCO2", onlyLatent: false,
    thresholds: [
      { value: 1000, label: "CC2 1000 ppm", color: "#16a34a" },
      { value: 3000, label: "CC1 3000 ppm", color: "#dc2626" },
    ],
    series: [{ key: "CO2", name: "CO₂", unit: "ppm", color: "#b87314", skog: "#181715", w: 2.2, dec: 0, ov: true }],
  },
  {
    id: "latent", canvasId: "chartLatent", legendId: "legendLatent", onlyLatent: true,
    thresholds: [
      { value: 78, label: "CC4 HR 78%",    color: "#0284c7" },
      { value: 72, label: "Estrés THI 72", color: "#dc2626" },
    ],
    series: [
      { key: "RH",   name: "RH",    unit: "%",    color: "#1b4965", w: 2.1, dec: 1, ov: false },
      { key: "THI",  name: "THI",   unit: "",     color: "#c83e2b", w: 2.1, dec: 1, ov: false },
      { key: "milk", name: "Leche", unit: "kg/d", color: "#1f6347", w: 2.0, dec: 2, ov: false },
    ],
  },
  {
    id: "control", canvasId: "chartControl", legendId: "legendControl", onlyLatent: false, thresholds: [],
    series: [
      { key: "u1", name: "u₁ Vent",  unit: "%", color: "#1b4965", skog: "#4a4740", w: 2.2, dec: 1, ov: true },
      { key: "u2", name: "u₂ Calef", unit: "%", color: "#c83e2b", skog: "#7a2216", w: 2.2, dec: 1, ov: true },
      { key: "u3", name: "u₃ Nebul", unit: "%", color: "#1f6347", w: 2.2, dec: 1, onlyLatent: true, ov: false },
    ],
  },
];

var MANUAL_PRESETS = {
  frio:  [{ tH: 0, T: 6 }, { tH: 4, T: -10 }, { tH: 10, T: -20 }, { tH: 18, T: 2 }],
  calor: [{ tH: 0, T: 16 }, { tH: 6, T: 26 }, { tH: 12, T: 32 }, { tH: 19, T: 18 }],
  mixto: [{ tH: 0, T: 8 }, { tH: 5, T: -15 }, { tH: 13, T: 28 }, { tH: 20, T: 10 }],
};

window.addEventListener("DOMContentLoaded", function () {
  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (sel) { return document.querySelectorAll(sel); };
  var setTxt = function (id, t) { var n = $(id); if (n) { n.textContent = t; } };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  var radSkog = $("radSkogestad"), radLat = $("radLatent"), chkOv = $("chkOverlay");
  var selScen = $("selScenario"), manualBox = $("manualParams"), helpModal = $("helpModal");
  var inpDurH = $("inpDurH"), inpHRExt = $("inpHRExt"), selMode = $("selManualMode"), inpTarifa = $("inpTarifa");
  var iframe3D = $("iframeBarn3D"), btnPlay = $("btnPlay3D"), slider3D = $("sliderTime3D");

  var manualSteps = MANUAL_PRESETS.mixto.map(function (s) { return { tH: s.tH, T: s.T }; });
  var sim = null, simSkog = null, viewStart = 0, viewEnd = 74000;
  var cursorTime = null, dragStartT = null, dragCurT = null, topZ = 45;
  var playing = false, playProgress = 0, lastTs = 0, rafId = null;
  var diagMode = "skogestad", diagAuto = true, diagSelected = null;

  function hasLatent() { return chkOv.checked || radLat.checked; }
  function fmtTime(s, tot) { return tot <= 90000 ? Math.round(s) + "s" : (s / 3600).toFixed(1) + "h"; }
  function metrics(W, H) {
    var fs = clamp(Math.round(Math.min(W / 55, H / 16)), 11, 18);
    return { fs: fs, subFs: Math.round(fs * 0.74), L: Math.round(fs * 4.5), R: 18, T: Math.round(fs * 1.25), B: Math.round(fs * 2.15) };
  }

  function findIdx(arr, tq) {
    var lo = 0, hi = arr.length - 1;
    while (lo < hi) { var m = (lo + hi) >> 1; if (arr[m] < tq) { lo = m + 1; } else { hi = m; } }
    return (lo > 0 && Math.abs(arr[lo - 1] - tq) < Math.abs(arr[lo] - tq)) ? lo - 1 : lo;
  }

  function boundsY(cfg) {
    var mn = Infinity, mx = -Infinity, sets = simSkog ? [sim, simSkog] : [sim];
    var i0 = Math.max(0, findIdx(sim.t, viewStart)), i1 = Math.min(sim.t.length - 1, findIdx(sim.t, viewEnd));
    sets.forEach(function (ds) {
      cfg.series.forEach(function (s) {
        if (s.onlyLatent && ds.modelType !== "latent") { return; }
        for (var k = i0; k <= i1; k++) { var v = ds[s.key][k]; if (v < mn) { mn = v; } if (v > mx) { mx = v; } }
      });
    });
    var span = Math.max(0.01, mx - mn), raw = (span * 1.12) / 5;
    var p10 = Math.pow(10, Math.floor(Math.log10(raw))), nr = raw / p10;
    var step = (nr <= 1 ? 1 : nr <= 2 ? 2 : nr <= 5 ? 5 : 10) * p10;
    var yMin = Math.floor((mn - span * 0.06) / step) * step;
    var yMax = Math.ceil((mx + span * 0.06) / step) * step;
    return { yMin: yMin, yMax: yMax <= yMin ? yMin + step : yMax, yStep: step };
  }

  // Graficas nitidas (Retina / HiDPI)
  function drawChart(cfg) {
    if (cfg.onlyLatent && !hasLatent()) { return; }
    var canvas = $(cfg.canvasId), wrap = canvas.parentElement;
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    var W = wrap.clientWidth > 50 ? wrap.clientWidth : 900;
    var H = wrap.clientHeight > 50 ? wrap.clientHeight : 220;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineJoin = "round"; ctx.lineCap = "round";

    var m = metrics(W, H), pW = W - m.L - m.R, pH = H - m.T - m.B;
    var b = boundsY(cfg), span = Math.max(1, viewEnd - viewStart);
    var toX = function (t) { return m.L + ((t - viewStart) / span) * pW; };
    var toY = function (v) { return m.T + pH * (1 - (v - b.yMin) / (b.yMax - b.yMin)); };

    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
    var fam = "'Latin Modern Roman','STIX Two Text','Times New Roman',serif";
    var baseFont = m.fs + "px " + fam, subFont = m.subFs + "px " + fam;
    ctx.font = baseFont;

    for (var i = 0; i <= 12; i++) {
      var val = b.yMin + i * b.yStep; if (val > b.yMax + 1e-6) { break; }
      var y = toY(val);
      ctx.strokeStyle = "#e6e6e6"; ctx.beginPath(); ctx.moveTo(m.L, y); ctx.lineTo(m.L + pW, y); ctx.stroke();
      ctx.fillStyle = "#000"; ctx.textAlign = "right";
      ctx.fillText(Math.abs(b.yStep) < 1 ? val.toFixed(1) : val.toFixed(0), m.L - 7, y + Math.round(m.fs * 0.35));
    }
    for (i = 0; i <= 8; i++) {
      var x = m.L + (i / 8) * pW;
      ctx.strokeStyle = "#e6e6e6"; ctx.beginPath(); ctx.moveTo(x, m.T); ctx.lineTo(x, m.T + pH); ctx.stroke();
      ctx.fillStyle = "#000"; ctx.textAlign = "center";
      ctx.fillText(fmtTime(viewStart + (span * i) / 8, sim.durationSec), x, m.T + pH + Math.round(m.fs * 1.45));
    }

    ctx.save(); ctx.beginPath(); ctx.rect(m.L, m.T, pW, pH); ctx.clip();

    cfg.thresholds.forEach(function (th) {
      if (th.value < b.yMin || th.value > b.yMax) { return; }
      ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = th.color; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(m.L, toY(th.value)); ctx.lineTo(m.L + pW, toY(th.value)); ctx.stroke(); ctx.restore();
    });

    var i0 = Math.max(0, findIdx(sim.t, viewStart) - 1), i1 = Math.min(sim.t.length - 1, findIdx(sim.t, viewEnd) + 1);
    var step = Math.max(1, Math.floor((i1 - i0) / 2000));
    cfg.series.forEach(function (s) {
      if (s.onlyLatent && sim.modelType !== "latent") { return; }
      function plot(ds, col, lw, dash) {
        ctx.save(); if (dash) { ctx.setLineDash(dash); }
        ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath();
        for (var k = i0; k <= i1; k += step) {
          var px = toX(ds.t[k]), py = toY(ds[s.key][k]);
          if (k === i0) { ctx.moveTo(px, py); } else { ctx.lineTo(px, py); }
        }
        ctx.lineTo(toX(ds.t[i1]), toY(ds[s.key][i1])); ctx.stroke(); ctx.restore();
      }
      plot(sim, s.color, s.w, null);
      if (simSkog && s.ov) { plot(simSkog, s.skog || "#181715", 1.7, [6, 4]); }
    });

    if (dragStartT !== null && dragCurT !== null) {
      var x1 = toX(Math.min(dragStartT, dragCurT)), x2 = toX(Math.max(dragStartT, dragCurT));
      ctx.fillStyle = "rgba(0,114,189,0.12)"; ctx.fillRect(x1, m.T, x2 - x1, pH);
      ctx.strokeStyle = "#0072bd"; ctx.strokeRect(x1, m.T, x2 - x1, pH);
    }

    if (cursorTime !== null && cursorTime >= viewStart && cursorTime <= viewEnd) {
      var cx = toX(cursorTime), idx = findIdx(sim.t, cursorTime), row = 0;
      ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = "#000";
      ctx.beginPath(); ctx.moveTo(cx, m.T); ctx.lineTo(cx, m.T + pH); ctx.stroke(); ctx.restore();

      cfg.series.forEach(function (s) {
        if (s.onlyLatent && sim.modelType !== "latent") { return; }
        var val = sim[s.key][idx], cy = toY(val);
        ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(cx, cy, 3.8, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.4; ctx.stroke();

        var rest = ": " + val.toFixed(s.dec) + (s.unit ? " " + s.unit : "");
        if (simSkog && s.ov) { rest += " (Skog: " + simSkog[s.key][idx].toFixed(s.dec) + ")"; }
        ctx.font = baseFont;
        var wN = ctx.measureText(s.name).width, wR = ctx.measureText(rest).width, wS = 0;
        if (s.sub) { ctx.font = subFont; wS = ctx.measureText(s.sub).width; ctx.font = baseFont; }
        var tw = wN + wS + wR + 10, right = cx > m.L + pW - 210, tx = right ? cx - 8 : cx + 8;
        var ty = m.T + m.fs + 4 + (row++) * (m.fs + 6), sx = right ? tx - (wN + wS + wR) : tx;

        ctx.fillStyle = "rgba(255,255,255,0.94)"; ctx.fillRect(right ? tx - tw + 5 : tx - 5, ty - m.fs, tw, m.fs + 4);
        ctx.strokeStyle = "#c8c8c8"; ctx.strokeRect(right ? tx - tw + 5 : tx - 5, ty - m.fs, tw, m.fs + 4);
        ctx.textAlign = "left"; ctx.fillStyle = s.color; ctx.fillText(s.name, sx, ty);
        if (s.sub) { ctx.font = subFont; ctx.fillText(s.sub, sx + wN, ty + 2.5); ctx.font = baseFont; }
        ctx.fillText(rest, sx + wN + wS, ty);
      });
    }
    ctx.restore();
  }

  function renderAll() {
    if (!sim) { return; }
    CHARTS.forEach(drawChart);
    if (cursorTime !== null) { updateDiagramLive(findIdx(sim.t, cursorTime)); }
  }

  function renderLegends() {
    var ov = chkOv.checked, showLat = hasLatent();
    setTxt("latentNote", ov ? "(Exclusivo del Modelo CIGR)" : "");
    var btnLat = $("btnToggleLatent"), boxLat = $("boxLatent");
    if (btnLat) {
      btnLat.classList.toggle("hidden", !showLat);
      if (!showLat && boxLat && !boxLat.classList.contains("hidden")) { setBoxOpen("boxLatent", false); }
    }
    CHARTS.forEach(function (cfg) {
      var leg = $(cfg.legendId), html = "", hasOv = false; if (!leg) { return; }
      cfg.series.forEach(function (s) {
        if (s.onlyLatent && sim.modelType !== "latent") { return; }
        var lbl = s.html || s.name;
        if (ov && s.ov) { lbl += " CIGR"; hasOv = true; }
        html += '<span><i style="background:' + s.color + '"></i><span class="leg-txt">' + lbl + (s.unit ? " (" + s.unit + ")" : "") + "</span></span>";
      });
      if (ov && hasOv) { html += '<span><i class="dashed"></i><span class="leg-txt">Skogestad (Seco)</span></span>'; }
      cfg.thresholds.forEach(function (th) {
        html += '<span><i class="dashed" style="border-top-color:' + th.color + '"></i><span class="leg-txt" style="color:' + th.color + '">' + th.label + "</span></span>";
      });
      leg.innerHTML = html;
    });
  }

  // Exportador binario MATLAB Level 5 (.mat)
  function buildMat(vars) {
    var pad8 = function (n) { return (8 - (n % 8)) % 8; };
    var hdr = new Uint8Array(128), desc = "MATLAB 5.0 MAT-file, TFG Simulador Establo";
    for (var h = 0; h < 116; h++) { hdr[h] = h < desc.length ? desc.charCodeAt(h) : 32; }
    hdr[125] = 0x01; hdr[126] = 0x49; hdr[127] = 0x4d;

    var chunks = [hdr], total = 128;
    Object.keys(vars).forEach(function (name) {
      var val = vars[name]; if (val === undefined || val === null) { return; }
      var isStr = typeof val === "string", isArr = Array.isArray(val);
      var rows = isStr ? 1 : (isArr ? val.length : 1), cols = isStr ? val.length : 1;
      var nLen = Math.min(63, name.length), dBytes = isStr ? cols * 2 : rows * cols * 8;
      var body = 48 + nLen + pad8(nLen) + dBytes + pad8(dBytes);
      var buf = new ArrayBuffer(8 + body), dv = new DataView(buf), u8 = new Uint8Array(buf), p = 0;
      var w32 = function (x) { dv.setUint32(p, x, true); p += 4; };

      w32(14); w32(body);
      w32(6); w32(8); w32(isStr ? 4 : 6); w32(0);
      w32(5); w32(8); dv.setInt32(p, rows, true); p += 4; dv.setInt32(p, cols, true); p += 4;
      w32(1); w32(nLen); for (var i = 0; i < nLen; i++) { u8[p++] = name.charCodeAt(i) & 0x7f; } p += pad8(nLen);
      w32(isStr ? 4 : 9); w32(dBytes);
      if (isStr) { for (i = 0; i < cols; i++) { dv.setUint16(p, val.charCodeAt(i), true); p += 2; } }
      else if (isArr) { for (i = 0; i < rows; i++) { dv.setFloat64(p, Number(val[i]) || 0, true); p += 8; } }
      else { dv.setFloat64(p, Number(val) || 0, true); }

      chunks.push(u8); total += u8.byteLength;
    });
    var out = new Uint8Array(total), off = 0;
    chunks.forEach(function (c) { out.set(c, off); off += c.byteLength; });
    return out;
  }

  function downloadMat() {
    if (!sim) { return; }
    var P = window.BarnBrain.PARAMS;
    var vars = { modelType: sim.modelType, scenario: sim.scenario, PATM: P.Patm, durationSec: sim.durationSec, Ncows: P.Ncows, UA: P.UA, QhmaxKw: P.QhmaxKw };
    ["t", "Tout", "T", "CO2", "RH", "THI", "milk", "HR_ext", "P_sat_ext", "Pv_ext", "w_ext", "w_ext_gkg",
     "P_sat_int", "Pv_int", "w_int", "w_gkg", "hpu", "Phi_tot", "Phi_s", "Phi_lat", "h_fg_kJkg",
     "q", "Qh", "m_neb", "u1", "u2", "u3", "P_arc_kW", "P_std_kW", "E_arc_kWh", "E_std_kWh", "coste_arc_eur", "coste_std_eur"
    ].forEach(function (k) { if (sim[k]) { vars[k] = sim[k]; } });
    if (simSkog) { vars.T_skog = simSkog.T; vars.CO2_skog = simSkog.CO2; vars.u1_skog = simSkog.u1; vars.u2_skog = simSkog.u2; }

    var url = URL.createObjectURL(new Blob([buildMat(vars)], { type: "application/octet-stream" }));
    var a = document.createElement("a");
    a.href = url; a.download = "simulacion_" + sim.modelType + "_" + sim.scenario + ".mat";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // Visor 3D y reproductor (1 min)
  function post3D(payload) {
    if (iframe3D && iframe3D.contentWindow) {
      iframe3D.contentWindow.postMessage({ type: "ESTABLO3D_SET_ESTADO", payload: payload }, "*");
    }
  }

  function sync3D(p, moveCursor) {
    if (!sim || !sim.t.length) { return; }
    playProgress = clamp(p, 0, 1);
    var idx = findIdx(sim.t, playProgress * sim.durationSec);
    var esCigr = sim.modelType === "latent";
    var u1 = sim.u1[idx], u2 = sim.u2[idx], u3 = esCigr ? sim.u3[idx] : 0;
    var Tin = sim.T[idx], THI = esCigr ? sim.THI[idx] : 0;

    slider3D.value = Math.round(playProgress * 1000);
    setTxt("lblSimTime", "t = " + fmtTime(sim.t[idx], sim.durationSec) + " / " + fmtTime(sim.durationSec, sim.durationSec));
    var sec = Math.round(playProgress * 60);
    setTxt("lblRealTime", (sec < 600 ? "0" : "") + Math.floor(sec / 60) + ":" + (sec % 60 < 10 ? "0" : "") + (sec % 60) + " / 01:00");
    setTxt("lblLoop3D", "Lazo: " + (sim.activeLoop[idx] || "NOMINAL"));

    setTxt("val3Du1", u1.toFixed(1) + " %"); $("bar3Du1").style.width = u1 + "%"; setTxt("sub3Du1", "q = " + sim.q[idx].toFixed(2) + " m³/s");
    setTxt("val3Du2", u2.toFixed(1) + " %"); $("bar3Du2").style.width = u2 + "%"; $("sub3Du2").innerHTML = "Q<sub>h</sub> = " + (sim.Qh[idx] / 1000).toFixed(1) + " kW";
    if ($("card3Du3")) { $("card3Du3").classList.toggle("hidden", !esCigr); }
    if ($("btnViewMisting")) { $("btnViewMisting").classList.toggle("hidden", !esCigr); }
    setTxt("val3Du3", u3.toFixed(1) + " %"); $("bar3Du3").style.width = u3 + "%"; $("sub3Du3").innerHTML = "m<sub>neb</sub> = " + ((u3 / 100) * 115).toFixed(0) + " L/h";

    setTxt("val3DTout", sim.Tout[idx].toFixed(1) + " °C");
    setTxt("val3DTin", Tin.toFixed(1) + " °C");
    setTxt("val3DCO2", Math.round(sim.CO2[idx]) + " ppm");
    setTxt("val3DRH", esCigr ? sim.RH[idx].toFixed(1) + " %" : "N/A");
    setTxt("val3DTHI", esCigr ? THI.toFixed(1) : "N/A");

    var estado = { txt: "Solo Modelo CIGR", col: "#9ca3af", bg: "#efefef" };
    if (esCigr) {
      if (Tin <= 0) { estado = { txt: "Riesgo congelación", col: "#dc2626", bg: "#fee2e2" }; }
      else if (Tin < 5) { estado = { txt: "Frío (bajo confort)", col: "#0284c7", bg: "#e0f2fe" }; }
      else if (THI < 68) { estado = { txt: "Confort térmico", col: "#1f6347", bg: "#e6f4ed" }; }
      else if (THI < 72) { estado = { txt: "Estrés leve", col: "#b87314", bg: "#fef3c7" }; }
      else if (THI < 79) { estado = { txt: "Estrés moderado", col: "#ea580c", bg: "#ffedd5" }; }
      else { estado = { txt: "Estrés severo", col: "#dc2626", bg: "#fee2e2" }; }
    }
    if ($("dot3DTHI")) { $("dot3DTHI").style.backgroundColor = estado.col; }
    if ($("txt3DTHI")) { $("txt3DTHI").textContent = estado.txt; $("txt3DTHI").style.color = estado.col; $("txt3DTHI").style.backgroundColor = estado.bg; }

    var en = sim.energia, tr = en.tarifaEurKwh;
    setTxt("valCostStdTot", en.std_eur.toFixed(2) + " €"); setTxt("valKwhStdTot", "Total: " + en.std_kWh.toFixed(1) + " kWh");
    setTxt("valCostStdNow", "Acumulado t: " + sim.coste_std_eur[idx].toFixed(2) + " €");
    setTxt("valCostArcTot", en.arc_eur.toFixed(2) + " €"); setTxt("valKwhArcTot", "Total: " + en.arc_kWh.toFixed(1) + " kWh");
    setTxt("valCostArcNow", "Acumulado t: " + sim.coste_arc_eur[idx].toFixed(2) + " €");
    setTxt("valSaveEur", en.ahorro_eur.toFixed(2) + " € (" + en.ahorro_pct.toFixed(1) + " %)");
    setTxt("valSaveKwh", en.ahorro_kWh.toFixed(1) + " kWh ahorrados");

    var fmtRow = function (k) { return k.toFixed(1) + " kWh (" + (k * tr).toFixed(2) + " €)"; };
    var fmtDif = function (s, a) { var d = (s - a) * tr; return (d >= 0 ? "−" : "+") + Math.abs(d).toFixed(2) + " €"; };
    setTxt("tdStdVent", fmtRow(en.std_vent_kWh)); setTxt("tdArcVent", fmtRow(en.arc_vent_kWh)); setTxt("tdDifVent", fmtDif(en.std_vent_kWh, en.arc_vent_kWh));
    setTxt("tdStdCal", fmtRow(en.std_cal_kWh)); setTxt("tdArcCal", fmtRow(en.arc_cal_kWh)); setTxt("tdDifCal", fmtDif(en.std_cal_kWh, en.arc_cal_kWh));
    setTxt("tdStdNeb", fmtRow(en.std_neb_kWh)); setTxt("tdArcNeb", fmtRow(en.arc_neb_kWh)); setTxt("tdDifNeb", fmtDif(en.std_neb_kWh, en.arc_neb_kWh));
    if ($("rowEnergyNeb")) { $("rowEnergyNeb").classList.toggle("hidden", !esCigr); }

    post3D({
      u1: u1, u2: u2, u3: u3, showMisting: esCigr, autoControl: false,
      T_ext: sim.Tout[idx], RH_ext: esCigr ? sim.HR_ext[idx] : 60,
      T_int: Tin, RH_int: esCigr ? sim.RH[idx] : 0, CO2_int: sim.CO2[idx], THI: THI,
    });
    updateDiagramLive(idx);
    if (moveCursor) { cursorTime = sim.t[idx]; renderAll(); }
  }

  // Esquema de Control ARC estilo LaTeX / TikZ interactivo
  var DIAG_INFO = {
    CC2:   { tag: "CC₂ (PI)", desc: "Calidad de aire confort · Consigna c_sp2 = 1000 ppm · Kp = −0.1, τi = 350 s · Sube u₁ si CO₂ supera 1000 ppm." },
    TC3:   { tag: "TC₃ (PI)", desc: "Temperatura mínima de confort · Consigna T_sp3 = 5 °C · Kp = −10, τi = 350 s · Reduce u₁ por debajo del 50% en frío." },
    NOM:   { tag: "u_nom",    desc: "Velocidad nominal de ventilación (50 %) · Referencia de reposo en zona de confort térmico." },
    TC2:   { tag: "TC₂ (PI)", desc: "Protección anti-congelación · Consigna T_sp2 = 0 °C · Kp = −3.33, τi = 1050 s · Recorta u₁ para evitar heladas." },
    TC1:   { tag: "TC₁ (PI)", desc: "Temperatura máxima de confort · Consigna T_sp1 = 20 °C · Kp = −10, τi = 350 s · Eleva u₁ para evacuar calor." },
    CC1:   { tag: "CC₁ (PI)", desc: "Límite de seguridad CO₂ · Consigna c_sp1 = 3000 ppm · Kp = −0.02, τi = 1750 s · Prioridad máxima para renovar aire." },
    TC:    { tag: "TC (PI)",  desc: "Controlador de calefacción · Consigna T_sp = 4 °C · Kp = 22, τi = 350 s · Activa el aerotermo u₂ (hasta 50 kW)." },
    TC4:   { tag: "TC₄ (PI)", desc: "Enfriamiento evaporativo (CIGR) · Consigna T_sp4 = 22 °C · Kp = −22, τi = 350 s · Activa nebulización u₃ en calor." },
    CC4:   { tag: "CC₄ (PI)", desc: "Límite de humedad relativa (CIGR) · Consigna RH_sp4 = 78 % · Kp = 5, τi = 350 s · Recorta u₃ para no saturar el aire." },
    SEL5:  { tag: "SEL₅ (min)", desc: "Selector mínimo entre u_nom = 50 % y TC₃ (5 °C). Permite bajar ventilación cuando hace frío." },
    SEL4:  { tag: "SEL₄ (max)", desc: "Selector máximo entre SEL₅ y CC₂ (1000 ppm). Garantiza calidad de aire sin perder confort." },
    SEL2:  { tag: "SEL₂ (min)", desc: "Selector mínimo entre SEL₄ y TC₂ (0 °C). Evita congelación interior recortando caudal." },
    SEL3:  { tag: "SEL₃ (max)", desc: "Selector máximo final para u₁ entre SEL₂, TC₁ (20 °C) y CC₁ (3000 ppm). Prioridad a seguridad vital y calor." },
    SEL1:  { tag: "SEL₁ (min)", desc: "Selector/saturador de calefacción u₂ ∈ [0, 100 %] gobernado por TC (4 °C)." },
    SEL6:  { tag: "SEL₆ (min)", desc: "Selector mínimo de nebulización u₃ entre TC₄ (22 °C) y CC₄ (HR 78 %). Enfría sin condensación." },
    PLANT: { tag: "Planta",   desc: "Dinámica del establo (N = 80 vacas, integradores ∫ y retardo de medida). Balance de T, CO₂ y (en CIGR) humedad w, RH y THI." },
  };

  function showDiagInfo(id) {
    diagSelected = id;
    var svg = $("arcDiagramSvg");
    if (svg) {
      svg.querySelectorAll(".tk-block").forEach(function (g) { g.classList.toggle("is-selected", g.dataset.node === id); });
    }
    var info = DIAG_INFO[id];
    if (!info) { return; }
    var liveStr = "";
    if (sim && sim.vPI && sim.vPI.length) {
      var idx = findIdx(sim.t, (cursorTime !== null ? cursorTime : playProgress * sim.durationSec));
      var vp = sim.vPI[idx];
      if (vp && vp[id] !== undefined) { liveStr = " · Salida actual: " + vp[id].toFixed(1) + " %"; }
    }
    setTxt("diagInsTag", info.tag);
    setTxt("diagInsText", info.desc + liveStr);
  }

  function renderDiagram(mode) {
    var svg = $("arcDiagramSvg"); if (!svg) { return; }
    diagMode = mode;
    var cigr = mode === "latent";
    setTxt("titleDiagram", "Esquema de Control ARC — " + (cigr ? "Modelo CIGR Acoplado" : "Modelo Skogestad (Seco)"));
    $$(".btn-diag-tab").forEach(function (b) { b.classList.toggle("active", b.dataset.diag === mode); });
    svg.setAttribute("viewBox", cigr ? "0 0 920 465" : "0 0 920 358");

    var wire = function (id, d, arrow) {
      return '<path class="tk-wire" data-wire="' + id + '" d="' + d + '"' + (arrow ? ' marker-end="url(#arrB)"' : "") + "/>";
    };
    var sumJ = function (cx, cy, spTxt, fbTxt) {
      return '<text x="' + (cx - 16) + '" y="' + (cy - 4) + '" text-anchor="end" class="tk-sp">' + spTxt + "</text>" +
        '<path class="tk-wire" d="M' + (cx - 46) + "," + cy + " L" + (cx - 10) + "," + cy + '" marker-end="url(#arrB)"/>' +
        '<circle class="tk-sum" cx="' + cx + '" cy="' + cy + '" r="8"/>' +
        '<text x="' + cx + '" y="' + (cy + 3.5) + '" text-anchor="middle" font-size="11" fill="#111">+</text>' +
        '<text x="' + (cx - 4) + '" y="' + (cy + 18) + '" text-anchor="end" font-size="10" fill="#111">−</text>' +
        '<path class="tk-wire" d="M' + cx + "," + (cy + 20) + " L" + cx + "," + (cy + 10) + '" marker-end="url(#arrB)"/>' +
        '<text x="' + (cx + 4) + '" y="' + (cy + 21) + '" class="tk-math" font-size="11">' + fbTxt + "</text>";
    };
    var piBox = function (id, x, y, lbl, sub) {
      return '<g class="tk-block" data-node="' + id + '">' +
        '<rect class="tk-box" x="' + x + '" y="' + y + '" width="58" height="30" rx="1"/>' +
        '<text x="' + (x + 29) + '" y="' + (y + 19) + '" text-anchor="middle" class="tk-math" font-size="13">' + lbl + '<tspan dy="3" font-size="9.5" font-style="normal">' + sub + "</tspan></text></g>";
    };
    var selBox = function (id, x, y, w, h, op, num) {
      return '<g class="tk-block" data-node="' + id + '">' +
        '<rect class="tk-box" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="1"/>' +
        '<text x="' + (x + w / 2) + '" y="' + (y + h / 2 + 1) + '" text-anchor="middle" class="tk-lbl" font-size="11.5">' + op + "</text>" +
        '<text x="' + (x + w / 2) + '" y="' + (y + h + 12) + '" text-anchor="middle" class="tk-math" font-size="10">SEL<tspan dy="2" font-size="8" font-style="normal">' + num + "</tspan></text></g>";
    };

    var out = [
      '<defs>',
      '<marker id="arrB" viewBox="0 0 8 6" refX="7" refY="3" markerWidth="6.5" markerHeight="6.5" orient="auto"><path d="M0,0 L8,3 L0,6 z" fill="#111"/></marker>',
      '<marker id="arrC" viewBox="0 0 8 6" refX="7" refY="3" markerWidth="6.5" markerHeight="6.5" orient="auto"><path d="M0,0 L8,3 L0,6 z" fill="#0095e8"/></marker>',
      "</defs>",
      // Sumadores + PI de ventilacion (u1)
      sumJ(104, 42, "1000 ppm", "c"), wire("e-cc2", "M112,42 L134,42", true), piBox("CC2", 136, 27, "CC", "2"),
      sumJ(104, 92, "5 °C", "T"),     wire("e-tc3", "M112,92 L134,92", true), piBox("TC3", 136, 77, "TC", "3"),
      sumJ(104, 148, "0 °C", "T"),    wire("e-tc2", "M112,148 L134,148", true), piBox("TC2", 136, 133, "TC", "2"),
      sumJ(104, 198, "20 °C", "T"),   wire("e-tc1", "M112,198 L134,198", true), piBox("TC1", 136, 183, "TC", "1"),
      sumJ(104, 248, "3000 ppm", "c"),wire("e-cc1", "M112,248 L134,248", true), piBox("CC1", 136, 233, "CC", "1"),
      // Nominal 50%
      '<g class="tk-block" data-node="NOM"><rect class="tk-box" x="196" y="104" width="44" height="22" rx="1"/><text x="218" y="119" text-anchor="middle" class="tk-sp">50 %</text></g>',
      // Selectores de ventilacion
      wire("w-tc3", "M194,92 L262,92", true),
      wire("w-nom", "M240,115 L262,115", true),
      selBox("SEL5", 264, 82, 44, 42, "min", "5"),
      wire("w-cc2", "M194,42 L318,42 L318,64 L334,64", true),
      wire("w-sel5", "M308,103 L320,103 L320,92 L334,92", true),
      selBox("SEL4", 336, 52, 44, 52, "max", "4"),
      wire("w-sel4", "M380,78 L394,78 L394,108 L408,108", true),
      wire("w-tc2", "M194,148 L394,148 L394,134 L408,134", true),
      selBox("SEL2", 410, 94, 44, 54, "min", "2"),
      wire("w-sel2", "M454,121 L470,121 L470,164 L484,164", true),
      wire("w-tc1", "M194,198 L484,198", true),
      wire("w-cc1", "M194,248 L470,248 L470,232 L484,232", true),
      selBox("SEL3", 486, 150, 48, 96, "max", "3"),
      wire("w-u1", "M534,198 L616,198", true),
      '<text x="574" y="191" text-anchor="middle" class="tk-math" font-size="13" data-lbl="u1">u<tspan dy="3" font-size="9" font-style="normal">1</tspan></text>',
      '<text id="diagU1" x="574" y="213" text-anchor="middle" class="tk-live">50.0 %</text>',
      // Lazo de calefaccion (u2)
      sumJ(104, 312, "4 °C", "T"), wire("e-tc", "M112,312 L134,312", true), piBox("TC", 136, 297, "TC", ""),
      wire("w-tc", "M194,312 L334,312", true),
      selBox("SEL1", 336, 294, 44, 36, "min", "1"),
      wire("w-u2", "M380,312 L566,312 L566,256 L616,256", true),
      '<text x="475" y="305" text-anchor="middle" class="tk-math" font-size="13" data-lbl="u2">u<tspan dy="3" font-size="9" font-style="normal">2</tspan></text>',
      '<text id="diagU2" x="475" y="326" text-anchor="middle" class="tk-live">0.0 %</text>',
    ];

    if (cigr) {
      out.push(
        sumJ(104, 380, "22 °C", "T"),  wire("e-tc4", "M112,380 L134,380", true), piBox("TC4", 136, 365, "TC", "4"),
        sumJ(104, 430, "78 %", "RH"),  wire("e-cc4", "M112,430 L134,430", true), piBox("CC4", 136, 415, "CC", "4"),
        wire("w-tc4", "M194,380 L318,380 L318,392 L334,392", true),
        wire("w-cc4", "M194,430 L318,430 L318,418 L334,418", true),
        selBox("SEL6", 336, 380, 44, 48, "min", "6"),
        wire("w-u3", "M380,404 L584,404 L584,312 L616,312", true),
        '<text x="475" y="397" text-anchor="middle" class="tk-math" font-size="13" data-lbl="u3">u<tspan dy="3" font-size="9" font-style="normal">3</tspan></text>',
        '<text id="diagU3" x="475" y="418" text-anchor="middle" class="tk-live">0.0 %</text>'
      );
    }

    // Bloque de planta + perturbaciones + salidas
    var pH = cigr ? 202 : 148;
    out.push(
      wire("d-tout", "M658,108 L658,148", true),
      '<text x="658" y="90" text-anchor="middle" class="tk-math" font-size="12.5">T<tspan dy="3" font-size="9" font-style="normal">out</tspan></text>',
      '<text id="diagTout" x="658" y="103" text-anchor="middle" class="tk-live">0.0 °C</text>',
      cigr ? (
        wire("d-wext", "M724,108 L724,148", true) +
        '<text x="724" y="90" text-anchor="middle" class="tk-math" font-size="12">w<tspan dy="3" font-size="8.5" font-style="normal">ext</tspan></text>' +
        '<text id="diagWext" x="724" y="103" text-anchor="middle" class="tk-live">g/kg</text>'
      ) : "",
      '<g class="tk-block" data-node="PLANT">',
      '<rect class="tk-box" x="618" y="150" width="144" height="' + pH + '" rx="1.5"/>',
      '<text x="690" y="' + (150 + pH * 0.38) + '" text-anchor="middle" class="tk-math" font-size="15">P<tspan dy="3" font-size="10" font-style="normal">establo</tspan></text>',
      '<text x="690" y="' + (150 + pH * 0.56) + '" text-anchor="middle" class="tk-sp">' + (cigr ? "cowBarnModel_CIGR" : "cowBarnModel (Seco)") + "</text>",
      '<text x="690" y="' + (150 + pH * 0.72) + '" text-anchor="middle" class="tk-sp">∫ · Delay · N = 80</text>',
      "</g>",
      // Salidas
      wire("y-c", "M762,188 L882,188", true),
      '<text x="822" y="181" text-anchor="middle" class="tk-math" font-size="12.5">c <tspan font-style="normal" font-size="10">(CO₂)</tspan></text>',
      '<text id="diagCO2" x="822" y="203" text-anchor="middle" class="tk-live">950 ppm</text>',
      wire("y-T", "M762,248 L882,248", true),
      '<text x="822" y="241" text-anchor="middle" class="tk-math" font-size="12.5">T <tspan font-style="normal" font-size="10">(°C)</tspan></text>',
      '<text id="diagT" x="822" y="263" text-anchor="middle" class="tk-live">7.2 °C</text>',
      cigr ? (
        wire("y-RH", "M762,296 L882,296", true) +
        '<text x="822" y="289" text-anchor="middle" class="tk-math" font-size="12">RH <tspan font-style="normal" font-size="10">(%)</tspan></text>' +
        '<text id="diagRH" x="822" y="310" text-anchor="middle" class="tk-live">73.0 %</text>' +
        wire("y-THI", "M762,336 L882,336", true) +
        '<text x="822" y="329" text-anchor="middle" class="tk-math" font-size="12">THI</text>' +
        '<text id="diagTHI" x="822" y="349" text-anchor="middle" class="tk-live">47.2</text>'
      ) : ""
    );

    svg.innerHTML = out.join("");
    svg.querySelectorAll(".tk-block").forEach(function (g) {
      g.addEventListener("mouseenter", function () { showDiagInfo(g.dataset.node); });
      g.addEventListener("click", function () { showDiagInfo(g.dataset.node); });
    });
    if (sim && sim.t.length) {
      updateDiagramLive(findIdx(sim.t, cursorTime !== null ? cursorTime : playProgress * sim.durationSec));
    }
  }

  function updateDiagramLive(idx) {
    var box = $("boxDiagram"), svg = $("arcDiagramSvg");
    if (!box || !svg || !sim || !sim.t.length) { return; }
    var ds = (diagMode === "skogestad" && simSkog) ? simSkog : sim;
    var match = (ds.modelType === diagMode);
    var cigr = diagMode === "latent";

    setTxt("diagU1", match ? ds.u1[idx].toFixed(1) + " %" : "—");
    setTxt("diagU2", match ? ds.u2[idx].toFixed(1) + " %" : "—");
    setTxt("diagTout", match ? ds.Tout[idx].toFixed(1) + " °C" : "—");
    setTxt("diagCO2", match ? Math.round(ds.CO2[idx]) + " ppm" : "—");
    setTxt("diagT", match ? ds.T[idx].toFixed(1) + " °C" : "—");
    if (cigr) {
      setTxt("diagU3", match ? ds.u3[idx].toFixed(1) + " %" : "—");
      setTxt("diagRH", match ? ds.RH[idx].toFixed(1) + " %" : "—");
      setTxt("diagTHI", match ? ds.THI[idx].toFixed(1) : "—");
      setTxt("diagWext", match ? ds.w_ext_gkg[idx].toFixed(1) + " g/kg" : "—");
    }

    var activeNodes = {}, activeWires = {};
    if (match) {
      var loop = ds.activeLoop[idx] || "NOMINAL";
      var chains = {
        NOMINAL: [["NOM", "SEL5", "SEL4", "SEL2", "SEL3"], ["w-nom", "w-sel5", "w-sel4", "w-sel2", "w-u1"]],
        TC3:     [["TC3", "SEL5", "SEL4", "SEL2", "SEL3"], ["w-tc3", "w-sel5", "w-sel4", "w-sel2", "w-u1"]],
        CC2:     [["CC2", "SEL4", "SEL2", "SEL3"],         ["w-cc2", "w-sel4", "w-sel2", "w-u1"]],
        TC2:     [["TC2", "SEL2", "SEL3"],                 ["w-tc2", "w-sel2", "w-u1"]],
        TC1:     [["TC1", "SEL3"],                         ["w-tc1", "w-u1"]],
        CC1:     [["CC1", "SEL3"],                         ["w-cc1", "w-u1"]],
      };
      var ch = chains[loop] || chains.NOMINAL;
      ch[0].forEach(function (k) { activeNodes[k] = true; });
      ch[1].forEach(function (k) { activeWires[k] = true; });
      if (ds.u2[idx] > 0.1) {
        activeNodes.TC = activeNodes.SEL1 = true;
        activeWires["w-tc"] = activeWires["w-u2"] = true;
      }
      if (cigr && ds.u3[idx] > 0.1) {
        var vp = ds.vPI[idx] || {};
        var win3 = (vp.CC4 !== undefined && vp.CC4 < vp.TC4) ? "CC4" : "TC4";
        activeNodes[win3] = activeNodes.SEL6 = true;
        activeWires[win3 === "CC4" ? "w-cc4" : "w-tc4"] = activeWires["w-u3"] = true;
      }
    }

    svg.querySelectorAll(".tk-block").forEach(function (g) { g.classList.toggle("is-active", !!activeNodes[g.dataset.node]); });
    svg.querySelectorAll(".tk-wire").forEach(function (p) {
      var on = !!activeWires[p.dataset.wire];
      p.classList.toggle("is-active", on);
      if (p.hasAttribute("marker-end")) { p.setAttribute("marker-end", on ? "url(#arrC)" : "url(#arrB)"); }
    });
    if (diagSelected) { showDiagInfo(diagSelected); }
  }

  function setPlaying(on) {
    playing = on;
    btnPlay.classList.toggle("is-playing", on);
    btnPlay.textContent = on ? "⏸ Pausar" : "▶ Play (1 min)";
    if (!on) { if (rafId) { cancelAnimationFrame(rafId); rafId = null; } return; }
    if (playProgress >= 0.999) { playProgress = 0; }
    lastTs = performance.now();
    rafId = requestAnimationFrame(function loop(now) {
      if (!playing) { return; }
      playProgress += Math.min(100, now - lastTs) / 60000; lastTs = now;
      if (playProgress >= 1) { sync3D(1, true); setPlaying(false); return; }
      sync3D(playProgress, true);
      rafId = requestAnimationFrame(loop);
    });
  }

  // Editor de escalones manuales
  function drawManualPreview() {
    var svg = $("manualPreviewSvg"); if (!svg) { return; }
    var dur = Math.max(2, parseFloat(inpDurH.value) || 24), mode = selMode.value;
    var list = manualSteps.slice().sort(function (a, b) { return a.tH - b.tH; });
    var mn = -5, mx = 25;
    list.forEach(function (s) { if (s.T < mn) { mn = s.T; } if (s.T > mx) { mx = s.T; } });
    var pad = Math.max(4, (mx - mn) * 0.15); mn -= pad; mx += pad;
    var sx = function (h) { return 4 + clamp(h / dur, 0, 1) * 172; };
    var sy = function (T) { return 42 - ((T - mn) / Math.max(1, mx - mn)) * 38; };

    var pts = [[sx(0), sy(list[0].T)]];
    list.forEach(function (s, i) {
      if (i > 0 && mode === "step") { pts.push([sx(s.tH), sy(list[i - 1].T)]); }
      pts.push([sx(s.tH), sy(s.T)]);
    });
    pts.push([sx(dur), sy(list[list.length - 1].T)]);
    var y0 = sy(0);
    svg.innerHTML =
      (y0 > 3 && y0 < 43 ? '<line x1="4" y1="' + y0.toFixed(1) + '" x2="176" y2="' + y0.toFixed(1) + '" stroke="#d4d4d4" stroke-dasharray="3,2"/>' : "") +
      '<polyline fill="none" stroke="#1b4965" stroke-width="2" points="' + pts.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ") + '"/>';
  }

  function renderManualSteps() {
    var box = $("manualStepsList"); if (!box) { return; }
    box.innerHTML = "";
    manualSteps.forEach(function (st, idx) {
      var div = document.createElement("div"); div.className = "step-chip";
      div.innerHTML = "<strong>#" + (idx + 1) + "</strong> Desde " +
        '<input type="number" class="st-h" min="0" max="240" value="' + st.tH + '"/> h → ' +
        '<input type="number" class="st-t" min="-40" max="45" value="' + st.T + '"/> °C' +
        (manualSteps.length > 1 ? '<button type="button" class="btn-del-step">×</button>' : "");
      div.querySelector(".st-h").addEventListener("change", function () { st.tH = clamp(parseFloat(this.value) || 0, 0, 240); drawManualPreview(); runAndDraw(false); });
      div.querySelector(".st-t").addEventListener("change", function () { st.T = clamp(parseFloat(this.value) || 0, -40, 45); drawManualPreview(); runAndDraw(false); });
      var del = div.querySelector(".btn-del-step");
      if (del) { del.addEventListener("click", function () { manualSteps.splice(idx, 1); renderManualSteps(); runAndDraw(false); }); }
      box.appendChild(div);
    });
    drawManualPreview();
  }

  // Simulacion principal y ventanas flotantes
  function runAndDraw(resetZoom) {
    manualBox.classList.toggle("hidden", selScen.value !== "manual");
    if ($("wrapHRExt")) { $("wrapHRExt").classList.toggle("hidden", !hasLatent()); }
    var cfg = {
      scenario: selScen.value, durationHours: clamp(parseFloat(inpDurH.value) || 24, 2, 240),
      manualMode: selMode.value, manualSteps: manualSteps,
      tarifaEurKwh: Math.max(0.01, parseFloat(inpTarifa.value) || 0.18),
      hrExt: clamp(parseFloat(inpHRExt.value) || 83.7, 10, 100),
    };
    if (chkOv.checked) {
      cfg.modelType = "latent"; sim = window.BarnBrain.runSimulation(cfg);
      cfg.modelType = "skogestad"; simSkog = window.BarnBrain.runSimulation(cfg);
    } else {
      cfg.modelType = radLat.checked ? "latent" : "skogestad";
      sim = window.BarnBrain.runSimulation(cfg); simSkog = null;
    }
    radSkog.disabled = radLat.disabled = chkOv.checked;
    if (resetZoom) { viewStart = 0; viewEnd = sim.durationSec; setPlaying(false); playProgress = 0; }
    if (diagAuto) { renderDiagram(sim.modelType); } else { renderDiagram(diagMode); }
    renderLegends(); renderAll(); sync3D(playProgress, false);
  }

  function mouseToT(c, clientX) {
    var r = c.getBoundingClientRect(), m = metrics(r.width, r.height);
    return Math.round(viewStart + clamp((clientX - r.left - m.L) / (r.width - m.L - m.R), 0, 1) * (viewEnd - viewStart));
  }

  function zoom(factor, center) {
    if (center === undefined) { center = Math.round((viewStart + viewEnd) / 2); }
    var cur = viewEnd - viewStart, next = clamp(Math.round(cur * factor), 120, sim.durationSec);
    var s = clamp(Math.round(center - ((center - viewStart) / Math.max(1, cur)) * next), 0, Math.max(0, sim.durationSec - next));
    viewStart = s; viewEnd = s + next; renderAll();
  }

  function setBoxOpen(boxId, open) {
    var box = $(boxId), btn = document.querySelector('.btn-chart-toggle[data-box="' + boxId + '"]');
    if (!box) { return; }
    if (open) {
      if (window.innerWidth <= 768) {
        box.style.top = "64px"; box.style.left = "8px";
      } else if (!box.dataset.moved) {
        var idx = Math.max(0, ["boxTemp", "boxCO2", "boxLatent", "boxControl", "boxEnergy", "boxDiagram"].indexOf(boxId));
        var bar = document.querySelector(".chart-launcher"), bR = bar ? bar.getBoundingClientRect() : { bottom: 220, left: 20 };
        box.style.top = Math.max(16, Math.round(bR.bottom + 14 + idx * 24)) + "px";
        box.style.left = Math.round(bR.left + 20 + idx * 32) + "px";
      }
      box.classList.remove("hidden"); box.classList.add("is-open");
      box.style.opacity = "1"; box.style.transform = "none"; box.style.zIndex = ++topZ;
      if (btn) { btn.classList.add("active"); }
      renderAll();
    } else {
      box.classList.remove("is-open"); box.classList.add("hidden");
      if (btn) { btn.classList.remove("active"); }
    }
  }

  // Eventos de graficas, arrastre (raton y tactil) y controles
  var ro = window.ResizeObserver ? new ResizeObserver(renderAll) : null;
  CHARTS.forEach(function (cfg) {
    var c = $(cfg.canvasId); if (ro) { ro.observe(c.parentElement); }
    c.addEventListener("mousemove", function (e) { cursorTime = mouseToT(c, e.clientX); if (dragStartT !== null) { dragCurT = cursorTime; } renderAll(); });
    c.addEventListener("mouseleave", function () { cursorTime = dragStartT = dragCurT = null; renderAll(); });
    c.addEventListener("mousedown", function (e) { if (e.button === 0) { dragStartT = dragCurT = mouseToT(c, e.clientX); } });
    c.addEventListener("mouseup", function () {
      if (dragStartT !== null && Math.abs(dragCurT - dragStartT) >= 60) {
        viewStart = Math.max(0, Math.min(dragStartT, dragCurT)); viewEnd = Math.min(sim.durationSec, Math.max(dragStartT, dragCurT));
      }
      dragStartT = dragCurT = null; renderAll();
    });
    c.addEventListener("wheel", function (e) { e.preventDefault(); zoom(e.deltaY < 0 ? 0.75 : 1.35, mouseToT(c, e.clientX)); }, { passive: false });
    c.addEventListener("dblclick", function () { viewStart = 0; viewEnd = sim.durationSec; renderAll(); });
    c.addEventListener("touchstart", function (e) { if (e.touches.length === 1) { cursorTime = mouseToT(c, e.touches[0].clientX); renderAll(); } }, { passive: true });
    c.addEventListener("touchmove", function (e) { if (e.touches.length === 1) { cursorTime = mouseToT(c, e.touches[0].clientX); renderAll(); } }, { passive: true });
  });

  $$(".btn-chart-zoom").forEach(function (b) {
    b.addEventListener("click", function (e) {
      e.stopPropagation(); var z = this.dataset.zoom;
      if (z === "in") { zoom(0.6); } else if (z === "out") { zoom(1.6); } else if (z === "mat") { downloadMat(); }
      else { viewStart = 0; viewEnd = sim.durationSec; renderAll(); }
    });
  });

  var dragBox = null, dxBox = 0, dyBox = 0;
  function startDrag(box, x, y) { dragBox = box; box.style.zIndex = ++topZ; var r = box.getBoundingClientRect(); dxBox = x - r.left; dyBox = y - r.top; }
  function moveDrag(x, y) {
    if (!dragBox) { return; } dragBox.dataset.moved = "1";
    var minVis = Math.min(180, dragBox.offsetWidth || 180);
    dragBox.style.left = clamp(x - dxBox, -(dragBox.offsetWidth - minVis), window.innerWidth - minVis) + "px";
    dragBox.style.top = clamp(y - dyBox, 0, window.innerHeight - 60) + "px";
  }
  $$(".floating-chart").forEach(function (box) {
    box.addEventListener("mousedown", function () { box.style.zIndex = ++topZ; });
    box.addEventListener("touchstart", function () { box.style.zIndex = ++topZ; }, { passive: true });
    var h = box.querySelector(".drag-handle");
    if (h) {
      h.addEventListener("mousedown", function (e) { if (!e.target.closest("button, input")) { startDrag(box, e.clientX, e.clientY); } });
      h.addEventListener("touchstart", function (e) { if (e.touches.length === 1 && !e.target.closest("button, input")) { startDrag(box, e.touches[0].clientX, e.touches[0].clientY); } }, { passive: true });
    }
  });
  window.addEventListener("mousemove", function (e) { moveDrag(e.clientX, e.clientY); });
  window.addEventListener("touchmove", function (e) { if (dragBox && e.touches.length === 1) { e.preventDefault(); moveDrag(e.touches[0].clientX, e.touches[0].clientY); } }, { passive: false });
  ["mouseup", "touchend", "touchcancel"].forEach(function (ev) { window.addEventListener(ev, function () { dragBox = null; }); });

  [radSkog, radLat, chkOv].forEach(function (x) { x.addEventListener("change", function () { diagAuto = true; runAndDraw(false); }); });
  selScen.addEventListener("change", function () { runAndDraw(true); });
  [inpDurH, inpHRExt, selMode].forEach(function (x) { x.addEventListener("change", function () { drawManualPreview(); runAndDraw(x === inpDurH); }); });
  inpTarifa.addEventListener("change", function () { runAndDraw(false); });

  $("btnAddStep").addEventListener("click", function () {
    var dur = parseFloat(inpDurH.value) || 24, last = manualSteps[manualSteps.length - 1] || { tH: 0, T: 0 };
    manualSteps.push({ tH: Math.min(dur, Math.round(last.tH + Math.max(2, (dur - last.tH) / 2))), T: last.T > 10 ? -10 : 25 });
    renderManualSteps(); runAndDraw(false);
  });
  $$(".btn-manual-preset").forEach(function (b) {
    b.addEventListener("click", function () {
      var list = MANUAL_PRESETS[this.dataset.preset]; if (!list) { return; }
      manualSteps = list.map(function (s) { return { tH: s.tH, T: s.T }; });
      inpDurH.value = 24; renderManualSteps(); runAndDraw(true);
    });
  });

  $$(".btn-chart-toggle").forEach(function (b) { b.addEventListener("click", function () { setBoxOpen(this.dataset.box, $(this.dataset.box).classList.contains("hidden")); }); });
  $$(".btn-box-close").forEach(function (b) { b.addEventListener("click", function (e) { e.stopPropagation(); setBoxOpen(this.dataset.close, false); }); });
  $("btnCloseAllCharts").addEventListener("click", function () { ["boxTemp", "boxCO2", "boxLatent", "boxControl", "boxEnergy", "boxDiagram"].forEach(function (id) { setBoxOpen(id, false); }); });
  $$(".btn-diag-tab").forEach(function (b) { b.addEventListener("click", function () { diagAuto = false; renderDiagram(this.dataset.diag); }); });

  // Selector de escenarios, ayuda y controles 3D
  var cSel = $("customScenario"), mnuS = $("menuScenario");
  var toggleScen = function (open) { mnuS.classList.toggle("hidden", !open); mnuS.classList.toggle("is-open", open); cSel.classList.toggle("open", open); };
  $("btnScenario").addEventListener("click", function (e) { e.stopPropagation(); toggleScen(mnuS.classList.contains("hidden")); });
  $$("#menuScenario .select-opt").forEach(function (o) {
    o.addEventListener("click", function () {
      selScen.value = this.dataset.value;
      $$("#menuScenario .select-opt").forEach(function (x) { x.classList.toggle("selected", x === o); });
      setTxt("lblScenario", o.textContent); toggleScen(false); runAndDraw(true);
    });
  });
  document.addEventListener("click", function (e) { if (!cSel.contains(e.target)) { toggleScen(false); } });

  $("btnHelp").addEventListener("click", function () { helpModal.classList.remove("hidden"); });
  $("btnCloseHelp").addEventListener("click", function () { helpModal.classList.add("hidden"); });
  helpModal.addEventListener("click", function (e) { if (e.target === helpModal) { helpModal.classList.add("hidden"); } });
  window.addEventListener("keydown", function (e) { if (e.key === "Escape") { helpModal.classList.add("hidden"); } });

  btnPlay.addEventListener("click", function () { setPlaying(!playing); });
  $("btnReset3D").addEventListener("click", function () { setPlaying(false); sync3D(0, true); });
  slider3D.addEventListener("input", function () { setPlaying(false); sync3D(Number(this.value) / 1000, true); });
  $$(".btn-view-3d").forEach(function (b) { b.addEventListener("click", function () { $$(".btn-view-3d").forEach(function (x) { x.classList.toggle("active", x === b); }); post3D({ camera: b.dataset.cam }); }); });
  $$(".btn-roof-3d").forEach(function (b) { b.addEventListener("click", function () { $$(".btn-roof-3d").forEach(function (x) { x.classList.toggle("active", x === b); }); post3D({ roofMode: b.dataset.roof }); }); });
  if (iframe3D) { iframe3D.addEventListener("load", function () { sync3D(playProgress, false); }); }

  // API publica interna para que el asistente (chatbot.js) lea datos en vivo y opere el simulador
  function statsArr(arr) {
    if (!arr || !arr.length) { return null; }
    var mn = Infinity, mx = -Infinity, sum = 0;
    for (var i = 0; i < arr.length; i++) {
      var v = arr[i];
      if (v < mn) { mn = v; }
      if (v > mx) { mx = v; }
      sum += v;
    }
    return { min: Number(mn.toFixed(2)), max: Number(mx.toFixed(2)), avg: Number((sum / arr.length).toFixed(2)) };
  }

  function summarizeSim(ds) {
    if (!ds) { return null; }
    var loops = {};
    for (var i = 0; i < ds.activeLoop.length; i++) {
      var l = ds.activeLoop[i];
      loops[l] = (loops[l] || 0) + 1;
    }
    var n = Math.max(1, ds.activeLoop.length), loopPct = {};
    Object.keys(loops).forEach(function (k) { loopPct[k] = Number(((loops[k] / n) * 100).toFixed(1)); });
    var res = {
      modelType: ds.modelType,
      scenario: ds.scenario,
      durationHours: Number((ds.durationSec / 3600).toFixed(2)),
      Tout_C: statsArr(ds.Tout),
      Tin_C: statsArr(ds.T),
      CO2_ppm: statsArr(ds.CO2),
      u1_pct: statsArr(ds.u1),
      u2_pct: statsArr(ds.u2),
      activeLoopsPct: loopPct,
      energia: ds.energia ? {
        tarifaEurKwh: ds.energia.tarifaEurKwh,
        arc_kWh: Number(ds.energia.arc_kWh.toFixed(2)),
        arc_eur: Number(ds.energia.arc_eur.toFixed(2)),
        std_kWh: Number(ds.energia.std_kWh.toFixed(2)),
        std_eur: Number(ds.energia.std_eur.toFixed(2)),
        ahorro_kWh: Number(ds.energia.ahorro_kWh.toFixed(2)),
        ahorro_eur: Number(ds.energia.ahorro_eur.toFixed(2)),
        ahorro_pct: Number(ds.energia.ahorro_pct.toFixed(1)),
      } : null,
    };
    if (ds.modelType === "latent") {
      res.RH_pct = statsArr(ds.RH);
      res.THI = statsArr(ds.THI);
      res.milk_kgd = statsArr(ds.milk);
      res.u3_pct = statsArr(ds.u3);
    }
    return res;
  }

  window.TFGSimAPI = {
    getSummary: function () {
      return {
        overlay: chkOv.checked,
        scenarioLabel: ($("lblScenario") && $("lblScenario").textContent) || selScen.value,
        primary: summarizeSim(sim),
        skogestadOverlay: simSkog ? summarizeSim(simSkog) : null,
      };
    },
    setModel: function (modelType, overlay) {
      if (typeof overlay === "boolean") { chkOv.checked = overlay; }
      if (modelType === "skogestad") { radSkog.checked = true; }
      else if (modelType === "latent") { radLat.checked = true; }
      diagAuto = true;
      runAndDraw(false);
    },
    setScenario: function (scenario) {
      var opt = document.querySelector('#menuScenario .select-opt[data-value="' + scenario + '"]');
      if (!opt) { return false; }
      selScen.value = scenario;
      $$("#menuScenario .select-opt").forEach(function (x) { x.classList.toggle("selected", x === opt); });
      setTxt("lblScenario", opt.textContent);
      runAndDraw(true);
      return true;
    },
    openBox: function (boxId, open) {
      if (boxId === "boxLatent" && open && !hasLatent()) {
        radLat.checked = true;
        diagAuto = true;
        runAndDraw(false);
      }
      setBoxOpen(boxId, open !== false);
    },
    closeAllBoxes: function () {
      ["boxTemp", "boxCO2", "boxLatent", "boxControl", "boxEnergy", "boxDiagram"].forEach(function (id) { setBoxOpen(id, false); });
    },
  };

  renderManualSteps();
  runAndDraw(true);
});
