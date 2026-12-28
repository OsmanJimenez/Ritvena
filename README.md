# Ritvena

> **Simplifica la edición. Automatiza la creación.** — Estudio modular de edición y automatización de vídeo y audio 100 % local en el navegador.

[![Live App](https://img.shields.io/badge/Demo-GitHub%20Pages-F43F5E?logo=githubpages&logoColor=white)](https://osmanjimenez.github.io/Ritvena/)
[![Angular](https://img.shields.io/badge/Angular-22-dd0031?logo=angular)](https://angular.dev/)
[![Engine](https://img.shields.io/badge/Media-WebCodecs%20%2B%20Mediabunny-EC4899)](#herramientas-multimedia)
[![PWA](https://img.shields.io/badge/PWA-Offline%20Ready-5A0FC8?logo=pwa&logoColor=white)](ngsw-config.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](#licencia-y-autor)

**Ritvena** es una aplicación web modular construida con **Angular 22** y **Atralume** que procesa vídeo y audio directamente en tu dispositivo usando **WebCodecs**, **Mediabunny** y **Web Audio API**, sin depender de servidores, sin requerir `FFmpeg.wasm` ni `SharedArrayBuffer` (COOP/COEP) y sin marcas de agua.

---

## Tabla de contenidos

- [Principios fundamentales](#principios-fundamentales)
- [Herramientas multimedia](#herramientas-multimedia)
- [Stack tecnológico](#stack-tecnológico)
- [Inicio rápido](#inicio-rápido)
- [Scripts disponibles](#scripts-disponibles)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Documentación técnica](#documentación-técnica)
- [Licencia y autor](#licencia-y-autor)

---

## Principios fundamentales

- **Procesamiento 100 % local:** tus vídeos y pistas de audio nunca abandonan tu dispositivo.
- **Sin fricción ni costos ocultos:** sin backend, sin cuentas, sin marcas de agua, sin publicidad ni telemetría externa.
- **Flujo directo orientado a tareas:** *Importar → Configurar → Previsualizar y exportar*, sin obligarte a crear proyectos complejos.
- **Sin `SharedArrayBuffer` ni encabezados especiales:** compatible con despliegue estático puro en GitHub Pages (`USD 0/mes`).
- **Diseño móvil primero y PWA offline:** barra de navegación inferior en móvil, objetivos táctiles `>= 44 px`, divulgación progresiva, cero desbordamiento horizontal y temas claro/oscuro/sistema.

---

## Herramientas multimedia

| Herramienta | Ruta | Capacidades principales | Estrategia de motor |
| --- | --- | --- | --- |
| **Cortar vídeo** | `/trim` | Conservar o eliminar un intervalo exacto, entrada precisa de tiempo, captura del instante actual y corte rápido o preciso. | Mediabunny *stream copy* (keyframes) o WebCodecs preciso |
| **Dividir automáticamente** | `/split` | Segmentación por intervalos fijos (con manejo explícito del sobrante), aleatorios reproducibles por semilla, cantidad de partes o marcas de tiempo. Exportación en ZIP sin recomprimir, archivos sueltos o un único vídeo. | Algoritmos deterministas en ms + Mediabunny + `@zip.js/zip.js` (nivel 0) |
| **Agregar música** | `/music` | Forma de onda interactiva (`WaveSurfer.js`), inicio independiente en vídeo y canción, volúmenes separados, *fade in/out*, repetición y vista previa sincronizada. | `OfflineAudioContext` + Mediabunny `composable` (conserva la pista de vídeo intacta) |
| **Unir vídeos** | `/merge` | Importación múltiple con miniaturas, reordenamiento táctil, orden por nombre/duración/aleatorio, recorte por clip y detección de incompatibilidades. | Mediabunny `VideoSampleSink` + `CanvasSource` + `OfflineAudioContext` |
| **Editar audio** | `/audio` | Silenciar vídeo sin recodificar la imagen, ajustar volumen preservando el vídeo o extraer pista sonora (`M4A` / `WAV`). | Mediabunny + `OfflineAudioContext` |
| **Adaptar formato** | `/resize` | Reencuadre a `9:16`, `1:1`, `4:5`, `16:9` u original con modos *Ajustar*, *Rellenar*, *Fondo desenfocado* o *Fondo sólido*, escala y desplazamiento X/Y con vista previa en vivo. | Mediabunny `video.process` + Canvas 2D |

---

## Stack tecnológico

| Capa | Tecnologías |
| --- | --- |
| **Framework & UI** | Angular 22, TypeScript 6, `@osmanjimenez/atralume`, Taiga UI 5 |
| **Motor Multimedia** | `mediabunny`, WebCodecs API, Web Audio API (`OfflineAudioContext`), Canvas 2D, `wavesurfer.js` |
| **Empaquetado & Offline** | `@zip.js/zip.js`, Dexie.js, Angular Service Worker, `@khmyznikov/pwa-install` |
| **Calidad & Testing** | Vitest + `fast-check` (pruebas basadas en propiedades), Playwright (E2E Desktop & Mobile) |

---

## Inicio rápido

```bash
git clone https://github.com/OsmanJimenez/Ritvena.git
cd Ritvena
npm install
npm start
```

Abre **[http://localhost:4330](http://localhost:4330)** en tu navegador.

---

## Scripts disponibles

| Comando | Descripción |
| --- | --- |
| `npm start` | Servidor de desarrollo en `http://localhost:4330` |
| `npm run typecheck` | Verificación estricta de TypeScript |
| `npm test` | Pruebas unitarias y basadas en propiedades (`Vitest` + `fast-check`) |
| `npm run build` | Compilación de producción PWA |
| `npm run build:pages` | Build con `--base-href=/Ritvena/` para GitHub Pages |
| `npm run build:domain` | Build con `--base-href=/` para dominio propio |
| `npm run verify` | Puerta completa (`typecheck` + `test` + `build`) |
| `npm run test:e2e` | Pruebas E2E en Desktop y Mobile con Playwright |

---

## Estructura del proyecto

```text
Ritvena/
├── src/                    # Aplicación Angular 22, 6 herramientas y motor multimedia
├── public/                 # Activos estáticos y manifiesto PWA
├── scripts/                # Estampado de build y verificación PWA
├── e2e/                    # Pruebas E2E (Desktop y Mobile)
├── docs/                   # Investigación técnica, arquitectura, despliegue y roadmap
└── .github/workflows/      # Despliegue automatizado a GitHub Pages
```

---

## Documentación técnica

- [Investigación técnica y matriz de dependencias (Fase 0)](docs/TECHNICAL-RESEARCH.md)
- [Arquitectura técnica y motor multimedia](docs/ARCHITECTURE.md)
- [Despliegue en GitHub Pages y PWA](docs/DEPLOYMENT.md)
- [Limitaciones conocidas y estado del roadmap](docs/KNOWN-LIMITATIONS.md)

---

## Licencia y autor

Distribuido bajo licencia **MIT**.

**Osman Jimenez**  
[Portafolio](https://osmanjimenez.com/) · [GitHub](https://github.com/OsmanJimenez)

## Android

Ritvena se puede compilar como APK debug autónomo con Capacitor, sin cambiar el despliegue web. Consulta [el flujo de compilación y los límites de Android](docs/ANDROID.md). El APK de depuración y las pruebas del entorno Android se generan en CI; no es una publicación de Google Play.

### APK público y actualizaciones locales

La prerelease debug histórica `android-debug-0.1.0-preview.1` permanece disponible sin cambios. La publicación automática de APK debug se suspende hasta configurar firma estable del propietario. Una APK nueva requerirá una solicitud manual explícita y revisión de compatibilidad de firma; no habrá descarga nueva a partir de una PR de QA. Una firma distinta puede exigir desinstalar y perder datos locales no exportados. Comprueba el fichero SHA256.txt de la release.

LiveUpdate es una opción sideload deshabilitada por defecto; no incluye backend ni sincronización. Solo transporta el manifiesto HTTPS y bundle web firmados del propietario, nunca los archivos multimedia del usuario; no hay telemetría. El modo ordinario/Play sigue sin permiso de red y cada actualización debe respetar medios en memoria, guardado y procesos abiertos. Consulta [Android](docs/ANDROID.md) y [la arquitectura de actualización](docs/ota-adapter-checkpoint.md).