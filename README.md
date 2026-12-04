# Ritvena — Multimedia Automation Studio

> **Simplifica la edición. Automatiza la creación.**

Ritvena es una aplicación web modular de edición y automatización multimedia, construida con **Angular 22** y **Atralume**, ejecutada **100 % localmente en el navegador** y desplegable de forma estática mediante **GitHub Pages** (`ritvena.osmanjimenez.dev`).

## Principios fundamentales

- **Procesamiento 100 % local:** tus vídeos y audios nunca salen del dispositivo.
- **Sin backend, sin cuentas, sin marcas de agua, sin publicidad ni telemetría externa.**
- **Flujo directo:** Importar → Configurar → Previsualizar y exportar, sin exigir crear proyectos.
- **Responsive y pensada para móvil:** navegación inferior dedicada en pantallas pequeñas, controles táctiles amplios (`>= 44 px`), divulgación progresiva y cero desbordamiento horizontal.
- **PWA offline:** instalable y funcional sin conexión una vez descargados los recursos.
- **Modo claro, oscuro y sistema** alineado con tokens de Atralume.

## Herramientas implementadas (Fase 1)

| Herramienta | Capacidades principales | Estrategia de motor |
|---|---|---|
| **Cortar vídeo** (`/trim`) | Conservar o eliminar intervalo, entrada exacta de tiempo, usar tiempo actual, corte rápido o preciso. | Mediabunny stream copy (keyframes) o WebCodecs preciso |
| **Dividir automáticamente** (`/split`) | Intervalos fijos (con manejo explícito del sobrante), aleatorios reproducibles por semilla, por cantidad, marcas de tiempo y extracción de fragmentos. Exportación en ZIP sin recomprimir, archivos separados o un solo vídeo. | Algoritmos deterministas en ms + Mediabunny + `@zip.js/zip.js` (level 0) |
| **Agregar música** (`/music`) | Forma de onda interactiva (WaveSurfer + Regions), inicio en el vídeo e inicio dentro de la canción separados, volúmenes independientes, fade in/out, repetición y vista previa sincronizada. | `OfflineAudioContext` + Mediabunny `composable` (conserva pista de vídeo intacta) |
| **Unir vídeos** (`/merge`) | Importación múltiple, miniaturas, reordenamiento táctil, orden por nombre/duración/aleatorio, recorte por clip y detección de incompatibilidades. | Mediabunny `VideoSampleSink` + `CanvasSource` + `OfflineAudioContext` |
| **Editar audio** (`/audio`) | Eliminar audio sin recodificar el vídeo, ajustar volumen preservando el vídeo o extraer pista de audio (M4A / WAV). | Mediabunny + `OfflineAudioContext` |
| **Adaptar formato** (`/resize`) | 9:16, 1:1, 4:5, 16:9 u original con modos Ajustar, Rellenar, Fondo desenfocado o Fondo sólido, escala y desplazamiento X/Y con vista previa en vivo. | Mediabunny `video.process` + Canvas 2D |

## Comandos de desarrollo

```bash
npm install
npm start          # Servidor local en http://localhost:4330
npm run typecheck  # Verificación estricta de TypeScript
npm run test       # Pruebas unitarias y basadas en propiedades (Vitest + fast-check)
npm run build      # Compilación de producción PWA
npm run verify     # typecheck + test + build
npm run test:e2e   # Pruebas E2E en Desktop y Mobile (Playwright)
```

## Documentación técnica

- [Investigación técnica y matriz de dependencias (Fase 0)](docs/TECHNICAL-RESEARCH.md)
- [Arquitectura técnica y motor multimedia](docs/ARCHITECTURE.md)
- [Despliegue en GitHub Pages y PWA](docs/DEPLOYMENT.md)
- [Limitaciones conocidas y estado del roadmap](docs/KNOWN-LIMITATIONS.md)

## Licencia

MIT
