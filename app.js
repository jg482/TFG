/**
 * app.js — Interfaz de Gráficas Flotantes, Exportador .mat y Gemelo Digital 3D
 */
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

window.addEventListener("DOMContentLoaded", function () {
  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (sel) { return document.querySelectorAll(sel); };
  var setTxt = function (id, txt) { var n = $(id); if (n) { n.textContent = txt; } };
  var clamp = function (v, mn, mx) { return Math.max(mn, Math.min(mx, v)); };

  var el = {
    radSkog: $("radSkogestad"), radLat: $("radLatent"), chkOv: $("chkOverlay"),
    selScen: $("selScenario"), manualBox: $("manualParams"), latentNote: $("latentNote"), helpModal: $("helpModal"),
    inpDurH: $("inpDurH"), inpHRExt: $("inpHRExt"), selManualMode: $("selManualMode"), inpTarifa: $("inpTarifa"),
  };
  var MANUAL_PRESETS = {
    frio:  [{ tH: 0, T: 6 }, { tH: 4, T: -10 }, { tH: 10, T: -20 }, { tH: 18, T: 2 }],
    calor: [{ tH: 0, T: 16 }, { tH: 6, T: 26 }, { tH: 12, T: 32 }, { tH: 19, T: 18 }],
    mixto: [{ tH: 0, T: 8 }, { tH: 5, T: -15 }, { tH: 13, T: 28 }, { tH: 20, T: 10 }],
  };
  var manualSteps = MANUAL_PRESETS.mixto.map(function (s) { return { tH: s.tH, T: s.T }; });
  var sim = null, simSkog = null, viewStart = 0, viewEnd = 74000;
  var cursorTime = null, dragStartT = null, dragCurT = null, topZ = 45;

  var hasLatent = function () { return el.chkOv.checked || el.radLat.checked; };
  var fmtTime = function (s, tot) { return tot <= 90000 ? Math.round(s) + "s" : (s / 3600).toFixed(1) + "h"; };
  var getMetrics = function (W, H) {
    var fs = clamp(Math.round(Math.min(W / 55, H / 16)), 11, 18);
    return { fs: fs, subFs: Math.round(fs * 0.74), L: Math.round(fs * 4.5), R: 18, T: Math.round(fs * 1.25), B: Math.round(fs * 2.15) };
  };

  function findIdx(arr, tq) {
    var lo = 0, hi = arr.length - 1;
    while (lo < hi) { var m = (lo + hi) >> 1; if (arr[m] < tq) { lo = m + 1; } else { hi = m; } }
    return (lo > 0 && Math.abs(arr[lo - 1] - tq) < Math.abs(arr[lo] - tq)) ? lo - 1 : lo;
  }

  function getBoundsY(cfg) {
    var mn = Infinity, mx = -Infinity, sets = simSkog ? [sim, simSkog] : [sim];
    var i0 = Math.max(0, findIdx(sim.t, viewStart)), i1 = Math.min(sim.t.length - 1, findIdx(sim.t, viewEnd));
    sets.forEach(function (ds) {
      cfg.series.forEach(function (s) {
        if (s.onlyLatent && ds.modelType !== "latent") { return; }
        for (var k = i0; k <= i1; k++) { var v = ds[s.key][k]; if (v < mn) { mn = v; } if (v > mx) { mx = v; } }
      });
    });
    var span = Math.max(1e-2, mx - mn), raw = (span * 1.12) / 5, p10 = Math.pow(10, Math.floor(Math.log10(raw))), nr = raw / p10;
    var step = (nr <= 1 ? 1 : nr <= 2 ? 2 : nr <= 5 ? 5 : 10) * p10;
    var yMin = Math.floor((mn - span * 0.06) / step) * step, yMax = Math.ceil((mx + span * 0.06) / step) * step;
    return { yMin: yMin, yMax: yMax <= yMin ? yMin + step : yMax, yStep: step };
  }

  // 1. DIBUJO DE GRÁFICAS EN CANVAS (ALTA NITIDEZ RETINA / HiDPI)
  function drawChart(cfg) {
    if (cfg.onlyLatent && !hasLatent()) { return; }
    var canvas = $(cfg.canvasId), wrap = canvas.parentElement;
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    var W = wrap.clientWidth > 50 ? wrap.clientWidth : (canvas.clientWidth || 900);
    var H = wrap.clientHeight > 50 ? wrap.clientHeight : (canvas.clientHeight || 220);
    var targetW = Math.round(W * dpr), targetH = Math.round(H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) { canvas.width = targetW; canvas.height = targetH; }
    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    var m = getMetrics(W, H);
    var pW = W - m.L - m.R, pH = H - m.T - m.B, b = getBoundsY(cfg), span = Math.max(1, viewEnd - viewStart);
    var toX = function (t) { return m.L + ((t - viewStart) / span) * pW; };
    var toY = function (v) { return m.T + pH * (1 - (v - b.yMin) / (b.yMax - b.yMin)); };

    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
    var fFam = "'Latin Modern Roman','STIX Two Text','Times New Roman',serif";
    var baseFont = m.fs + "px " + fFam, subFont = m.subFs + "px " + fFam;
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
      var yT = toY(th.value);
      ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = th.color; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(m.L, yT); ctx.lineTo(m.L + pW, yT); ctx.stroke(); ctx.restore();
    });

    var i0 = Math.max(0, findIdx(sim.t, viewStart) - 1), i1 = Math.min(sim.t.length - 1, findIdx(sim.t, viewEnd) + 1);
    var step = Math.max(1, Math.floor((i1 - i0) / 2000));
    cfg.series.forEach(function (s) {
      if (s.onlyLatent && sim.modelType !== "latent") { return; }
      var drawLine = function (ds, col, lw, dash) {
        ctx.save(); if (dash) { ctx.setLineDash(dash); }
        ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath();
        for (var k = i0; k <= i1; k += step) {
          var px = toX(ds.t[k]), py = toY(ds[s.key][k]);
          if (k === i0) { ctx.moveTo(px, py); } else { ctx.lineTo(px, py); }
        }
        ctx.lineTo(toX(ds.t[i1]), toY(ds[s.key][i1])); ctx.stroke(); ctx.restore();
      };
      drawLine(sim, s.color, s.w, null);
      if (simSkog && s.ov) { drawLine(simSkog, s.skog || "#181715", 1.7, [6, 4]); }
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

        var rest = ": " + val.toFixed(s.dec) + (s.unit ? " " + s.unit : "") + (simSkog && s.ov ? " (Skog: " + simSkog[s.key][idx].toFixed(s.dec) + ")" : "");
        ctx.font = baseFont; var wN = ctx.measureText(s.name).width, wR = ctx.measureText(rest).width, wS = 0;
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

  function renderLegends() {
    var ov = el.chkOv.checked, showLat = hasLatent();
    el.latentNote.textContent = ov ? "(Exclusivo del Modelo CIGR)" : "";

    var btnLat = $("btnToggleLatent"), boxLat = $("boxLatent");
    if (btnLat) {
      btnLat.classList.toggle("hidden", !showLat);
      if (!showLat && boxLat && !boxLat.classList.contains("hidden")) { setChartBoxOpen("boxLatent", false); }
    }

    // Mostrar/ocultar TODOS los elementos de humedad, nebulizacion y THI segun el modelo activo
    var toggleVis = function (id, visible) { var n = $(id); if (n) { n.classList.toggle("hidden", !visible); } };
    toggleVis("wrapHRExt", showLat);
    toggleVis("card3Du3", showLat);
    toggleVis("wrap3DRH", showLat);
    toggleVis("wrap3DTHI", showLat);
    toggleVis("btnCamMisting", showLat);
    toggleVis("rowEnergyNeb", showLat);

    var telBar = $("telemetryBar");
    if (telBar) { telBar.classList.toggle("is-dry", !showLat); }
    var btnCtrl = $("btnToggleControl"), titleCtrl = $("titleControl");
    if (btnCtrl) { btnCtrl.textContent = showLat ? "Fig. 4: Actuadores (u₁, u₂, u₃)" : "Fig. 3: Actuadores (u₁, u₂)"; }
    if (titleCtrl) {
      titleCtrl.textContent = showLat
        ? "4. Señales de Control — Ventilación u₁ (%), Calefacción u₂ (%) y Nebulización u₃ (%)"
        : "3. Señales de Control — Ventilación u₁ (%) y Calefacción u₂ (%)";
    }
    if (!showLat) {
      var camMist = $("btnCamMisting");
      if (camMist && camMist.classList.contains("active")) {
        $$(".btn-view-3d").forEach(function (x) { x.classList.toggle("active", x.dataset.cam === "overview"); });
        post3D({ camera: "overview" });
      }
    }

    CHARTS.forEach(function (cfg) {
      var leg = $(cfg.legendId), html = "", hasOv = false; if (!leg) { return; }
      cfg.series.forEach(function (s) {
        if (s.onlyLatent && sim.modelType !== "latent") { return; }
        var lbl = (s.html || s.name) + (ov && s.ov ? (hasOv = true, " CIGR") : "");
        html += '<span><i style="background:' + s.color + '"></i><span class="leg-txt">' + lbl + (s.unit ? " (" + s.unit + ")" : "") + "</span></span>";
      });
      if (ov && hasOv) { html += '<span><i class="dashed"></i><span class="leg-txt">Skogestad (Seco)</span></span>'; }
      cfg.thresholds.forEach(function (th) {
        html += '<span><i class="dashed" style="border-top-color:' + th.color + '"></i><span class="leg-txt" style="color:' + th.color + '">' + th.label + "</span></span>";
      });
      leg.innerHTML = html;
    });
  }

  function renderAll() { if (sim) { CHARTS.forEach(drawChart); } }

  // 2. EXPORTADOR BINARIO NATIVO MATLAB LEVEL 5 (.mat)
  function buildMatFile(vars) {
    var pad8 = function (n) { return (8 - (n % 8)) % 8; };
    var header = new Uint8Array(128), desc = "MATLAB 5.0 MAT-file, Platform: JS-Browser, TFG Simulador Establo";
    for (var h = 0; h < 116; h++) { header[h] = h < desc.length ? desc.charCodeAt(h) : 32; }
    header[125] = 0x01; header[126] = 0x49; header[127] = 0x4d; // v0x0100 + 'IM' (little-endian)

    var chunks = [header], totalLen = 128;
    Object.keys(vars).forEach(function (name) {
      var val = vars[name]; if (val === undefined || val === null) { return; }
      var isStr = typeof val === "string", isArr = Array.isArray(val);
      var rows = isStr ? 1 : (isArr ? val.length : 1), cols = isStr ? val.length : 1;
      var nLen = Math.min(63, name.length), dBytes = isStr ? cols * 2 : rows * cols * 8;
      var bodyLen = 48 + nLen + pad8(nLen) + dBytes + pad8(dBytes);
      var buf = new ArrayBuffer(8 + bodyLen), dv = new DataView(buf), u8 = new Uint8Array(buf), p = 0;
      var w32 = function (x) { dv.setUint32(p, x, true); p += 4; };

      w32(14); w32(bodyLen);                          // miMATRIX
      w32(6); w32(8); w32(isStr ? 4 : 6); w32(0);     // Flags (mxCHAR / mxDOUBLE)
      w32(5); w32(8); dv.setInt32(p, rows, true); p += 4; dv.setInt32(p, cols, true); p += 4; // Dims
      w32(1); w32(nLen); for (var i = 0; i < nLen; i++) { u8[p++] = name.charCodeAt(i) & 0x7f; } p += pad8(nLen);
      w32(isStr ? 4 : 9); w32(dBytes);
      if (isStr) { for (i = 0; i < cols; i++) { dv.setUint16(p, val.charCodeAt(i), true); p += 2; } }
      else if (isArr) { for (i = 0; i < rows; i++) { dv.setFloat64(p, Number(val[i]) || 0, true); p += 8; } }
      else { dv.setFloat64(p, Number(val) || 0, true); }

      chunks.push(u8); totalLen += u8.byteLength;
    });

    var out = new Uint8Array(totalLen), off = 0;
    chunks.forEach(function (ch) { out.set(ch, off); off += ch.byteLength; });
    return out;
  }

  function downloadMatFile() {
    if (!sim) { return; }
    var P = window.BarnBrain.PARAMS || { Patm: 89.5, Ncows: 80, UA: 2000, QhmaxKw: 50, rho: 1.08, rhoSkog: 1.2 };
    var esCigr = sim.modelType === "latent";
    var vars = {
      modelType: sim.modelType, scenario: sim.scenario, durationSec: sim.durationSec,
      Ncows: P.Ncows, UA: P.UA, QhmaxKw: P.QhmaxKw, rho: esCigr ? P.rho : P.rhoSkog,
    };
    var exportKeys = esCigr
      ? ["t", "Tout", "T", "CO2", "RH", "THI", "milk", "HR_ext", "P_sat_ext", "Pv_ext", "w_ext", "w_ext_gkg",
         "P_sat_int", "Pv_int", "w_int", "w_gkg", "hpu", "Phi_tot", "Phi_s", "Phi_lat", "h_fg_kJkg",
         "q", "Qh", "m_neb", "u1", "u2", "u3", "P_arc_kW", "P_std_kW", "E_arc_kWh", "E_std_kWh", "coste_arc_eur", "coste_std_eur"]
      : ["t", "Tout", "T", "CO2", "Phi_tot", "Phi_s", "q", "Qh", "u1", "u2",
         "P_arc_kW", "P_std_kW", "E_arc_kWh", "E_std_kWh", "coste_arc_eur", "coste_std_eur"];
    if (esCigr) { vars.PATM = P.Patm; }
    exportKeys.forEach(function (k) { vars[k] = sim[k]; });
    if (simSkog) { vars.T_skog = simSkog.T; vars.CO2_skog = simSkog.CO2; vars.u1_skog = simSkog.u1; vars.u2_skog = simSkog.u2; }

    var url = URL.createObjectURL(new Blob([buildMatFile(vars)], { type: "application/octet-stream" }));
    var a = Object.assign(document.createElement("a"), { href: url, download: "simulacion_" + sim.modelType + "_" + sim.scenario + ".mat" });
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // 3. GEMELO DIGITAL 3D Y REPRODUCTOR TEMPORAL (60 s)
  var PLAY_MS = 60000, iframe3D = $("iframeBarn3D"), btnPlay3D = $("btnPlay3D"), slider3D = $("sliderTime3D");
  var isPlaying3D = false, playProgress = 0, lastTs = null, raf3D = null;
  var fmtMMSS = function (s) { s = Math.max(0, Math.round(s)); return (s < 600 ? "0" : "") + Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60); };
  var post3D = function (payload) { if (iframe3D && iframe3D.contentWindow) { iframe3D.contentWindow.postMessage({ type: "ESTABLO3D_SET_ESTADO", payload: payload }, "*"); } };

  function syncBarn3D(p, moveCursor) {
    if (!sim || !sim.t.length) { return; }
    playProgress = clamp(p, 0, 1);
    var idx = findIdx(sim.t, playProgress * sim.durationSec);
    var esCigr = sim.modelType === "latent";
    var u1 = sim.u1[idx], u2 = sim.u2[idx], u3 = esCigr ? sim.u3[idx] : 0;

    slider3D.value = Math.round(playProgress * 1000);
    setTxt("lblSimTime", "t = " + fmtTime(sim.t[idx], sim.durationSec) + " / " + fmtTime(sim.durationSec, sim.durationSec));
    setTxt("lblRealTime", fmtMMSS(playProgress * 60) + " / 01:00");
    setTxt("lblLoop3D", "Lazo: " + (sim.activeLoop[idx] || "NOMINAL"));

    setTxt("val3Du1", u1.toFixed(1) + " %"); $("bar3Du1").style.width = clamp(u1, 0, 100) + "%"; setTxt("sub3Du1", "q = " + sim.q[idx].toFixed(2) + " m³/s");
    setTxt("val3Du2", u2.toFixed(1) + " %"); $("bar3Du2").style.width = clamp(u2, 0, 100) + "%"; $("sub3Du2").innerHTML = "Q<sub>h</sub> = " + (sim.Qh[idx] / 1000).toFixed(1) + " kW";

    var Tin = sim.T[idx];
    setTxt("val3DTout", sim.Tout[idx].toFixed(1) + " °C");
    setTxt("val3DTin", Tin.toFixed(1) + " °C");
    setTxt("val3DCO2", Math.round(sim.CO2[idx]) + " ppm");

    if (esCigr) {
      var THI = sim.THI[idx], mNebLh = sim.m_neb[idx] * 3600;
      setTxt("val3Du3", u3.toFixed(1) + " %"); $("bar3Du3").style.width = clamp(u3, 0, 100) + "%";
      $("sub3Du3").innerHTML = "m<sub>neb</sub> = " + mNebLh.toFixed(0) + " L/h";
      setTxt("val3DRH", sim.RH[idx].toFixed(1) + " %");

      var thiInfo = Tin <= 0 ? { txt: "Riesgo congelación", col: "#dc2626", bg: "#fee2e2" }
        : Tin < 5   ? { txt: "Frío (bajo confort)", col: "#0284c7", bg: "#e0f2fe" }
        : THI < 68  ? { txt: "Confort térmico",    col: "#1f6347", bg: "#e6f4ed" }
        : THI < 72  ? { txt: "Estrés leve",        col: "#b87314", bg: "#fef3c7" }
        : THI < 79  ? { txt: "Estrés moderado",    col: "#ea580c", bg: "#ffedd5" }
        :             { txt: "Estrés severo",      col: "#dc2626", bg: "#fee2e2" };
      setTxt("val3DTHI", THI.toFixed(1));
      var dotTHI = $("dot3DTHI"), txtTHI = $("txt3DTHI");
      if (dotTHI) { dotTHI.style.backgroundColor = thiInfo.col; }
      if (txtTHI) { txtTHI.textContent = thiInfo.txt; txtTHI.style.color = thiInfo.col; txtTHI.style.backgroundColor = thiInfo.bg; }
    }

    if (sim.energia) {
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
      setTxt("tdStdCal",  fmtRow(en.std_cal_kWh));  setTxt("tdArcCal",  fmtRow(en.arc_cal_kWh));  setTxt("tdDifCal",  fmtDif(en.std_cal_kWh,  en.arc_cal_kWh));
      if (esCigr) {
        setTxt("tdStdNeb", fmtRow(en.std_neb_kWh)); setTxt("tdArcNeb", fmtRow(en.arc_neb_kWh)); setTxt("tdDifNeb", fmtDif(en.std_neb_kWh, en.arc_neb_kWh));
      }
    }

    var payload3D = { showMisting: esCigr, u1: u1, u2: u2, u3: u3, T_ext: sim.Tout[idx], T_int: Tin, CO2_int: sim.CO2[idx], autoControl: false };
    if (esCigr) { payload3D.RH_ext = sim.HR_ext[idx]; payload3D.RH_int = sim.RH[idx]; payload3D.THI = sim.THI[idx]; }
    post3D(payload3D);
    if (moveCursor) { cursorTime = sim.t[idx]; renderAll(); }
  }

  function setPlaying(playing) {
    isPlaying3D = playing;
    btnPlay3D.classList.toggle("is-playing", playing);
    btnPlay3D.textContent = playing ? "⏸ Pausar" : "▶ Play (1 min)";
    if (playing) {
      if (playProgress >= 0.999) { playProgress = 0; }
      lastTs = performance.now();
      raf3D = requestAnimationFrame(function step(now) {
        if (!isPlaying3D) { return; }
        playProgress += Math.min(100, now - lastTs) / PLAY_MS; lastTs = now;
        if (playProgress >= 1) { syncBarn3D(1, true); setPlaying(false); return; }
        syncBarn3D(playProgress, true);
        raf3D = requestAnimationFrame(step);
      });
    } else if (raf3D) { cancelAnimationFrame(raf3D); raf3D = null; }
  }

  // 3B. EDITOR VISUAL DE ESCALONES MANUALES Y VISTA PREVIA SVG
  function drawManualPreview() {
    var svg = $("manualPreviewSvg"); if (!svg) { return; }
    var dur = Math.max(2, parseFloat(el.inpDurH.value) || 24), mode = el.selManualMode.value;
    var steps = manualSteps.slice().sort(function (a, b) { return a.tH - b.tH; });
    var mn = -5, mx = 25;
    steps.forEach(function (s) { if (s.T < mn) { mn = s.T; } if (s.T > mx) { mx = s.T; } });
    var pad = Math.max(4, (mx - mn) * 0.15); mn -= pad; mx += pad;
    var sx = function (h) { return 4 + clamp(h / dur, 0, 1) * 172; };
    var sy = function (T) { return 42 - ((T - mn) / Math.max(1, mx - mn)) * 38; };

    var pts = [[sx(0), sy(steps[0].T)]];
    steps.forEach(function (s, i) {
      var x = sx(s.tH), y = sy(s.T);
      if (i > 0 && mode === "step") { pts.push([x, sy(steps[i - 1].T)]); }
      pts.push([x, y]);
    });
    pts.push([sx(dur), sy(steps[steps.length - 1].T)]);
    var y0 = sy(0);
    svg.innerHTML =
      (y0 > 3 && y0 < 43 ? '<line x1="4" y1="' + y0.toFixed(1) + '" x2="176" y2="' + y0.toFixed(1) + '" stroke="#d4d4d4" stroke-dasharray="3,2" stroke-width="1"/>' : "") +
      '<polyline fill="none" stroke="#1b4965" stroke-width="2" stroke-linejoin="round" points="' +
      pts.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ") + '"/>';
  }

  function renderManualSteps() {
    var box = $("manualStepsList"); if (!box) { return; }
    box.innerHTML = "";
    manualSteps.forEach(function (st, idx) {
      var chip = document.createElement("div"); chip.className = "step-chip";
      chip.innerHTML =
        "<strong>#" + (idx + 1) + "</strong> Desde " +
        '<input type="number" class="st-h" min="0" max="240" step="1" value="' + st.tH + '" aria-label="Hora escalón"/> h → ' +
        '<input type="number" class="st-t" min="-40" max="45" step="1" value="' + st.T + '" aria-label="Temperatura escalón"/> °C' +
        (manualSteps.length > 1 ? '<button type="button" class="btn-del-step" title="Eliminar escalón">×</button>' : "");
      chip.querySelector(".st-h").addEventListener("change", function () {
        st.tH = clamp(parseFloat(this.value) || 0, 0, 240); drawManualPreview(); runAndDraw(false);
      });
      chip.querySelector(".st-t").addEventListener("change", function () {
        st.T = clamp(parseFloat(this.value) || 0, -40, 45); drawManualPreview(); runAndDraw(false);
      });
      var del = chip.querySelector(".btn-del-step");
      if (del) {
        del.addEventListener("click", function () {
          manualSteps.splice(idx, 1); renderManualSteps(); runAndDraw(false);
        });
      }
      box.appendChild(chip);
    });
    drawManualPreview();
  }

  // 4. SIMULACIÓN, ZOOM Y VENTANAS FLOTANTES
  function runAndDraw(resetZoom) {
    el.manualBox.classList.toggle("hidden", el.selScen.value !== "manual");
    var cfg = {
      scenario: el.selScen.value,
      durationHours: clamp(parseFloat(el.inpDurH.value) || 24, 2, 240),
      manualMode: el.selManualMode ? el.selManualMode.value : "step",
      manualSteps: manualSteps,
      tarifaEurKwh: el.inpTarifa ? Math.max(0.01, parseFloat(el.inpTarifa.value) || 0.18) : 0.18,
    };
    if (hasLatent()) {
      cfg.hrExt = clamp(parseFloat(el.inpHRExt.value) || 83.7, 10, 100);
    }
    if (el.chkOv.checked) {
      cfg.modelType = "latent"; sim = window.BarnBrain.runSimulation(cfg);
      cfg.modelType = "skogestad"; simSkog = window.BarnBrain.runSimulation(cfg);
    } else {
      cfg.modelType = el.radLat.checked ? "latent" : "skogestad";
      sim = window.BarnBrain.runSimulation(cfg); simSkog = null;
    }
    el.radSkog.disabled = el.radLat.disabled = el.chkOv.checked;
    if (resetZoom) { viewStart = 0; viewEnd = sim.durationSec; setPlaying(false); playProgress = 0; }
    renderLegends(); renderAll(); syncBarn3D(playProgress, false);
  }

  function mouseToT(c, clientX) {
    var r = c.getBoundingClientRect(), m = getMetrics(r.width, r.height);
    return Math.round(viewStart + clamp((clientX - r.left - m.L) / (r.width - m.L - m.R), 0, 1) * (viewEnd - viewStart));
  }

  function zoom(factor, center) {
    if (center === undefined) { center = Math.round((viewStart + viewEnd) / 2); }
    var cur = viewEnd - viewStart, next = clamp(Math.round(cur * factor), 120, sim.durationSec);
    var s = clamp(Math.round(center - ((center - viewStart) / Math.max(1, cur)) * next), 0, Math.max(0, sim.durationSec - next));
    viewStart = s; viewEnd = s + next; renderAll();
  }

  function setChartBoxOpen(boxId, open) {
    var box = $(boxId), btn = document.querySelector('.btn-chart-toggle[data-box="' + boxId + '"]');
    if (!box) { return; }
    var off = function () {
      if (!btn || btn.classList.contains("hidden")) { return { dx: 0, dy: -60 }; }
      var bR = box.getBoundingClientRect(), tR = btn.getBoundingClientRect();
      return { dx: (tR.left + tR.width / 2) - (bR.left + bR.width / 2), dy: (tR.top + tR.height / 2) - (bR.top + bR.height / 2) };
    };
    if (open) {
      if (window.innerWidth <= 768) {
        box.style.top = "64px";
        box.style.left = "8px";
      } else if (!box.dataset.moved) {
        var idx = ["boxTemp", "boxCO2", "boxLatent", "boxControl", "boxEnergy"].indexOf(boxId);
        var bR = (document.querySelector(".chart-launcher") || { getBoundingClientRect: function () { return { bottom: 220, left: 20 }; } }).getBoundingClientRect();
        box.style.top = Math.max(16, Math.round(bR.bottom + 14 + Math.max(0, idx) * 24)) + "px";
        box.style.left = Math.round(bR.left + 20 + Math.max(0, idx) * 32) + "px";
      }
      box.style.transition = "none"; box.style.transform = "translate(0,0) scale(1)"; box.style.opacity = "0";
      box.classList.remove("hidden");
      var d = off(); box.style.transform = "translate(" + d.dx + "px," + d.dy + "px) scale(0.06)"; void box.offsetWidth;
      box.style.transition = ""; box.classList.add("is-open"); box.style.transform = "translate(0,0) scale(1)"; box.style.opacity = "1";
      box.style.zIndex = ++topZ; if (btn) { btn.classList.add("active"); } renderAll();
    } else if (!box.classList.contains("hidden")) {
      var dC = off(); box.classList.remove("is-open"); box.style.transform = "translate(" + dC.dx + "px," + dC.dy + "px) scale(0.06)"; box.style.opacity = "0";
      if (btn) { btn.classList.remove("active"); }
      setTimeout(function () { if (!box.classList.contains("is-open")) { box.classList.add("hidden"); box.style.transform = box.style.opacity = ""; } }, 290);
    }
  }

  // 5. EVENTOS DE INTERFAZ
  var ro = window.ResizeObserver ? new ResizeObserver(renderAll) : null;
  CHARTS.forEach(function (cfg) {
    var c = $(cfg.canvasId); if (ro) { ro.observe(c.parentElement); }
    c.addEventListener("mousemove", function (e) { cursorTime = mouseToT(c, e.clientX); if (dragStartT !== null) { dragCurT = cursorTime; } renderAll(); });
    c.addEventListener("mouseleave", function () { cursorTime = dragStartT = dragCurT = null; renderAll(); });
    c.addEventListener("mousedown", function (e) { if (e.button === 0) { dragStartT = dragCurT = mouseToT(c, e.clientX); } });
    c.addEventListener("mouseup", function () {
      if (dragStartT !== null && Math.abs(dragCurT - dragStartT) >= 60) { viewStart = Math.max(0, Math.min(dragStartT, dragCurT)); viewEnd = Math.min(sim.durationSec, Math.max(dragStartT, dragCurT)); }
      dragStartT = dragCurT = null; renderAll();
    });
    c.addEventListener("wheel", function (e) { e.preventDefault(); zoom(e.deltaY < 0 ? 0.75 : 1.35, mouseToT(c, e.clientX)); }, { passive: false });
    c.addEventListener("dblclick", function () { viewStart = 0; viewEnd = sim.durationSec; renderAll(); });
    // Soporte táctil para inspeccionar valores con el dedo en móvil
    c.addEventListener("touchstart", function (e) { if (e.touches.length === 1) { cursorTime = mouseToT(c, e.touches[0].clientX); renderAll(); } }, { passive: true });
    c.addEventListener("touchmove", function (e) { if (e.touches.length === 1) { cursorTime = mouseToT(c, e.touches[0].clientX); renderAll(); } }, { passive: true });
  });

  $$(".btn-chart-zoom").forEach(function (b) {
    b.addEventListener("click", function (e) {
      e.stopPropagation(); var z = this.dataset.zoom;
      if (z === "in") { zoom(0.6); } else if (z === "out") { zoom(1.6); } else if (z === "mat") { downloadMatFile(); }
      else { viewStart = 0; viewEnd = sim.durationSec; renderAll(); }
    });
  });

  [el.radSkog, el.radLat, el.chkOv].forEach(function (x) { x.addEventListener("change", function () { runAndDraw(false); }); });
  el.selScen.addEventListener("change", function () { runAndDraw(true); });
  [el.inpDurH, el.inpHRExt, el.selManualMode].forEach(function (x) {
    if (x) { x.addEventListener("change", function () { drawManualPreview(); runAndDraw(x === el.inpDurH); }); }
  });
  if (el.inpTarifa) { el.inpTarifa.addEventListener("change", function () { runAndDraw(false); }); }

  $("btnAddStep").addEventListener("click", function () {
    var dur = parseFloat(el.inpDurH.value) || 24;
    var last = manualSteps[manualSteps.length - 1] || { tH: 0, T: 0 };
    var nextH = Math.min(dur, Math.round(last.tH + Math.max(2, (dur - last.tH) / 2)));
    manualSteps.push({ tH: nextH, T: last.T > 10 ? -10 : 25 });
    renderManualSteps(); runAndDraw(false);
  });
  $$(".btn-manual-preset").forEach(function (b) {
    b.addEventListener("click", function () {
      var list = MANUAL_PRESETS[this.dataset.preset];
      if (!list) { return; }
      manualSteps = list.map(function (s) { return { tH: s.tH, T: s.T }; });
      el.inpDurH.value = 24;
      renderManualSteps(); runAndDraw(true);
    });
  });

  $$(".btn-chart-toggle").forEach(function (b) { b.addEventListener("click", function () { setChartBoxOpen(this.dataset.box, $(this.dataset.box).classList.contains("hidden")); }); });
  $$(".btn-box-close").forEach(function (b) { b.addEventListener("click", function (e) { e.stopPropagation(); setChartBoxOpen(this.dataset.close, false); }); });
  $("btnCloseAllCharts").addEventListener("click", function () { ["boxTemp", "boxCO2", "boxLatent", "boxControl", "boxEnergy"].forEach(function (id) { setChartBoxOpen(id, false); }); });

  var dragBox = null, dxBox = 0, dyBox = 0;
  function startDrag(box, clientX, clientY) {
    dragBox = box; box.style.zIndex = ++topZ;
    var r = box.getBoundingClientRect(); dxBox = clientX - r.left; dyBox = clientY - r.top;
  }
  function moveDrag(clientX, clientY) {
    if (!dragBox) { return; }
    dragBox.dataset.moved = "1";
    var minVisX = Math.min(180, dragBox.offsetWidth || 180);
    dragBox.style.left = clamp(clientX - dxBox, -(dragBox.offsetWidth - minVisX), window.innerWidth - minVisX) + "px";
    dragBox.style.top = clamp(clientY - dyBox, 0, window.innerHeight - 60) + "px";
  }
  $$(".floating-chart").forEach(function (box) {
    box.addEventListener("mousedown", function () { box.style.zIndex = ++topZ; });
    box.addEventListener("touchstart", function () { box.style.zIndex = ++topZ; }, { passive: true });
    var h = box.querySelector(".drag-handle");
    if (h) {
      h.addEventListener("mousedown", function (e) {
        if (!e.target.closest("button, input")) { startDrag(box, e.clientX, e.clientY); }
      });
      h.addEventListener("touchstart", function (e) {
        if (e.touches.length === 1 && !e.target.closest("button, input")) {
          startDrag(box, e.touches[0].clientX, e.touches[0].clientY);
        }
      }, { passive: true });
    }
  });
  window.addEventListener("mousemove", function (e) { moveDrag(e.clientX, e.clientY); });
  window.addEventListener("touchmove", function (e) {
    if (!dragBox || e.touches.length !== 1) { return; }
    e.preventDefault(); moveDrag(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: false });
  window.addEventListener("mouseup", function () { dragBox = null; });
  window.addEventListener("touchend", function () { dragBox = null; });
  window.addEventListener("touchcancel", function () { dragBox = null; });

  // Selector de escenarios, ayuda (?) y controles del visor 3D
  var cSel = $("customScenario"), mnuS = $("menuScenario");
  var toggleScen = function (open) {
    if (open) { mnuS.classList.remove("hidden"); void mnuS.offsetWidth; mnuS.classList.add("is-open"); cSel.classList.add("open"); }
    else { mnuS.classList.remove("is-open"); cSel.classList.remove("open"); setTimeout(function () { if (!mnuS.classList.contains("is-open")) { mnuS.classList.add("hidden"); } }, 220); }
  };
  $("btnScenario").addEventListener("click", function (e) { e.stopPropagation(); toggleScen(mnuS.classList.contains("hidden")); });
  $$("#menuScenario .select-opt").forEach(function (o) {
    o.addEventListener("click", function () {
      el.selScen.value = this.dataset.value;
      $$("#menuScenario .select-opt").forEach(function (x) { x.classList.toggle("selected", x === o); });
      $("lblScenario").textContent = o.textContent; toggleScen(false); runAndDraw(true);
    });
  });
  document.addEventListener("click", function (e) { if (!cSel.contains(e.target)) { toggleScen(false); } });

  $("btnHelp").addEventListener("click", function () { el.helpModal.classList.remove("hidden"); });
  $("btnCloseHelp").addEventListener("click", function () { el.helpModal.classList.add("hidden"); });
  el.helpModal.addEventListener("click", function (e) { if (e.target === el.helpModal) { el.helpModal.classList.add("hidden"); } });
  window.addEventListener("keydown", function (e) { if (e.key === "Escape") { el.helpModal.classList.add("hidden"); } });

  btnPlay3D.addEventListener("click", function () { setPlaying(!isPlaying3D); });
  $("btnReset3D").addEventListener("click", function () { setPlaying(false); syncBarn3D(0, true); });
  slider3D.addEventListener("input", function () { setPlaying(false); syncBarn3D(Number(this.value) / 1000, true); });
  $$(".btn-view-3d").forEach(function (b) { b.addEventListener("click", function () { $$(".btn-view-3d").forEach(function (x) { x.classList.toggle("active", x === b); }); post3D({ camera: b.dataset.cam }); }); });
  $$(".btn-roof-3d").forEach(function (b) { b.addEventListener("click", function () { $$(".btn-roof-3d").forEach(function (x) { x.classList.toggle("active", x === b); }); post3D({ roofMode: b.dataset.roof }); }); });
  if (iframe3D) { iframe3D.addEventListener("load", function () { syncBarn3D(playProgress, false); }); }

  renderManualSteps();
  runAndDraw(true);
});
