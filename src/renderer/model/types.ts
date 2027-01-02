export type TrackKind = 'video' | 'audio' | 'text' | 'sticker' | 'effect';
export type MediaKind = 'video' | 'audio' | 'image';

export interface Media {
  id: string;
  /** original file on disk (or a data: URL for embedded images) */
  path: string;
  /** file actually used for playback/decoding (proxy for unsupported codecs) */
  playPath: string;
  name: string;
  kind: MediaKind;
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  thumb?: string;
}

export type AnimProp = 'x' | 'y' | 'scale' | 'rotation' | 'opacity';
export interface Keyframe {
  /** seconds from the clip start (timeline time) */
  t: number;
  v: number;
}

export interface Transform {
  /** centre position as a fraction of the canvas (0.5 = centre) */
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}

/** a LUT (.cube colour table from the user's list) worn by a clip */
export interface LutUse { id: string; name: string; strength: number } // strength 0..1

export interface FilterSettings {
  /** drawn before the other filter settings */
  lut?: LutUse;
  preset: string | null;
  intensity: number; // 0..1, strength of the preset
  brightness: number; // -1..1
  contrast: number; // -1..1
  saturation: number; // -1..1
  temperature: number; // -1..1 (cool..warm)
  hue: number; // -180..180
  blur: number; // 0..1
  vignette: number; // 0..1
}

export interface TextStyle {
  content: string;
  font: string;
  size: number; // px at 1080p height
  bold: boolean;
  italic: boolean;
  color: string;
  strokeColor: string;
  strokeWidth: number;
  bgColor: string;
  bgOpacity: number;
  shadow: boolean;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  letterSpacing: number;
  isCaption?: boolean;
  // ---- optional decorations (missing = off, so older projects look the same)
  /** soft coloured light around the letters; size 0..1 of the letter size */
  glow?: { color: string; size: number; strength: number };
  /** second outline outside the first one (same unit as strokeWidth) */
  stroke2?: { color: string; width: number };
  /** letters filled with several colours: top to bottom, or left to right */
  gradient?: { colors: string[]; dir: 'down' | 'right' };
  /** hard block shadow (3D letters); dx/dy in 1/36 of the letter size */
  solid?: { color: string; dx: number; dy: number };
  /** only the outline is drawn */
  hollow?: boolean;
  /** shape of the background (default: one rounded box); uses bgColor/bgOpacity */
  box?: { shape: BoxShape; line?: string; lineWidth?: number; color2?: string };
  /** small drawings around the text */
  deco?: { kind: string; color: string };
  /** movement that repeats for as long as the text is shown */
  motion?: LoopSpec;
}
export type BoxShape = 'round' | 'lines' | 'pill' | 'sharp' | 'slant' | 'under' | 'bar' | 'speech' | 'card' | 'tape';
export interface LoopSpec {
  type: string;
  speed: number;
}

export interface StickerData {
  kind: 'svg' | 'emoji' | 'image';
  /** svg id, emoji character, or image path / data URL */
  value: string;
}

/** an info board drawn by the app: table, key-point card, steps or a chart */
export type BoardKind = 'table' | 'list' | 'steps' | 'bars' | 'pie';
export interface BoardData {
  kind: BoardKind;
  title: string;
  /** table: rows of cells (row 0 = header); list/steps: one text per row; bars/pie: [label, value] */
  rows: string[][];
  theme: string;
  accent: string;
  font: string;
  /** text size in px at 1080p (the board shrinks to fit the screen if needed) */
  size: number;
  /** items appear one by one */
  reveal: boolean;
  /** seconds between items when revealing */
  step: number;
}

export interface AnimSpec {
  type: string;
  duration: number;
  /** transitions: what the outgoing side shows (default: previous clip) */
  fill?: 'prev' | 'black' | 'white' | 'blur' | 'color';
  /** transitions: the colour of `fill: 'color'`, or the one a fade goes through (default: black / white) */
  color?: string;
  /** transitions: how it moves (default: slow at both ends) */
  ease?: 'linear' | 'in' | 'out';
  /** transitions: direction for push / cover / wipe */
  dir?: 'left' | 'right' | 'up' | 'down';
  /** transitions: soft edge for wipe / circle, 0..1 */
  soft?: number;
  /** transitions: how much of `duration` lies before the cut (older ones: none, they start at the cut) */
  before?: number;
  /** transitions: blend the sound of both clips too (default: only when they were overlapped) */
  sound?: boolean;
  /** transitions: seconds of source video trimmed from the end of the previous clip `prev` and from the start of this
   *  one so that both keep moving; given back if they still end at `out` / start at `in` */
  lap?: { a: number; b: number; prev: string; out: number; in: number; /** titles that belong to this clip but begin before the cut now */ on?: string[]; /** titles shortened to make room: their length before and now */ short?: Record<string, [number, number]> };
}

