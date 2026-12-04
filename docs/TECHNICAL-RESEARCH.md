# Investigación Técnica y Evaluación de Dependencias (Fase 0)

Fecha de evaluación: 2026-12-03.

## 1. Referentes funcionales y open source analizados

### Referentes comerciales (análisis funcional)
- **CapCut / Instagram Edits / Clipchamp / Adobe Express / 123apps / Canva Video / VEED:**
  - *Buenas prácticas adoptadas:* acceso directo a herramientas independientes (123apps), importación inmediata sin crear proyectos, presets de calidad entendibles en lugar de jerga técnica (CRF/GOP), barra de navegación móvil inferior con controles táctiles grandes.
  - *Fricciones evitadas:* muros de registro obligatorio, marcas de agua, subidas lentas a la nube, editores multipista forzados para tareas de 1 paso.

### Referentes open source
- **Mediabunny (`Vanilagy/mediabunny`):** toolkit multimedia en TypeScript puro con cero dependencias de runtime, basado en WebCodecs. Licencia **MPL-2.0**. Seleccionado como motor principal.
- **LosslessCut (`mifi/lossless-cut`):** referencia clave en corte sin pérdida alineado a keyframes y advertencia transparente al usuario sobre precisión vs velocidad.
- **FreeCut (`walterlow/freecut`), OpenReel Video (`Augani/openreel-video`), BrainCut (`swimmingbrain/braincut`), Cutline (`Aepzie/cutline`):** demuestran la viabilidad real de edición local en navegador mediante WebCodecs + Canvas/WebGPU sin backend ni `SharedArrayBuffer`.
- **FFmpeg.wasm (`ffmpegwasm/ffmpeg.wasm`):** su variante multihilo exige cabeceras `COOP`/`COEP` (`SharedArrayBuffer`), incompatibles con GitHub Pages puro sin Service Worker proxy. Se difiere como alternativa bajo demanda únicamente si una fase posterior requiere códecs no cubiertos por WebCodecs.

## 2. Matriz de evaluación de dependencias

| Tecnología | Versión verificada | Licencia | Compatibilidad GitHub Pages | Decisión | Justificación |
|---|---:|---|---|---|---|
| **Angular** | `22.2.4` | MIT | Total | **Adoptada** | Base del ecosistema, Signals, standalone y lazy loading. |
| **@osmanjimenez/atralume** | `0.2.5` | MIT | Total | **Adoptada** | Sistema de diseño oficial con tokens light/dark y accesibilidad. |
| **mediabunny** | `1.66.5` | MPL-2.0 | Total (sin COOP/COEP) | **Adoptada** | Demux, mux, stream copy, WebCodecs transcode, `CanvasSink`, `AudioBufferSource`, `composable`. |
| **WebCodecs API** | Nativa | Estándar W3C | Total | **Adoptada** | Codificación/decodificación acelerada por hardware vía Mediabunny. |
| **Web Audio API / OfflineAudioContext** | Nativa | Estándar W3C | Total | **Adoptada** | Mezcla musical offline con volúmenes independientes, offsets exactos y fundidos. |
| **wavesurfer.js** | `8.1.1` | BSD-3-Clause | Total | **Adoptada (lazy en `/music`)** | Visualización de forma de onda y selección visual de regiones musicales. |
| **@zip.js/zip.js** | `2.25.1` | BSD-3-Clause | Total | **Adoptada** | Empaquetado ZIP por streams con `level: 0` (sin recomprimir vídeos). |
| **dexie** | `4.4.7` | Apache-2.0 | Total | **Adoptada** | Base preparada para persistencia local opcional de sesiones y automatizaciones (Fase 2–3). |
| **fast-check** | `4.11.0` | MIT | Dev-only | **Adoptada (dev)** | Pruebas basadas en propiedades para algoritmos de división aleatoria. |
| **@playwright/test** | `1.58.2` | Apache-2.0 | Dev-only | **Adoptada (dev)** | Pruebas E2E en navegadores reales (Desktop Chrome + Pixel 7 Mobile). |
| **FFmpeg.wasm** | — | MIT / LGPL / GPL | Limitada (sin multihilo en GH Pages) | **Diferida** | Innecesaria para Fase 1; pesada (~30 MB). Solo se evaluará bajo demanda si se requiere un formato exótico. |
| **PixiJS** | — | MIT | Total | **Descartada por ahora** | Canvas 2D nativo cubre encuadre y fondo desenfocado sin peso extra en el bundle. |
| **Essentia.js** | — | AGPL-3.0 | — | **Descartada** | Licencia copyleft AGPL-3.0 incompatible con la distribución MIT del proyecto. |
| **Comlink** | — | Apache-2.0 | Total | **Diferida** | Se incorporará solo si los Workers dedicados en Fase 3–4 requieren RPC compleja. |
