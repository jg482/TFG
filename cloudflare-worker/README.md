# Guía Paso a Paso Detallada — Cloudflare Worker + Gemini Free Tier (Sin Tarjeta)

Esta guía te lleva clic a clic por las pantallas actuales en español de **Google AI Studio**, **Google Cloud** y **Cloudflare** para dejar el chatbot 100% operativo, blindado, trazable y con coste **0 € garantizado** (incluso si dejas la web a la universidad).

---

## FASE 1: Crear y blindar la API Key gratuita en Google (sin tarjeta)

1. Abre [aistudio.google.com](https://aistudio.google.com) e inicia sesión con tu cuenta de Google.
2. En el menú lateral izquierdo, pulsa **Get API key** (Obtener clave de API).
3. Pulsa el botón **Create API key** → elige **Create API key in new project** (Crear clave en un proyecto nuevo).
   * **Importante:** **NO** pulses en *Set up billing* ni vincules tarjeta a ese proyecto. Comprueba en la columna *Plan* que aparece como **Free of charge / Free tier**. Así es imposible que exista ningún cargo económico jamás.
4. Copia la clave generada (empieza por `AIza...`) y guárdala temporalmente en el portapapeles.
5. **Restringir la clave por seguridad (muy recomendado):**
   * Abre [console.cloud.google.com/apis/credentials](https://console.cloud.google.com/apis/credentials).
   * Arriba a la izquierda (junto al logo de Google Cloud), selecciona el proyecto nuevo que acaba de crear AI Studio.
   * En la tabla **Claves de API**, haz clic sobre el nombre de tu clave.
   * Baja hasta **Restricciones de API**, marca **Restringir clave**, abre el desplegable, marca **únicamente `Generative Language API`** y pulsa **Guardar**.

---

## FASE 2: Crear el Worker en Cloudflare (interfaz en español)

1. En [dash.cloudflare.com](https://dash.cloudflare.com), ve al menú izquierdo: **Cómputo → Workers y Pages**.
2. Pulsa el botón azul **Crear aplicación** (arriba a la derecha).
3. En la pantalla siguiente **NO conectes GitHub ni ningún repositorio**:
   * Asegúrate de estar en la pestaña **Workers** y pulsa en **Empezar con Hello World!** (o *Comenzar con Hello World!*).
4. En **Nombre**, escribe `tfg-establo-chat` y pulsa **Implementar** (abajo a la derecha).
   * Tu dirección pública quedará creada como: `https://tfg-establo-chat.jgc482.workers.dev`
5. En la pantalla de confirmación, pulsa el botón **Editar código** (arriba a la derecha).
6. En el editor web que se abre:
   * Selecciona todo el código de ejemplo que viene en `worker.js` (`Ctrl + A`) y bórralo.
   * Abre tu archivo local `cloudflare-worker/worker.js`, cópialo entero y pégalo en el editor de Cloudflare.
   * Pulsa el botón azul **Implementar** (arriba a la derecha) y luego vuelve atrás con la flecha superior izquierda (`tfg-establo-chat`).

---

## FASE 3: Guardar tu API Key secreta y el límite diario (KV)

Dentro de la página de tu Worker `tfg-establo-chat`:

### 3.1. Guardar `GEMINI_API_KEY` cifrada
1. Entra en la pestaña superior **Configuración** → sección **Variables y secretos** → pulsa **Añadir**.
2. En **Tipo**, elige **Secreto** (*Secret*, no texto plano).
3. En **Nombre de la variable**, escribe exactamente:
   ```
   GEMINI_API_KEY
   ```
4. En **Valor**, pega tu clave `AIza...` de Google AI Studio y pulsa **Implementar / Guardar**.

*(Variables opcionales que puedes añadir ahí mismo como tipo **Texto** si algún día las necesitas):*
* `GEMINI_MODEL`: por defecto usa `gemini-2.5-flash`. Si quieres otro modelo gratuito de AI Studio, pon aquí su ID.
* `ALLOWED_ORIGINS`: por defecto permite `https://jg482.github.io`. Si la universidad aloja la web en otro dominio (ej. `https://ual.es`), pon `https://jg482.github.io,https://ual.es`.
* `DAILY_IP_LIMIT`: consultas máximas al día por visitante (por defecto `20`).
* `DAILY_GLOBAL_LIMIT`: consultas máximas al día entre todos los visitantes (por defecto `200`).

### 3.2. Crear el almacén KV gratuito para el límite diario (Rate Limit)
1. En el menú lateral izquierdo de Cloudflare, busca **Almacenamiento y bases de datos** (o *Storage & Databases*) → **KV**.
2. Pulsa **Crear un espacio de nombres (Create a namespace)**, llámalo `CHAT_LIMITS` y pulsa **Añadir**.
3. Regresa a **Cómputo → Workers y Pages → `tfg-establo-chat` → Configuración → Enlaces (Bindings)** → pulsa **Añadir**.
4. Selecciona **Espacio de nombres KV (KV Namespace)**:
   * **Nombre de la variable:** `CHAT_LIMITS` *(exactamente en mayúsculas)*
   * **Espacio de nombres KV:** selecciona `CHAT_LIMITS`
   * Pulsa **Implementar / Guardar**.

---

## FASE 4: Activar la Trazabilidad (ver consultas, tokens e IPs anonimizadas)

1. Dentro de tu Worker `tfg-establo-chat`, entra en **Configuración → Observabilidad (Observability)** y activa **Registros de Workers (Workers Logs)** (tiene 200.000 eventos/día gratis).
2. Cada vez que alguien pregunte algo en tu web, podrás ir a la pestaña **Registros (Logs) / Observabilidad** y verás un evento JSON con:
   * `event`: `"chat_ok"`, `"rate_limited"`, `"blocked_origin"` o `"gemini_error"`.
   * `ipHash`: identificador anónimo SHA-256 del visitante (cumple RGPD y permite detectar si una misma persona spamea).
   * `scenario`, `model`, `latencyMs`.
   * `promptTokens`, `outputTokens`, `thinkingTokens` y `totalTokens`.
   * `ipUsed` y `globalUsed` (cuántas consultas lleva hoy esa IP y la web entera).

---

## FASE 5: Conectar el Worker con tu página web

1. Abre `chatbot.js` en tu carpeta `TFG/TFG/`.
2. En la línea 8, pega la URL de tu Worker:
   ```js
   workerUrl: "https://tfg-establo-chat.jgc482.workers.dev",
   ```
3. Haz `git add`, `git commit` y `git push` a GitHub. En cuanto abras `https://jg482.github.io/TFG/`, la etiqueta superior del chat cambiará automáticamente a **`IA Gemini`**.