export interface EffectSpec {
  type: string;
  strength: number;
}

export interface MaskSpec {
  type: 'circle' | 'rect' | 'linear' | 'mirror';
  /** centre offset from the clip centre, fraction of clip width/height */
  x: number;
  y: number;
  /** size, fraction of clip width/height (linear: unused, mirror: band height) */
  w: number;
  h: number;
  rotation: number;
  /** rounded corners for rect, 0..1 */
  round: number;
  /** soft edge 0..1 */
  feather: number;
  invert: boolean;
}

export interface Clip {
  id: string;
  start: number;
  duration: number;
  /** media clips */
  mediaId?: string;
  in: number;
  speed: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  reversedPath?: string;
  /** speed curve: the clip plays a re-timed copy; the original media range is kept so the curve can be changed or removed */
  /** older projects: colour LUT applied by ffmpeg (new ones use filter.lut): the clip plays a graded copy whose time 0 is `offset` in the original media */
  lut?: { id: string; name: string; strength: number; mediaId: string; offset: number };
  /** stabilized: the clip plays a steadied copy whose time 0 is `offset` in the original media */
  stab?: { level: number; mediaId: string; offset: number };
  curve?: { preset: string; mediaId: string; in: number; span: number };
  /** voice effect / noise removal: a processed copy of the media's sound (same timing) is played instead */
  voice?: { preset: string; denoise: boolean; file: string };
  /** person cut-out without a green screen: remove the background, or blur it */
  cutout?: { mode: 'remove' | 'blur'; blur: number };
  /** green/blue screen removal */
  chroma?: { color: string; similarity: number; smooth: number; /** find the exact screen colour in each frame */ auto?: 'green' | 'blue' };
  /** shape mask in the clip's own space (fractions of the clip size) */
  mask?: MaskSpec;
  /** how the clip mixes with the layers under it (canvas composite operation) */
  blend?: string;
  /** visual */
  transform: Transform;
  fit: 'fit' | 'fill';
  flipH: boolean;
  flipV: boolean;
  crop: { l: number; t: number; r: number; b: number };
  filter: FilterSettings;
  /** `volume`: points on the clip's volume line, as a multiplier of `volume` (they stay with the sound when the clip
   *  is trimmed, so some may lie outside the clip) */
  keyframes: Partial<Record<AnimProp | 'volume', Keyframe[]>>;
  transition?: AnimSpec;
  animIn?: AnimSpec;
  animOut?: AnimSpec;
  /** movement that repeats while the clip is shown (stickers, pictures; texts keep theirs in text.motion) */
  loop?: LoopSpec;
  text?: TextStyle;
  /** compound clip (Final Cut ⌥G): shows part of a compound (project.compounds[ref]) from `in` for `duration`
   *  seconds of its own time per `speed`. Several clips can show the same compound, like Final Cut. */
  compound?: { ref: string };
  /** empty space on the magnetic main track (Final Cut's gap clip): nothing is shown or heard */
  gap?: boolean;
  /** full-screen background drawn by the app, see render/fills.ts: 'none' (empty screen), a colour, a blend or a pattern */
  fill?: string;
  sticker?: StickerData;
  board?: BoardData;
  effect?: EffectSpec;
  /** template placeholder number (1-based) */
  slot?: number;
  label?: string;
  /** turned off with V (Final Cut): not shown or heard */
  disabled?: boolean;
}

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  clips: Clip[];
  muted: boolean;
  hidden: boolean;
  locked: boolean;
  /** name typed by the user (shown instead of the automatic name) */
  label?: string;
  /** row height in the timeline (px) */
  height?: number;
}

export interface Marker { t: number; beat?: boolean }

export interface Project {
  format: 'moa-project';
  version: 1;
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  background: string;
  /** visual tracks are drawn in array order: index 0 is the bottom layer */
  tracks: Track[];
  media: Media[];
  createdAt: number;
  updatedAt: number;
  thumbnail?: string | null;
  /** timeline markers (M key) and detected music beats, in timeline seconds */
  markers?: Marker[];
  /** cover picture (an image media id): saved as the video's thumbnail on export */
  cover?: string;
  /** compound clips' contents, by id: their own tracks on a timeline from 0 to `length` */
  compounds?: Record<string, CompoundDef>;
}

export interface CompoundDef {
  id: string;
  name: string;
  tracks: Track[];
  length: number;
}

export interface TemplateSlot {
  index: number;
  kind: 'visual' | 'audio';
  duration: number;
  label: string;
}

export interface Template {
  format: 'moa-template';
  version: 1;
  id: string;
  name: string;
  description: string;
  author: string;
  builtin?: boolean;
  createdAt: number;
  width: number;
  height: number;
  fps: number;
  background: string;
  tracks: Track[];
  slots: TemplateSlot[];
  tags: string[];
}
