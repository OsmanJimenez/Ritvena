# Auditoría Multimedia, Causa Raíz (CapCut) y Compatibilidad Universal

Fecha de auditoría: 2026-12-04 · Motor evaluado: `mediabunny@1.66.5` (WebCodecs nativo).

---

## 1. Análisis de causa raíz del incidente en CapCut

### Síntoma reportado
Los vídeos exportados por Ritvena se reproducían correctamente en reproductores estándar, pero al importarlos en **CapCut** presentaban congelamientos iniciales, reproducción entrecortada o dificultades al desplazarse por la línea de tiempo.

### Hallazgos confirmados en el pipeline anterior

| # | Hallazgo | Archivo original | Clasificación | Impacto en CapCut / NLEs |
|---|---|---|---|---|
| 1 | El modo por defecto en corte/división era `fast-keyframe` (`copy: {}`), lo que genera **MP4 Edit Lists (`elst`) con timestamps iniciales negativos** para ocultar fotogramas de pre-roll previos al punto de corte. | `export-planner.ts`, `mediabunny.engine.ts`, `workspace-state.service.ts` | **Error confirmado** | CapCut y varios editores móviles/escritorio ignoran o interpretan mal los offsets `elst`, mostrando fotogramas congelados al inicio del clip o desfase A/V. |
| 2 | `keyFrameInterval` no se configuraba en las rutas de recodificación (`trim`, `merge`, `resize`, `music`), dejando el valor por defecto de Mediabunny en **5 segundos**. | `mediabunny.engine.ts` | **Riesgo confirmado** | GOPs largos (5 s) obligan al decodificador de CapCut a decodificar decenas de fotogramas previos al hacer scrubbing, provocando tirones. |
| 3 | `isVariableFrameRate` estaba fijo en `false`; nunca se invocaba `videoTrack.computeFrameRateMetrics()`. | `mediabunny.engine.ts` | **Error confirmado** | Grabaciones móviles (Samsung, iPhone, grabaciones de pantalla) con **VFR** pasaban sin normalización a **CFR**, causa conocida de congelamientos en CapCut. |
| 4 | `mergeVideos()` no forzaba keyframe al inicio de cada clip unido y usaba códecs fijos sin negociación. | `mediabunny.engine.ts` | **Riesgo identificado** | Posibles saltos o pantallas congeladas en las uniones entre clips. |
| 5 | Ausencia de validación post-exportación y de recuperación acotada ante errores de `stream-copy` (p. ej. Mediabunny #511 / #602). | `mediabunny.engine.ts` | **Riesgo confirmado** | Un archivo truncado o con error de GOP podía fallar sin fallback automático o entregarse sin comprobar estructura/keyframe inicial. |

---

## 2. Investigación de incidencias conocidas en Mediabunny

| Issue | Tema | Aplicabilidad en Ritvena (`1.66.5`) | Mitigación aplicada |
|---|---|---|---|
| **#511** | Error de validación de timestamps GOP al recortar H.264 con stream copy. | Aplicable en modo `Conservar original`. | Recuperación automática acotada (1 reintento) hacia recodificación segura WebCodecs (`Máxima compatibilidad`). |
| **#602** | Corrupción de MP4 ante cambios de configuración AVC en un keyframe. | Aplicable en vídeos con cambios de parámetros SPS/PPS. | Validación estructural post-exportación (Nivel 1 y 2) + fallback a recodificación homogénea. |
| **#444** | Compensación de *encoder delay* / priming AAC en MP4. | Gestionado por Mediabunny internamente; no se aplican desfases fijos manuales de 1024 muestras para evitar doble compensación. | Audio normalizado a 48 kHz sin compensaciones duplicadas. |
| **#149** | Recorte sin recodificación y comportamiento de edit lists (`elst`). | Causa principal del incidente en CapCut al usar `copy: {}` como predeterminado. | Perfil **«Máxima compatibilidad»** como predeterminado (MP4 convencional sin `elst`, GOP 2 s, CFR); **«Conservar original»** disponible explícitamente para stream copy. |

---

## 3. Perfiles de exportación centralizados

| Perfil | Objetivo | Contenedor | Vídeo / GOP | FPS | Stream copy |
|---|---|---|---|---|---|
| **Máxima compatibilidad** *(predeterminado)* | Edición posterior en CapCut, Instagram Edits y NLEs. | MP4 convencional (`fastStart: 'in-memory'`, nunca fragmentado) | H.264/AVC negociado dinámicamente, **keyframes cada 2 s** | Normaliza VFR → CFR preservando NTSC fraccionarios (`23.976`, `29.97`, `59.94`) | Desactivado en corte/división para eliminar `elst` de pre-roll; preservado en música cuando el vídeo es CFR compatible |
| **Conservar original** | Máxima velocidad y fidelidad exacta sin pérdida generacional. | MP4 convencional | Paquetes originales | Originales | Activado con fallback automático (1 intento) si falla GOP o validación |
| **Alta calidad** | Recodificación de alta fidelidad visual. | MP4 / WebM | Bitrate alto, keyframes cada 2 s | Originales / CFR si VFR | Recodificación completa |

---

## 4. Matriz de interoperabilidad

> Se distingue explícitamente lo **validado automáticamente** de lo **pendiente de prueba manual en dispositivo físico**.

| Aplicación / Entorno | Plataforma | Estado | Evidencia / Observaciones |
|---|---|---|---|
| **Chromium (WebCodecs + HTML5 video)** | Windows / Linux | **Validado automáticamente** | Pruebas Playwright Desktop + Mobile Pixel 7 y validación Mediabunny Niveles 1–2. |
| **Empaquetado ZIP (`@zip.js/zip.js`, level 0)** | Multiplataforma | **Validado automáticamente** | Prueba unitaria con comparación exacta SHA-256 byte a byte antes y después de extraer. |
| **CapCut** | Android / Windows / macOS | **Corregido — pendiente validación manual con clip real del usuario** | Eliminados `elst` de pre-roll, normalización VFR→CFR, GOP 2 s y `fastStart: 'in-memory'`. |
| **Instagram Edits / TikTok** | Android / iOS | **Pendiente validación manual** | Perfil MP4 convencional + H.264 + AAC 48 kHz + `fastStart`. |
| **DaVinci Resolve / Premiere / Clipchamp** | Escritorio | **Pendiente validación manual** | Beneficiados por CFR + keyframes cada 2 s + MP4 convencional no fragmentado. |
| **VLC / Galería nativa Android / QuickTime** | Escritorio y móvil | **Pendiente validación manual** | `fastStart: 'in-memory'` ubica el átomo `moov` al inicio para reproducción inmediata. |
