// chatbot.js - Asistente hibrido del TFG (Gemini Free Tier via Cloudflare Worker + Respaldo 100% local)
"use strict";

var CHATBOT_CONFIG = {
  // URL publica de tu Cloudflare Worker desplegado:
  workerUrl: "https://tfg-establo-chat.jgc482-10b.workers.dev",
  maxHistory: 6,
  maxInputChars: 500,
  timeoutMs: 45000,
};

(function () {
  var history = [];
  var isSending = false;
  var lastMode = CHATBOT_CONFIG.workerUrl ? "ia" : "local";

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fallbackLatexHtml(tex, isDisplay) {
    var m = escapeHtml(tex || "")
      .replace(/\\text\{([^}]*)\}/g, "$1")
      .replace(/\\mathrm\{([^}]*)\}/g, "$1")
      .replace(/\\left|\\right/g, "")
      .replace(/\\(max|min|exp|ln|log|sin|cos)\b/g, "$1")
      .replace(/\\q?quad\b/g, " &nbsp; ")
      .replace(/\\le\b|\\leq\b/g, "≤")
      .replace(/\\ge\b|\\geq\b/g, "≥")
      .replace(/\\approx\b/g, "≈")
      .replace(/\\cdot\b/g, "·")
      .replace(/\\times\b/g, "×")
      .replace(/\\Delta\b/g, "Δ")
      .replace(/\\Phi\b/g, "Φ")
      .replace(/\\rho\b/g, "ρ")
      .replace(/\\tau\b/g, "τ")
      .replace(/\^\\circ/g, "°")
      .replace(/\\ /g, " ")
      .replace(/\\([%])/g, "$1")
      .replace(/_\{([^}]+)\}/g, "<sub>$1</sub>")
      .replace(/_([a-zA-Z0-9]+)/g, "<sub>$1</sub>")
      .replace(/\^\{([^}]+)\}/g, "<sup>$1</sup>")
      .replace(/\^([0-9]+)/g, "<sup>$1</sup>");
    return isDisplay ? '<div class="tfg-math-block">' + m + "</div>" : '<span class="tfg-math">' + m + "</span>";
  }

  function renderLatexExpr(tex, isDisplay) {
    if (window.katex && typeof window.katex.renderToString === "function") {
      try {
        return window.katex.renderToString(tex.trim(), { displayMode: !!isDisplay, throwOnError: false });
      } catch (e) {}
    }
    return fallbackLatexHtml(tex, isDisplay);
  }

  function renderMarkdown(text) {
    var mathBlocks = [];
    var raw = String(text || "").replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)/g, function (_, d1, d2, i1, i2) {
      var isDisplay = d1 !== undefined || d2 !== undefined;
      var tex = d1 !== undefined ? d1 : (d2 !== undefined ? d2 : (i1 !== undefined ? i1 : i2));
      var token = "MATHBLOCKTOKEN" + mathBlocks.length + "ENDTOKEN";
      mathBlocks.push(renderLatexExpr(tex, isDisplay));
      return token;
    });

    var safe = escapeHtml(raw);
    safe = safe.replace(/`([^`]+)`/g, "<code>$1</code>");
    safe = safe.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    safe = safe.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    var lines = safe.split(/\r?\n/);
    var out = [], listTag = null;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i].trim();
      var isUl = /^[-*•]\s+/.test(ln);
      var isOl = /^\d+\.\s+/.test(ln);
      if (/^#{1,4}\s+/.test(ln)) {
        if (listTag) { out.push("</" + listTag + ">"); listTag = null; }
        out.push("<h4>" + ln.replace(/^#{1,4}\s+/, "") + "</h4>");
      } else if (isUl || isOl) {
        var nextTag = isOl ? "ol" : "ul";
        if (listTag && listTag !== nextTag) { out.push("</" + listTag + ">"); listTag = null; }
        if (!listTag) { out.push("<" + nextTag + ">"); listTag = nextTag; }
        out.push("<li>" + ln.replace(/^([-*•]|\d+\.)\s+/, "") + "</li>");
      } else {
        if (listTag) { out.push("</" + listTag + ">"); listTag = null; }
        if (ln) { out.push("<p>" + ln + "</p>"); }
      }
    }
    if (listTag) { out.push("</" + listTag + ">"); }
    var html = out.join("");
    for (var m = 0; m < mathBlocks.length; m++) {
      html = html.replace("MATHBLOCKTOKEN" + m + "ENDTOKEN", mathBlocks[m]);
    }
    return html;
  }

  function norm(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function getSimState() {
    return window.TFGSimAPI ? window.TFGSimAPI.getSummary() : null;
  }

  // Ejecuta acciones sobre el simulador (usado tanto por el modo IA como por el modo local)
  function applyActions(act) {
    if (!act || !window.TFGSimAPI) { return []; }
    var done = [];
    if (act.closeAll) {
      window.TFGSimAPI.closeAllBoxes();
      done.push("ventanas cerradas");
    }
    if (act.model || typeof act.overlay === "boolean") {
      window.TFGSimAPI.setModel(act.model || null, act.overlay);
      if (act.overlay === true) { done.push("comparativa superpuesta activada"); }
      else if (act.model === "latent") { done.push("modelo CIGR Acoplado"); }
      else if (act.model === "skogestad") { done.push("modelo Skogestad"); }
    }
    if (act.scenario) {
      if (window.TFGSimAPI.setScenario(act.scenario)) {
        var names = {
          skogestad: "Escalones de Skogestad",
          invierno: "Invierno Nominal Ene 2026",
          invierno_utopico: "Invierno Utópico Extremo",
          verano_tipico: "Verano Típico en Aragón",
          manual: "Manual en Vivo (Slider T_out)",
        };
        done.push("escenario " + (names[act.scenario] || act.scenario));
      }
    }
    if (typeof act.manualTout === "number" && window.TFGSimAPI.setManualTout) {
      window.TFGSimAPI.setManualTout(act.manualTout);
      done.push("T_out manual a " + act.manualTout + " °C");
    }
    if (typeof act.kAct === "number" && window.TFGSimAPI.setKAct) {
      window.TFGSimAPI.setKAct(act.kAct);
      done.push("perturbación ganado 80 × " + act.kAct);
    }
    if (typeof act.speed === "number" && window.TFGSimAPI.setSpeed) {
      window.TFGSimAPI.setSpeed(act.speed);
      done.push("velocidad ×" + act.speed);
    }
    if (Array.isArray(act.openBoxes)) {
      var bNames = {
        boxTemp: "Temperaturas", boxCO2: "CO₂", boxLatent: "Psicrometría",
        boxControl: "Actuadores", boxEnergy: "Coste Energético", boxDiagram: "Esquema ARC",
      };
      act.openBoxes.forEach(function (id) {
        if (bNames[id]) {
          window.TFGSimAPI.openBox(id, true);
          done.push("gráfica " + bNames[id]);
        }
      });
    }
    return done;
  }

  function extractActionTag(reply) {
    var m = reply.match(/\[ACTION:(\{[\s\S]*?\})\]/);
    if (!m) { return { text: reply.trim(), action: null }; }
    var clean = reply.replace(m[0], "").trim();
    try {
      return { text: clean, action: JSON.parse(m[1]) };
    } catch (e) {
      return { text: clean, action: null };
    }
  }

  // ==========================================================================
  // MOTOR DE RESPALDO 100% LOCAL (funciona offline, sin API y sin caducidad)
  // ==========================================================================
  function detectLocalAction(q) {
    var act = {}, hasAny = false;
    var isCommand = /\b(pon|cambia|activa|abre|muestra|enseña|cierra|superpon|compara|simula|selecciona|cargar|ver)\b/.test(q);
    if (!isCommand) { return null; }

    if (/\b(cierra|cerrar)\b.*\b(todo|todas|graficas|ventanas)\b/.test(q)) {
      act.closeAll = true; hasAny = true;
    }
    if (/\b(verano|aragon|calor|julio)\b/.test(q)) { act.scenario = "verano_tipico"; hasAny = true; }
    else if (/\b(utopico|extremo|-44)\b/.test(q)) { act.scenario = "invierno_utopico"; hasAny = true; }
    else if (/\b(invierno|enero|nominal)\b/.test(q)) { act.scenario = "invierno"; hasAny = true; }
    else if (/\b(manual|personalizado)\b/.test(q)) { act.scenario = "manual"; hasAny = true; }
    else if (/\b(escalon|escalones)\b/.test(q)) { act.scenario = "skogestad"; hasAny = true; }

    if (/\b(superpon|ambos modelos|los dos modelos|compara.*modelos)\b/.test(q)) {
      act.overlay = true; hasAny = true;
    } else if (/\b(cigr|latente|acoplado)\b/.test(q) && /\b(pon|cambia|activa|selecciona|usa)\b/.test(q)) {
      act.model = "latent"; act.overlay = false; hasAny = true;
    } else if (/\bskogestad\b/.test(q) && /\b(pon|cambia|activa|selecciona|usa)\b/.test(q) && !act.scenario) {
      act.model = "skogestad"; act.overlay = false; hasAny = true;
    }

    var boxes = [];
    if (/\b(temperatura|temp|fig\.?\s*1)\b/.test(q)) { boxes.push("boxTemp"); }
    if (/\b(co2|aire|fig\.?\s*2)\b/.test(q)) { boxes.push("boxCO2"); }
    if (/\b(psicrometr|humedad|thi|leche|rh)\b/.test(q)) { boxes.push("boxLatent"); }
    if (/\b(actuador|ventilador|calefactor|nebuliz|u1|u2|u3)\b/.test(q)) { boxes.push("boxControl"); }
    if (/\b(coste|costo|energi|euro|dinero|ahorro|econom)\b/.test(q)) { boxes.push("boxEnergy"); }
    if (/\b(esquema|diagrama|bloques|arquitectura|arc)\b/.test(q)) { boxes.push("boxDiagram"); }
    if (boxes.length) { act.openBoxes = boxes; hasAny = true; }

    return hasAny ? act : null;
  }

  function formatLiveSummary(st) {
    if (!st || !st.primary) { return "No se pudo leer el estado actual de la simulación."; }
    var p = st.primary;
    var modName = st.overlay
      ? "Comparativa superpuesta (**CIGR Acoplado** vs. **Skogestad**)"
      : (p.modelType === "latent" ? "**Modelo CIGR Acoplado**" : "**Modelo Skogestad (Seco)**");
    var lines = [
      "**Estado actual (×" + (st.speedMultiplier || 1) + "):** " + modName + " en **" + st.scenarioLabel + "** (t = " + p.durationHours + " h, carga `80 × " + (st.kAct || 1).toFixed(2) + " = " + (st.effectiveCows || 80) + " vacas`).",
      "- **T_out actual:** `" + p.Tout_C.current + " °C` (rango " + p.Tout_C.min + " a " + p.Tout_C.max + " °C) | **T_in actual:** `" + p.Tin_C.current + " °C` (media " + p.Tin_C.avg + " °C).",
      "- **CO₂ actual:** `" + Math.round(p.CO2_ppm.current) + " ppm` (rango " + p.CO2_ppm.min + " a " + p.CO2_ppm.max + " ppm) | **Lazo activo:** `" + (p.currentActiveLoop || "NOMINAL") + "`.",
      "- **Actuadores:** ventilación `u₁` actual `" + p.u1_pct.current + "%` (media " + p.u1_pct.avg + "%), calefacción `u₂` actual `" + p.u2_pct.current + "%` (máx " + p.u2_pct.max + "%)" +
        (p.u3_pct ? ", nebulización `u₃` actual `" + p.u3_pct.current + "%` (máx " + p.u3_pct.max + "%)" : "") + ".",
    ];
    if (p.milk_kgd) {
      lines.push("- **Psicrometría CIGR:** HR actual `" + p.RH_pct.current + "%`, THI actual **" + p.THI.current + "** (máx " + p.THI.max + ")" +
        (p.THI.max > 72 ? " (estrés térmico detectado)" : " (sin estrés térmico)") +
        ", leche mínima **" + p.milk_kgd.min + " kg/día**.");
    } else if (p.THI) {
      lines.push("- **THI estimado (HR ref 60%):** actual **" + p.THI.current + "** (máx " + p.THI.max + ").");
    }
    if (p.energia) {
      lines.push("- **Coste energético:** ARC **" + p.energia.arc_eur + " €** (" + p.energia.arc_kWh + " kWh) frente a control estándar **" +
        p.energia.std_eur + " €** → ahorro de **" + p.energia.ahorro_eur + " € (" + p.energia.ahorro_pct + "%)**.");
    }
    if (st.skogestadOverlay && st.skogestadOverlay.energia) {
      var s = st.skogestadOverlay;
      lines.push("- **Referencia Skogestad superpuesto:** T_in " + s.Tin_C.min + "–" + s.Tin_C.max + " °C, coste ARC **" + s.energia.arc_eur + " €**.");
    }
    return lines.join("\n");
  }

  function answerLocally(rawMsg) {
    var q = norm(rawMsg);
    var st = getSimState();
    var p = st && st.primary ? st.primary : null;

    var act = detectLocalAction(q);
    var done = act ? applyActions(act) : [];
    if (done.length) {
      st = getSimState();
      p = st && st.primary ? st.primary : null;
      return "Hecho: he aplicado **" + done.join(", ") + "**.\n\n" + formatLiveSummary(st);
    }

    if (/\b(resumen|estado|actual|ahora|pantalla|diagnostico|que esta pasando|que ves)\b/.test(q)) {
      return formatLiveSummary(st);
    }

    if (/\b(diferencia|skogestad.*cigr|cigr.*skogestad|dos modelos|modelos)\b/.test(q)) {
      return "**Diferencia entre ambos modelos:**\n" +
        "- **1. Modelo Skogestad (Seco, IFAC 2026):** Asume `1000 W` fijos de calor sensible por vaca (`80 vacas`). Solo integra 2 estados: temperatura interior `T` y concentración de `CO₂`. No modela humedad ni nebulización.\n" +
        "- **2. Modelo CIGR Acoplado (CIGR 2002 + ASHRAE):** Divide el calor metabólico (`HPU`) en **calor sensible** `Φ_s` y **calor latente** `Φ_lat` con entalpía dinámica `h_fg(T) = (2501 − 2.361·T) kJ/kg`. Añade balance de humedad absoluta `w`, índice `THI`, caída de producción de leche (`Y₁`) y enfriamiento evaporativo `u₃` limitado por `CC4` (`RH ≤ 78%`).";
    }

    if (/\b(coste|costo|energi|euro|ahorro|tarifa|dinero|kwh|estandar)\b/.test(q)) {
      if (p && p.energia) {
        var e = p.energia;
        return "**Análisis energético del escenario actual (" + st.scenarioLabel + "):**\n" +
          "- **Control ARC:** `" + e.arc_kWh + " kWh` → **" + e.arc_eur + " €** (tarifa `" + e.tarifaEurKwh + " €/kWh`).\n" +
          "- **Control Estándar (sin ARC):** `" + e.std_kWh + " kWh` → **" + e.std_eur + " €**.\n" +
          "- **Ahorro del ARC:** **" + e.ahorro_kWh + " kWh (" + e.ahorro_eur + " €, un " + e.ahorro_pct + "%)**.\n" +
          "El ahorro procede de la ley cúbica del ventilador (`P_vent ∝ u₁³`) y de reducir la ventilación en frío (`TC3`/`TC2`) antes de encender el calefactor de `50 kW` (`TC` a `4 °C`).";
      }
    }

    if (/\b(arc|lazo|lazos|selector|min|max|tc1|tc2|tc3|tc4|cc1|cc2|cc4|pi|controlador|antiwindup)\b/.test(q)) {
      var loopInfo = "";
      if (p && p.activeLoopsPct) {
        var topLoops = Object.keys(p.activeLoopsPct)
          .sort(function (a, b) { return p.activeLoopsPct[b] - p.activeLoopsPct[a]; })
          .map(function (k) { return "`" + k + "` (" + p.activeLoopsPct[k] + "%)"; })
          .join(", ");
        loopInfo = "\n- **Lazos dominantes en esta simulación:** " + topLoops + ".";
      }
      return "**Arquitectura ARC (Control Regulatorio Avanzado):**\n" +
        "- **Ventilación `u₁` (selectores en cascada):** parte de reposo `50%`, recortado por `TC3` (`5 °C`), elevado por `CC2` (`1000 ppm`), recortado por seguridad térmica `TC2` (`0 °C`), elevado por seguridad vital `CC1` (`3000 ppm`) y por calor `TC1` (`20 °C`). Todos con seguimiento *anti-windup* (`(u − v)/Ti`).\n" +
        "- **Calefacción `u₂`:** PI `TC` con consigna `4 °C` (evita solaparse con `TC3` a `5 °C`).\n" +
        "- **Nebulización `u₃` (solo CIGR):** selector `min(TC4, CC4)` — enfría por encima de `22 °C` (`TC4`), pero recorta si la humedad supera `78%` (`CC4`)." + loopInfo;
    }

    if (/\b(thi|leche|estres|humedad|psicrometr|nebuliz|u3|h_fg|latente)\b/.test(q)) {
      var extra = p && p.milk_kgd
        ? "\n- **En esta simulación:** HR `" + p.RH_pct.min + "–" + p.RH_pct.max + "%`, THI actual **" + p.THI.current + "** (máx **" + p.THI.max + "**), leche mínima **" + p.milk_kgd.min + " kg/día** y `u₃` máx **" + p.u3_pct.max + "%**."
        : "\n- **THI estimado actual:** **" + (p && p.THI ? p.THI.current : "—") + "** (con HR ref 60% en Skogestad). Puedes decirme **\"pon modelo CIGR y abre psicrometría\"** para ver el balance húmedo completo.";
      return "**Psicrometría, THI y producción de leche (CIGR 2002):**\n" +
        "- El índice `THI` combina `T` y `RH`: por encima de **`72`** comienza la caída de producción (`Y₁ = 25 − 0.5·max(0, THI − 72)` kg/día por vaca).\n" +
        "- La nebulización `u₃` (hasta `0.0612 kg/s`) enfría el aire absorbiendo `m_neb · h_fg(T)`, pero eleva la humedad; por eso `CC4` la limita al **`78% HR`**." + extra;
    }

    if (/\b(co2|ppm|calidad|ventilador|u1)\b/.test(q)) {
      var cInfo = p ? " En la simulación actual oscila entre **" + p.CO2_ppm.min + "** y **" + p.CO2_ppm.max + " ppm** (con `u₁` media del **" + p.u1_pct.avg + "%**)." : "";
      return "**Calidad del aire (`CO₂`) y ventilación (`u₁`):**\n" +
        "- Exterior `c_out = 420 ppm`; caudal `q` entre `0.1` y `15.0 m³/s`.\n" +
        "- Consigna de confort: **`1000 ppm`** (`CC2`). Límite de seguridad vital: **`3000 ppm`** (`CC1`, que tiene prioridad sobre el frío `TC2`)." + cInfo;
    }

    if (/\b(parametro|vaca|vacas|volumen|establo|ua|presion|patm|datos)\b/.test(q)) {
      return "**Parámetros físicos del establo (`brain.js`):**\n" +
        "- Volumen `V = 3000 m³`, `80 vacas` de `650 kg`, producción nominal `25 kg/día`.\n" +
        "- Pérdidas por envolvente `UA = 2000 W/K`, presión atmosférica `Patm = 89.5 kPa` (altitud tipo Molina de Aragón).\n" +
        "- Actuadores: ventilación `0.1–15.0 m³/s` (`3 kW` máx), calefactor `50 kW` máx, nebulización `0.0612 kg/s` (`1.5 kW` máx).";
    }

    if (/\b(matlab|\.mat|exportar|3d|gemelo|zoom)\b/.test(q)) {
      return "**Uso del simulador:**\n" +
        "- **Exportar a MATLAB:** pulsa el botón `.mat` en la cabecera de cualquier gráfica para descargar un archivo MATLAB Level 5 con todas las series.\n" +
        "- **Zoom:** arrastra con el ratón sobre una gráfica o usa la rueda; doble clic restaura la vista.\n" +
        "- **Gemelo 3D:** usa los controles inferiores de reproducción y cámaras para sincronizar el establo 3D con la simulación.";
    }

    return "Puedo ayudarte con **este simulador de TFG** incluso sin conexión a IA externa:\n" +
      "- Pregúntame por el **resumen actual**, **coste energético**, **Skogestad vs. CIGR**, **lazos ARC (`TC1`–`CC4`)**, **THI/leche** o **parámetros del establo**.\n" +
      "- O pídeme acciones directas como: *\"pon verano y abre psicrometría\"*, *\"superpón ambos modelos\"* o *\"abre coste energético\"*.";
  }

  // ==========================================================================
  // LLAMADA AL CLOUDFLARE WORKER (GEMINI FREE TIER) + FALLBACK AUTOMATICO
  // ==========================================================================
  function askAssistant(userText) {
    var simState = getSimState();
    var url = (CHATBOT_CONFIG.workerUrl || "").trim();

    if (!url) {
      lastMode = "local";
      return Promise.resolve({ reply: answerLocally(userText), mode: "local" });
    }

    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, CHATBOT_CONFIG.timeoutMs) : null;

    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller ? controller.signal : undefined,
      body: JSON.stringify({
        message: userText,
        history: history.slice(-CHATBOT_CONFIG.maxHistory),
        simState: simState,
      }),
    })
      .then(function (res) {
        if (timer) { clearTimeout(timer); }
        if (!res.ok) {
          return res.json().catch(function () { return {}; }).then(function (errData) {
            throw new Error(errData.error || ("HTTP " + res.status));
          });
        }
        return res.json();
      })
      .then(function (data) {
        if (!data || !data.reply) { throw new Error("Respuesta vacía"); }
        var parsed = extractActionTag(data.reply);
        if (parsed.action) { applyActions(parsed.action); }
        lastMode = "ia";
        return { reply: parsed.text || "Acción aplicada en el simulador.", mode: "ia" };
      })
      .catch(function (err) {
        if (timer) { clearTimeout(timer); }
        lastMode = "fallback";
        var reason = (err && err.message && /429|limite|cuota/i.test(err.message))
          ? "*(Límite diario de IA alcanzado — respondiendo en modo local)*\n\n"
          : "*(Servicio IA no disponible ahora — respondiendo en modo local)*\n\n";
        return { reply: reason + answerLocally(userText), mode: "fallback" };
      });
  }

  // ==========================================================================
  // INTERFAZ FLOTANTE (DOM)
  // ==========================================================================
  function mountUI() {
    if (document.getElementById("tfgChatRoot")) { return; }

    var root = document.createElement("div");
    root.id = "tfgChatRoot";
    root.className = "tfg-chat-root";
    root.innerHTML =
      '<button type="button" id="tfgChatFab" class="tfg-chat-fab" aria-expanded="false" aria-controls="tfgChatPanel" title="Hablar con vaqIA — Asistente del Simulador TFG">' +
        '<span class="vaqia-avatar vaqia-fab-avatar" aria-hidden="true">' +
          '<img src="vaqia_off.jpg" alt="" class="vaqia-img vaqia-off" />' +
          '<img src="vaqia_on.jpg" alt="" class="vaqia-img vaqia-on" />' +
          '<span class="vaqia-ring"></span>' +
        '</span>' +
        '<span class="vaqia-fab-tag">vaq<strong>IA</strong></span>' +
      '</button>' +
      '<section id="tfgChatPanel" class="tfg-chat-panel hidden" role="dialog" aria-label="vaqIA — Asistente del Simulador Climático">' +
        '<header class="tfg-chat-header">' +
          '<div class="tfg-chat-title-wrap">' +
            '<span id="tfgChatHeadAvatar" class="vaqia-avatar vaqia-head-avatar is-active" aria-hidden="true">' +
              '<img src="vaqia_off.jpg" alt="" class="vaqia-img vaqia-off" />' +
              '<img src="vaqia_on.jpg" alt="" class="vaqia-img vaqia-on" />' +
            '</span>' +
            '<div>' +
              '<strong class="tfg-chat-brand">vaq<span>IA</span> · Asistente TFG</strong>' +
              '<span id="tfgChatBadge" class="tfg-chat-badge"></span>' +
            '</div>' +
          '</div>' +
          '<div class="tfg-chat-hbtns">' +
            '<button type="button" id="tfgChatClear" class="tfg-chat-hbtn" title="Reiniciar conversación">↺</button>' +
            '<button type="button" id="tfgChatClose" class="tfg-chat-hbtn" aria-label="Cerrar asistente">×</button>' +
          '</div>' +
        '</header>' +
        '<div id="tfgChatMessages" class="tfg-chat-messages" aria-live="polite"></div>' +
        '<div id="tfgChatChips" class="tfg-chat-chips">' +
          '<button type="button" class="tfg-chat-chip" data-q="Hazme un resumen de la simulación actual">Resumen actual</button>' +
          '<button type="button" class="tfg-chat-chip" data-q="¿Qué diferencia hay entre Skogestad y CIGR?">Skogestad vs CIGR</button>' +
          '<button type="button" class="tfg-chat-chip" data-q="¿Cuánto ahorra el control ARC en este escenario?">Ahorro ARC</button>' +
          '<button type="button" class="tfg-chat-chip" data-q="Pon verano típico, modelo CIGR y abre psicrometría">Verano + THI</button>' +
        '</div>' +
        '<form id="tfgChatForm" class="tfg-chat-form" autocomplete="off">' +
          '<input id="tfgChatInput" class="tfg-chat-input" type="text" maxlength="' + CHATBOT_CONFIG.maxInputChars + '" placeholder="Pregúntale a vaqIA sobre el TFG o las gráficas..." aria-label="Escribe tu pregunta" />' +
          '<button type="submit" id="tfgChatSend" class="tfg-chat-send" aria-label="Enviar">Enviar</button>' +
        '</form>' +
      '</section>';

    document.body.appendChild(root);

    var fab = document.getElementById("tfgChatFab");
    var headAvatar = document.getElementById("tfgChatHeadAvatar");
    var panel = document.getElementById("tfgChatPanel");
    var badge = document.getElementById("tfgChatBadge");
    var msgs = document.getElementById("tfgChatMessages");
    var form = document.getElementById("tfgChatForm");
    var input = document.getElementById("tfgChatInput");
    var sendBtn = document.getElementById("tfgChatSend");

    function updateBadge(mode) {
      if (mode === "ia") {
        badge.textContent = "IA Gemini";
        badge.className = "tfg-chat-badge is-ia";
        badge.title = "Conectado a Gemini (capa gratuita)";
      } else if (mode === "fallback") {
        badge.textContent = "Respaldo Local";
        badge.className = "tfg-chat-badge is-local";
        badge.title = "Modo local automático (sin coste)";
      } else {
        badge.textContent = "Modo Local";
        badge.className = "tfg-chat-badge is-local";
        badge.title = "Funcionando 100% en local (añade workerUrl en chatbot.js para activar IA)";
      }
    }

    function appendMsg(role, text) {
      var div = document.createElement("div");
      div.className = "tfg-chat-msg is-" + role;
      div.innerHTML = role === "user" ? escapeHtml(text) : renderMarkdown(text);
      msgs.appendChild(div);
      msgs.scrollTop = msgs.scrollHeight;
      return div;
    }

    function addWelcome() {
      msgs.innerHTML = "";
      history = [];
      appendMsg("bot", "Hola, soy **vaqIA**, el asistente de este **Simulador Climático de Establo**.\nPuedo explicarte con rigor los modelos **Skogestad / CIGR**, analizar los datos en vivo de tus gráficas o cambiar escenarios y abrir ventanas por ti.");
    }

    function setOpen(open) {
      panel.classList.toggle("hidden", !open);
      fab.setAttribute("aria-expanded", open ? "true" : "false");
      fab.classList.toggle("is-open", open);
      if (open) {
        fab.classList.remove("is-burst");
        void fab.offsetWidth;
        fab.classList.add("is-burst");
        input.focus();
      } else {
        fab.classList.remove("is-burst");
      }
    }

    function setThinking(thinking) {
      fab.classList.toggle("is-thinking", thinking);
      if (headAvatar) { headAvatar.classList.toggle("is-thinking", thinking); }
    }

    function handleSend(text) {
      var clean = String(text || "").trim().slice(0, CHATBOT_CONFIG.maxInputChars);
      if (!clean || isSending) { return; }
      isSending = true;
      sendBtn.disabled = true;
      setThinking(true);
      input.value = "";

      appendMsg("user", clean);
      var typing = document.createElement("div");
      typing.className = "tfg-chat-msg is-bot is-typing";
      typing.textContent = "vaqIA está analizando la simulación…";
      msgs.appendChild(typing);
      msgs.scrollTop = msgs.scrollHeight;

      askAssistant(clean).then(function (res) {
        if (typing.parentNode) { typing.parentNode.removeChild(typing); }
        updateBadge(res.mode);
        appendMsg("bot", res.reply);
        history.push({ role: "user", text: clean });
        history.push({ role: "model", text: res.reply });
        if (history.length > CHATBOT_CONFIG.maxHistory * 2) {
          history = history.slice(-CHATBOT_CONFIG.maxHistory * 2);
        }
      }).finally(function () {
        isSending = false;
        sendBtn.disabled = false;
        setThinking(false);
        input.focus();
      });
    }

    fab.addEventListener("click", function () { setOpen(panel.classList.contains("hidden")); });
    document.getElementById("tfgChatClose").addEventListener("click", function () { setOpen(false); });
    document.getElementById("tfgChatClear").addEventListener("click", addWelcome);
    form.addEventListener("submit", function (e) { e.preventDefault(); handleSend(input.value); });

    document.querySelectorAll(".tfg-chat-chip").forEach(function (btn) {
      btn.addEventListener("click", function () { handleSend(this.dataset.q); });
    });

    window.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !panel.classList.contains("hidden")) { setOpen(false); }
    });

    updateBadge(lastMode);
    addWelcome();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountUI);
  } else {
    mountUI();
  }
})();
