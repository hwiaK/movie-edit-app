import { TextStyle } from '../model/types';

// app-wide preferences kept on this computer (not inside projects)
const get = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem('moa.' + k);
    return v == null ? d : (JSON.parse(v) as T);
  } catch {
    return d;
  }
};
const put = (k: string, v: unknown) => localStorage.setItem('moa.' + k, JSON.stringify(v));

/** how long a photo lasts when it is added to the timeline (seconds) */
export const photoDuration = () => Math.min(60, Math.max(0.5, get('photoDuration', 4)));
export const setPhotoDuration = (s: number) => put('photoDuration', s);

export interface SavedTextStyle {
  id: string;
  name: string;
  style: Omit<TextStyle, 'content' | 'isCaption'>;
  /** where it sits on screen (saved from v0.1.29 on) */
  pos?: { x: number; y: number; scale: number };
}
export const savedTextStyles = () => get<SavedTextStyle[]>('textStyles', []);
export const setSavedTextStyles = (list: SavedTextStyle[]) => put('textStyles', list);

/** timeline clip look, like Final Cut's clip appearance: bigger picture, half and half, or bigger sound wave */
export type ClipLook = 'video' | 'half' | 'audio';
export const clipLook = () => get<ClipLook>('clipLook', 'half');
export const setClipLook = (v: ClipLook) => { put('clipLook', v); window.dispatchEvent(new Event('moa-clip-look')); };

/** skimming on the timeline (S), on by default like Final Cut */
export const skimPref = () => get<boolean>('skim', true);
export const setSkimPref = (b: boolean) => put('skim', b);
