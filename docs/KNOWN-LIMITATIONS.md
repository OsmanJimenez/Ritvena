# Estado del Roadmap y Limitaciones Conocidas

## Estado actual

### Implementado y verificado
- Arquitectura modular Angular 22 + Atralume + Mediabunny (`1.66.5`) + Web Audio + WaveSurfer + `@zip.js/zip.js`.
- Perfiles centralizados de exportación (**Máxima compatibilidad**, **Conservar original**, **Alta calidad**) con detección real de **VFR/CFR**, preservación de FPS fraccionarios NTSC (`23.976`, `29.97`, `59.94`), keyframes cada 2 s y MP4 convencional (`fastStart: 'in-memory'`).
- Validación post-exportación transversal Niveles 1–3 (`MediaValidatorService`), recuperación automática acotada (1 intento) ante fallos de `stream-copy`, y registro diagnóstico local (`ExportLogService`).
- Empaquetado ZIP incremental en `level: 0` con verificación automatizada SHA-256 byte a byte.
- Herramientas de Fase 1: **Cortar vídeo**, **Dividir automáticamente**, **Agregar música**, **Unir vídeos**, **Editar audio** y **Adaptar formato**, totalmente responsive y PWA instalable.

### Planificado (Fases 2, 3 y 4)
- Historial persistente con deshacer/rehacer multi-paso y recuperación de sesiones locales con OPFS + Dexie.
- Cambio de velocidad y extracción periódica de fotogramas.
- Recetas de automatización reutilizables y análisis automatizado local (silencios, escenas, ritmo).
- Escritura directa a disco mediante `StreamTarget` / OPFS para archivos muy grandes (`> 500 MB`) y 4K sostenido en móvil.

## Limitaciones técnicas conocidas

1. **Validación manual en CapCut con material privado:** la causa raíz arquitectónica (edit lists `elst` en `fast-keyframe`, VFR sin normalizar y GOP de 5 s) fue corregida y cubierta por pruebas automatizadas, pero queda pendiente confirmar con el archivo original del usuario en CapCut Android/Escritorio.
2. **Contenido HDR al recodificar:** WebCodecs en navegadores actuales puede convertir flujos HDR (PQ/HLG/BT.2020) a SDR al recodificar. Ritvena advierte explícitamente cuando detecta HDR y permite elegir «Conservar original» para preservar los paquetes sin recodificar.
3. **Soporte de WebCodecs por navegador:** Safari/WebKit y algunos dispositivos Android antiguos pueden carecer de codificadores concretos (p. ej. AAC o H.264 de perfil alto). Ritvena negocia dinámicamente los códecs reales disponibles en cada dispositivo.
4. **Archivos muy grandes (`> 500 MB`):** actualmente `BufferTarget` + `fastStart: 'in-memory'` mantiene el MP4 final en memoria antes de guardarlo; se migrará a escritura progresiva en OPFS en Fase 4.
5. **FFmpeg/FFprobe nativos en este entorno local:** no están instalados en el PATH de la máquina local de desarrollo, por lo que la validación estructural/temporal automatizada se ejecuta con Mediabunny independiente y Web Crypto SHA-256; el workflow de CI en Linux puede incorporar `ffprobe` en futuras iteraciones.
