import { MediaSegment, PrecisionMode } from '../media/media.models';

export type ToolId =
  | 'trim'
  | 'split'
  | 'music'
  | 'merge'
  | 'audio'
  | 'resize'
  | 'frames'
  | 'automation';

export type OperationType =
  | 'trim'
  | 'split'
  | 'music'
  | 'merge'
  | 'audio-edit'
  | 'resize'
  | 'extract-frames';

export interface TrimOperationParams {
  mode: 'keep' | 'remove';
  start: number;
  end: number;
  precision: PrecisionMode;
}

export interface SplitOperationParams {
  strategy: 'fixed' | 'random' | 'count' | 'timestamps' | 'extract';
  segments: MediaSegment[];
  precision: PrecisionMode;
  exportMode: 'zip' | 'individual' | 'single-video';
}

export type MusicMixMode = 'mix' | 'replace';

export interface MusicOperationParams {
  audioAssetId: string | null;
  mixMode: MusicMixMode;
  videoStartSec: number;
  musicStartSec: number;
  musicDurationSec: number | null; // null = until end of video or song
  musicVolume: number; // 0..1.5
  originalVolume: number; // 0..1.5
  fadeInSec: number;
  fadeOutSec: number;
  loopMusic: boolean;
  trimToVideoEnd: boolean;
}

export interface AudioEditParams {
  action: 'mute' | 'extract-audio' | 'volume';
  volume: number; // 0..2
}

export interface MergeClipItem {
  assetId: string;
  startSec: number;
  endSec: number;
}

export interface MergeOperationParams {
  clips: MergeClipItem[];
  sortOrder: 'manual' | 'name' | 'duration' | 'random';
}

export type AspectRatioPreset = 'original' | '16:9' | '9:16' | '1:1' | '4:5';
export type FramingMode = 'fit' | 'fill' | 'blur-bg' | 'solid-bg';

export interface ResizeOperationParams {
  aspectRatio: AspectRatioPreset;
  framing: FramingMode;
  backgroundColor: string;
  scale: number;
  offsetX: number; // -1..1
  offsetY: number; // -1..1
}

export interface MediaOperationInstance {
  id: string;
  type: OperationType;
  label: string;
  enabled: boolean;
  requiresVideoReencode: boolean;
  params:
    | TrimOperationParams
    | SplitOperationParams
    | MusicOperationParams
    | AudioEditParams
    | MergeOperationParams
    | ResizeOperationParams;
}

export interface ToolCatalogEntry {
  id: ToolId;
  title: string;
  shortTitle: string;
  description: string;
  category: 'cut' | 'audio' | 'compose' | 'utilities';
  icon: string;
  route: string;
  status: 'ready' | 'beta' | 'planned';
  acceptsMultiple: boolean;
}

export const RITVENA_TOOL_CATALOG: readonly ToolCatalogEntry[] = [
  {
    id: 'trim',
    title: 'Cortar vídeo',
    shortTitle: 'Cortar',
    description: 'Recorta un fragmento exacto o elimina una sección sin pasos intermedios.',
    category: 'cut',
    icon: 'scissors',
    route: '/trim',
    status: 'ready',
    acceptsMultiple: false,
  },
  {
    id: 'split',
    title: 'Dividir automáticamente',
    shortTitle: 'Dividir',
    description: 'Divide en intervalos fijos, aleatorios reproducibles, por cantidad o marcas de tiempo.',
    category: 'cut',
    icon: 'split',
    route: '/split',
    status: 'ready',
    acceptsMultiple: false,
  },
  {
    id: 'music',
    title: 'Agregar música',
    shortTitle: 'Música',
    description: 'Inserta una canción desde el segundo exacto, ajusta volúmenes y fundidos sin recodificar el vídeo.',
    category: 'audio',
    icon: 'music',
    route: '/music',
    status: 'ready',
    acceptsMultiple: false,
  },
  {
    id: 'merge',
    title: 'Unir vídeos',
    shortTitle: 'Unir',
    description: 'Combina varios clips en un solo archivo, reordénalos y recorta cada uno.',
    category: 'compose',
    icon: 'merge',
    route: '/merge',
    status: 'ready',
    acceptsMultiple: true,
  },
  {
    id: 'audio',
    title: 'Editar audio',
    shortTitle: 'Audio',
    description: 'Elimina el audio original, ajusta el volumen o extrae la pista sonora.',
    category: 'audio',
    icon: 'volume',
    route: '/audio',
    status: 'ready',
    acceptsMultiple: false,
  },
  {
    id: 'resize',
    title: 'Adaptar formato',
    shortTitle: 'Formato',
    description: 'Adapta a 9:16, 1:1, 4:5 o 16:9 con ajuste, relleno, fondo desenfocado o sólido.',
    category: 'utilities',
    icon: 'aspect',
    route: '/resize',
    status: 'ready',
    acceptsMultiple: false,
  },
];
