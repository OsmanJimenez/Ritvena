# Despliegue en GitHub Pages y PWA (Android + Escritorio)

## 1. Configuración de despliegue

- **URL canónica actual:** `https://osmanjimenez.github.io/Ritvena/` (`npm run build:pages` con `--base-href=/Ritvena/`).
- **Soporte preparado para origen independiente:** `npm run build:domain` (`--base-href=/`) para probar o migrar a `https://ritvena.osmanjimenez.dev/` (previa autorización y configuración DNS/CNAME).
- **100 % estático:** sin backend, sin proxies, sin cabeceras `COOP`/`COEP`.
- **Rutas compatibles:** `withHashLocation()` en Angular Router evita errores 404 al recargar rutas en GitHub Pages.
- **Service Worker (`@angular/service-worker`):**
  - `ngsw-config.json` precachea únicamente el shell esencial (`index.html`, `pwa-capture.js`, `main-*.js`, `styles-*.css`, `manifest.webmanifest`, `/icons/**`).
  - Los módulos multimedia diferidos (`/chunk-*.js`) se cachean bajo demanda (`installMode: "lazy"`).
  - Ningún vídeo o audio del usuario se guarda en Cache Storage.

---

## 2. Diagnóstico forense en Android (Chromium 158) y causa raíz

### Evidencia recogida en dispositivo físico Android (Chromium 158)
- `standalone: false`, `webInstallApi: false`, `hasCapturedPrompt: false`, `pluginAvailable: false`.
- `Service Worker: activated`, `controller: true` (coexisten Service Workers de Ritvena y Trazena bajo el mismo origen `osmanjimenez.github.io` con scopes independientes).
- Evento: `pwa-install-fail-event` — `App install failed (Chromium/Android only)`.

### Causa raíz confirmada en `@khmyznikov/pwa-install@0.7.0`
1. **Error del plugin al invocar `install()` sin `beforeinstallprompt`:** al inspeccionar el código real de `@khmyznikov/pwa-install@0.7.0`, cuando `navigator.install` no existe y `window.defferedPromptEvent` es `null` (`hasCapturedPrompt: false`), `install()` emite `pwa-install-fail-event` con `errorName: "NotSupportedError"` y `errorMessage: "No compatible install prompt is available for this app."`.
2. **Dos posibles razones de `hasCapturedPrompt: false` en Android Chrome:**
   - **Captura tardía (corregida):** antes `beforeinstallprompt` se registraba en `provideAppInitializer` (después de descargar y arrancar el bundle Angular de ~541 kB). Ahora [pwa-capture.js](file:///c:/Users/osman/OneDrive/Documentos/Projectos/Ritvena/public/pwa-capture.js) se carga síncronamente en `<head>` (cumpliendo la CSP `script-src 'self'`) y captura el evento antes del bootstrap de Angular, transfiriéndolo a `PwaInstallService` y a `<pwa-install>.externalPromptEvent`.
   - **Conflicto de origen compartido en GitHub Pages (hipótesis externa — Chromium Issue #572287931):** `osmanjimenez.github.io` aloja varias PWA en subrutas (`/Ritvena/`, `/Trazena/`, `/Markora/`). Además, la primera visita previa a `331228a` tuvo `"id": "./"` (que resolvía al origen raíz `https://osmanjimenez.github.io/`). En Chrome Android esto puede suprimir `beforeinstallprompt` o bloquear la generación de WebAPK incluso con el manifiesto corregido.

### Correcciones aplicadas
- **Captura pre-bootstrap** en `public/pwa-capture.js` sin listeners duplicados.
- **Diagnóstico local completo** en `PwaInstallService.getDiagnosticReportJson()`: registra `lifecycleState`, `capturedBeforeAngular`, tiempos exactos (`preBootstrapListener`, `promptCaptured`, `angularInit`, `pluginMounted`), `lastFailure` completo (`backend`, `errorName`, `errorMessage`, `fallbackAvailable`), versión del build/plugin, manifiesto efectivo y registros SW.
- **Flujo honesto sin fallos falsos:** si el navegador proporciona `beforeinstallprompt` o Web Install API, abre `<pwa-install>` para instalación directa; si no, muestra instrucciones específicas para el navegador (Chrome Android / Samsung Internet / Edge / Firefox / Safari) y el botón **«Copiar diagnóstico»**.

---

## 3. Recomendación fundamentada: subruta vs dominio independiente (`ritvena.osmanjimenez.dev`)

- **Recomendación técnica:** si tras desplegar `pwa-capture.js` Chrome Android sigue sin emitir `beforeinstallprompt` o sin generar WebAPK bajo `https://osmanjimenez.github.io/Ritvena/`, **migrar a un origen dedicado (`https://ritvena.osmanjimenez.dev/`)** mediante GitHub Pages + DNS gratuito de Cloudflare es la solución definitiva para eliminar por completo el conflicto de origen compartido (Chromium #572287931) con Trazena y Markora.
- **Impacto de cambiar de origen (no ejecutado sin autorización):**
  - El origen cambia de `osmanjimenez.github.io` a `ritvena.osmanjimenez.dev`.
  - IndexedDB, `localStorage`, OPFS, Cache Storage y Service Workers son independientes por origen (no afecta ni desregistra a Trazena ni Markora; las preferencias locales previas en `osmanjimenez.github.io` no se migran automáticamente).
  - Para activarlo cuando lo autorices: configurar CNAME DNS en Cloudflare hacia `osmanjimenez.github.io`, añadir `public/CNAME` con `ritvena.osmanjimenez.dev`, ajustar `id`/`scope`/`start_url` a `"/"` en `manifest.webmanifest` y usar `npm run build:domain` en `.github/workflows/deploy-pages.yml`.

---

## 4. Procedimiento de validación física en Android

1. Espera a que termine el workflow de GitHub Actions y abre `https://osmanjimenez.github.io/Ritvena/` en Chrome Android.
2. Si existe un acceso directo previo de Ritvena en la pantalla de inicio, elimínalo antes de probar.
3. Pulsa **«Instalar»**:
   - Si aparece el diálogo nativo de `@khmyznikov/pwa-install`, acepta y comprueba en `chrome://webapks` si se generó el WebAPK y si abre en modo `standalone`.
   - Si aparece la guía manual del navegador, pulsa **«Copiar diagnóstico»** y comprueba en el JSON si `capturedBeforeAngular` y `hasCapturedPrompt` son `false` (confirmando supresión de `beforeinstallprompt` por origen compartido en Chromium Android).
4. Para depuración profunda por USB: abre `chrome://inspect/#devices` en escritorio → Application → Manifest / Service Workers / Installability.
