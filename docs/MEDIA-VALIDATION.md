# Validación Multimedia Transversal, Recuperación y Observabilidad Local

## 1. Validación post-exportación (`MediaValidatorService`)

Antes de entregar cualquier archivo exportado al usuario, [media-validator.service.ts](file:///c:/Users/osman/OneDrive/Documentos/Projectos/Ritvena/src/app/engines/validation/media-validator.service.ts) reabre el `Blob` resultante mediante una instancia limpia de `Input` y ejecuta:

- **Nivel 1 — Estructural (siempre activo):**
  - Tamaño `> 0 bytes`.
  - Contenedor reconocido (`MP4`, `WebM`, `WAV`).
  - Duración válida (`> 0.02 s`).
  - Presencia de las pistas esperadas (vídeo y/o audio) y configuración válida del decodificador (`avcC`/`hvcC`).
- **Nivel 2 — Temporal y Keyframes (siempre activo en vídeo):**
  - Coherencia de duración dentro de la tolerancia de la operación.
  - Verificación mediante `EncodedPacketSink` de que el primer paquete de vídeo es un **keyframe (`type === 'key'`)**.
  - Alerta si existe un timestamp inicial negativo pronunciado (`< -0.5 s`).
- **Nivel 3 — Decodificación selectiva (disponible bajo demanda):**
  - Decodifica un fotograma inicial y uno cercano al final mediante `CanvasSink` cuando WebCodecs está disponible.

Si el resultado obtiene estado `invalid`, **Ritvena bloquea la entrega como exitosa** (CA-08).

## 2. Recuperación automática acotada

En `MediabunnyEngine.trimVideo`:
- Si un corte en modo `stream-copy` falla (por error de GOP/timestamps o por no superar la validación Nivel 1–2), Ritvena libera el intento fallido, notifica `"Ajustando compatibilidad del corte con WebCodecs…"` y ejecuta **como máximo 1 reintento** con recodificación segura (`profile: 'compatibility'`).
- Nunca reintenta si el usuario canceló la operación (`AbortError`) ni entra en ciclos infinitos.

## 3. Empaquetado ZIP incremental y verificación SHA-256

- `FileSaverService.createStreamingZip()` escribe cada segmento en el ZIP (`level: 0`, sin recomprimir) conforme termina, liberando el `Blob` intermedio inmediatamente, rechazando entradas de `0 bytes` y desambiguando nombres duplicados.
- La prueba [zip-integrity.spec.ts](file:///c:/Users/osman/OneDrive/Documentos/Projectos/Ritvena/src/app/engines/export/zip-integrity.spec.ts) comprueba la igualdad exacta **SHA-256** entre los bytes originales y los extraídos del ZIP.

## 4. Observabilidad local sin telemetría (`ExportLogService`)

- [export-log.service.ts](file:///c:/Users/osman/OneDrive/Documentos/Projectos/Ritvena/src/app/core/diagnostics/export-log.service.ts) mantiene un búfer circular en memoria de los últimos 30 eventos (estrategia, perfil, duración, códecs, estado de validación, recuperación y tiempos), **sin nombres de archivos privados ni contenido audiovisual**, y **sin envío a servidores**.
- Únicamente cuando ocurre un error de exportación, el panel ofrece un botón discreto **«Copiar informe técnico»**.
