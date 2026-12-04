# Estado del Roadmap y Limitaciones Conocidas

## Estado actual

### Implementado y verificado (pruebas unitarias + build producción)
- Arquitectura modular Angular 22 + Atralume + Mediabunny + Web Audio + WaveSurfer + `@zip.js/zip.js`.
- Pantalla principal con importación drag-and-drop y navegación responsive (barra inferior móvil).
- Herramientas de Fase 1: **Cortar vídeo**, **Dividir automáticamente** (fijo, aleatorio reproducible con validación matemática, cantidad, marcas de tiempo y extracción), **Agregar música**, **Unir vídeos**, **Editar audio** y **Adaptar formato**.
- Encadenamiento directo de resultados ("Seguir editando") sin reimportación manual.
- Exportación individual, exportación en ZIP sin recomprimir (`level: 0`), cancelación de operaciones y detección de capacidades del navegador.

### Planificado (Fases 2, 3 y 4)
- Historial persistente con deshacer/rehacer multi-paso y recuperación de sesiones locales con OPFS + Dexie.
- Cambio de velocidad y extracción periódica de fotogramas.
- Recetas de automatización reutilizables y procesamiento por lotes con cola.
- Análisis automatizado local (detección de silencios, cambios de escena y ritmo musical).

## Limitaciones técnicas conocidas

1. **Soporte de WebCodecs por navegador:** Safari/WebKit y algunos navegadores móviles antiguos pueden tener soporte parcial de `VideoEncoder` (especialmente H.264/AVC en ciertos dispositivos Android). Ritvena detecta los códecs reales mediante `getEncodableVideoCodecs()` y oculta formatos incompatibles.
2. **Corte rápido vs preciso:** el modo sin recodificación (`fast-keyframe`) inicia en el fotograma clave más cercano del flujo original; para exactitud al fotograma se debe elegir el modo preciso (`precise-reencode`).
3. **Archivos muy grandes (> 1 GB) y 4K en móvil:** actualmente la salida de `BufferTarget` mantiene el archivo final en memoria antes de guardarlo. En Fase 4 se migrará a `StreamTarget` / OPFS para exportación progresiva en disco.
4. **Validación en dispositivos físicos:** las pruebas automatizadas cubren algoritmos y renderizado en Chromium Desktop/Mobile; la validación de rendimiento 4K y dispositivos iOS/Android reales se documentará tras pruebas dedicadas.
