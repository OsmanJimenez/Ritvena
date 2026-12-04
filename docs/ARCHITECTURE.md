# Arquitectura Técnica de Ritvena

## 1. Separación por capas

```text
src/app/
├── core/
│   ├── capabilities/     # Detección real de VideoEncoder/AudioEncoder, formatos y viewport
│   ├── icons/            # Registro estructurado de iconos SVG para Atralume
│   └── theme/            # Gestión de tema light / dark / system
├── domain/               # TypeScript puro (0 dependencias de Angular o Mediabunny)
│   ├── export/           # Planificador de estrategias (stream-copy / selective-reencode / webcodecs)
│   ├── media/            # Tipos de dominio (MediaAsset, MediaSegment, ProcessingPlan, etc.)
│   ├── operations/       # Contratos modulares de operaciones y catálogo de herramientas
│   ├── segments/         # Algoritmos deterministas de división fija, aleatoria, cantidad, marcas y extracción
│   └── time/             # Utilidades temporales en milisegundos discretos
├── engines/
│   ├── audio/            # Mezcla offline con Web Audio OfflineAudioContext
│   ├── export/           # FileSaver (File System Access API + ZIP level 0 por streams)
│   └── video/            # Motor Mediabunny (inspección, thumbnails, trim, split, music, merge, audio, resize)
├── infrastructure/
│   └── storage/          # Estado reactivo con Angular Signals (WorkspaceStateService)
├── shared/
│   ├── components/       # MediaDropzone, ExportPanel (divulgación progresiva)
│   ├── player/           # Reproductor responsive con scrubber, rangos y vista previa de encuadre
│   └── waveform/         # WaveSurfer.js + RegionsPlugin (cargado solo en /music)
└── features/             # Rutas con carga diferida (lazy loading)
    ├── home/
    ├── trim/
    ├── split/
    ├── music/
    ├── merge/
    ├── audio/
    └── resize/
```

## 2. Estrategias de exportación

El planificador (`src/app/domain/export/export-planner.ts`) selecciona automáticamente la estrategia óptima y comunica al usuario con transparencia qué sucederá:

1. **Stream copy (`stream-copy`):** en cortes rápidos por keyframes o eliminación de audio sobre contenedores compatibles, copia los paquetes codificados originales sin pérdida generacional.
2. **Recodificación selectiva (`selective-reencode`):** al agregar música o ajustar volumen, conserva la pista de vídeo original intacta mediante `Conversion(..., { composable: true, copy: {} })` y solo mezcla/codifica el audio con `OfflineAudioContext` + `AudioBufferSource`.
3. **Transcodificación WebCodecs (`webcodecs-transcode`):** utilizada en corte preciso al fotograma exacto, adaptación de relación de aspecto/encuadre o unión de clips con características heterogéneas.

## 3. Diseño responsive y experiencia móvil

- **Desktop / Tablet (`>= 768 px`):** barra superior fija con píldoras de herramientas, grilla de trabajo de dos columnas (reproductor + panel contextual).
- **Mobile (`< 768 px`):**
  - Barra de navegación fija inferior (6 accesos directos con soporte `env(safe-area-inset-bottom)`).
  - Grilla apilada en columna única con cero desbordamiento horizontal.
  - Botones táctiles de altura mínima `44 px`.
  - Opciones técnicas avanzadas y metadatos detallados contraídos por defecto en `<details>`.
