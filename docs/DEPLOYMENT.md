# Despliegue en GitHub Pages y PWA (Android + Escritorio)

## 1. Configuración de despliegue

- **URL canónica publicada:** `https://osmanjimenez.github.io/Ritvena/` (`npm run build:pages` con `--base-href=/Ritvena/`).
- **100 % estático:** no requiere backend, proxies ni cabeceras `COOP`/`COEP`.
- **Rutas compatibles:** `withHashLocation()` en Angular Router evita errores 404 al recargar rutas en GitHub Pages.
- **Service Worker (`@angular/service-worker`):**
  - `ngsw-config.json` precachea únicamente el shell esencial (`index.html`, `main-*.js`, `styles-*.css`, `manifest.webmanifest`, `/icons/**`).
  - Los módulos multimedia diferidos (`/chunk-*.js`) se cachean bajo demanda (`installMode: "lazy"`).
  - Ningún vídeo o audio importado por el usuario se almacena en Cache Storage.
- **Actualizaciones seguras (`PwaInstallService`):**
  - Nunca fuerza recargas durante una exportación o mientras haya vídeos cargados en sesión; ofrece un botón discreto **«Actualizar»** y preserva intactos IndexedDB, OPFS y preferencias.

---

## 2. Diagnóstico PWA Android y causa raíz corregida

### Causas identificadas en la auditoría sobre producción (`https://osmanjimenez.github.io/Ritvena/`)
1. **Colisión de identidad `id` bajo subruta compartida (Chromium Issue #572287931):**
   - El manifiesto anterior declaraba `"id": "./"`. Según la especificación W3C Web App Manifest, `id` se resuelve contra el **origen** (`https://osmanjimenez.github.io/`) y no contra el archivo `manifest.webmanifest`, generando un `id` fuera del `scope` (`/Ritvena/`) y en colisión con otras PWA bajo `osmanjimenez.github.io` (como `/Markora/`).
   - **Corrección:** `"id": "/Ritvena/"`, `"scope": "/Ritvena/"`, `"start_url": "/Ritvena/"` y `"prefer_related_applications": false`.
2. **Icono SVG en `manifest.webmanifest`:**
   - El servidor WebAPK de Chrome para Android requiere iconos raster PNG (`192×192`, `512×512` y `512×512 maskable`). Se eliminó `favicon.svg` del array `icons` del manifiesto (se mantiene en `<link rel="icon">` de `index.html`).
3. **Integración especializada con `@khmyznikov/pwa-install@0.7.0` (MIT, 100 % local vía NPM):**
   - `PwaInstallService` (`provideAppInitializer`) es el único propietario de `beforeinstallprompt` y `appinstalled`, transfiriendo el evento a `<pwa-install>` mediante `externalPromptEvent` (cero listeners duplicados).
   - `PwaInstallComponent` encapsula el Web Component (`CUSTOM_ELEMENTS_SCHEMA` acotado) con `manual-apple="true"`, `manual-chrome="true"`, soporte de `navigator.install()` (Web Install API) y fallback de instrucciones específicas para Chrome Android, Samsung Internet, Edge, Firefox, Safari y navegadores internos.
   - Popover contextual con Atralume («Instala Ritvena» / «Ahora no» / cierre con Escape) visible solo fuera de `standalone` y cuando no hay edición ni exportación activa, más botón discreto permanente «Instalar» en el encabezado y botón «Copiar diagnóstico» ante fallos de instalación.

---

## 3. Matriz de verificación PWA

| Plataforma | Navegador | Estado | Evidencia / Nota |
|---|---|---|---|
| **Chromium (CDP)** | Desktop | **Validado automáticamente** | `Page.getAppManifest` = 0 errores, `Page.getInstallabilityErrors` = `[]`, SW `activated` + `controller: true`, iconos PNG verificados en producción (`200 OK`, `image/png`) y en cabecera binaria IHDR (`192×192`, `512×512`). |
| **Android** | Chrome (WebAPK) | **Pendiente validación física en dispositivo real** | Verificar tras el despliegue en `https://osmanjimenez.github.io/Ritvena/`. Si existía un acceso directo previo de la versión anterior, eliminarlo primero de la pantalla de inicio para que Chrome genere el WebAPK nuevo. |
| **Android** | Samsung Internet / Edge | **Pendiente validación física** | — |
| **iOS** | Safari | **Pendiente validación física** | `apple-touch-icon` (`192×192`) y `apple-mobile-web-app-capable` configurados para «Agregar a pantalla de inicio». |

---

## 4. Pipeline CI/CD

El flujo `.github/workflows/deploy-pages.yml` ejecuta en cada push a `main`:

1. `npm ci`
2. `npm run typecheck`
3. `npm run test` (incluye validación de manifiesto, dimensiones binarias PNG e integridad SHA-256 ZIP)
4. `npm run build:pages`
5. Publicación de `dist/ritvena/browser` en GitHub Pages.
