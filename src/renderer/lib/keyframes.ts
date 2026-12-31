// Going from keyframe to keyframe with ‹ › and telling which one the playhead is on.
import { useStore } from '../model/store';
import { findClip } from '../model/ops';
import { AnimProp, Clip } from '../model/types';
import { removeKey } from '../model/volume';
import { timelineScroll } from './compound';

export type KeyProp = AnimProp | 'volume';
export const MOTION: AnimProp[] = ['scale', 'x', 'y', 'rotation', 'opacity'];
const S = () => useStore.getState();

/** clip times of the keyframes of these properties, in order; ones less than a frame apart count as one */
export function keyTimes(c: Clip, props: KeyProp[], fps: number): number[] {
  const all = props.flatMap((p) => (c.keyframes[p] ?? []).map((k) => k.t)).filter((t) => t >= -1e-6 && t <= c.duration + 1e-6).sort((a, b) => a - b);
  return all.filter((t, i) => !i || t - all[i - 1] >= 0.5 / fps);
}

/** the playhead stands on the keyframe at clip time t (same reach as adding and deleting one) */
export const onKey = (c: Clip, t: number, time: number, fps: number) => Math.abs(c.start + t - time) < 1 / fps;

/** where ‹ (-1) or › (1) goes from the playhead, as a clip time */
export function keyBeside(c: Clip, props: KeyProp[], dir: -1 | 1, time: number, fps: number): number | undefined {
  const lt = time - c.start, eps = 0.75 / fps;
  const ts = keyTimes(c, props, fps);
  return dir > 0 ? ts.find((t) => t > lt + eps) : ts.reverse().find((t) => t < lt - eps);
}

/** picks the keyframe at clip time t (Delete then takes away only that), puts the playhead on it, and scrolls the timeline there when it is out of sight */
export function goToKey(c: Clip, t: number, props: KeyProp[]) {
  const s = S();
  // a keyframe on the very end of the clip: stop on the clip's last picture, not on the next clip
  const end = c.start + c.duration - 0.5 / s.project!.fps;
  const time = Math.max(c.start, Math.min(end, c.start + t));
  s.setPlaying(false);
  s.setTime(time);
  useStore.setState({ keySel: { clipId: c.id, t, props } });
  const x = time * s.zoom, left = timelineScroll.get(), w = timelineScroll.width();
  if (w > 0 && (x < left || x > left + w - 20)) timelineScroll.set(x - w / 2);
}

export function jumpToKey(clipId: string, props: KeyProp[], dir: -1 | 1) {
  const { project, time } = S();
  const c = project && findClip(project, clipId)?.clip;
  if (!c) return;
  const t = keyBeside(c, props, dir, time, project.fps);
  if (t !== undefined) goToKey(c, t, props);
}

/** ⌥; and ⌥' (Final Cut): any keyframe of the selected clip */
export function jumpToAnyKey(dir: -1 | 1) {
  const { project, selectedId, time } = S();
  const c = project && findClip(project, selectedId)?.clip;
  if (!c) return S().showToast('키프레임이 있는 클립을 먼저 선택하세요');
  const props: KeyProp[] = [...MOTION, 'volume'];
  if (!keyTimes(c, props, project.fps).length) return S().showToast('이 클립에는 키프레임이 없어요');
  if (keyBeside(c, props, dir, time, project.fps) === undefined) return S().showToast(dir > 0 ? '마지막 키프레임이에요' : '첫 키프레임이에요');
  jumpToKey(c.id, props, dir);
}

/** takes away the keyframes of these properties at clip time t; the clip stays */
export function deleteKeys(clipId: string, t: number, props: KeyProp[]) {
  const { project } = S();
  const f = project && findClip(project, clipId);
  if (!f) return;
  if (f.track.locked) return S().showToast('잠긴 트랙이에요. 자물쇠를 풀고 지워주세요');
  const hit = (x: { t: number }) => Math.abs(x.t - t) < 0.5 / project.fps;
  if (!props.some((p) => f.clip.keyframes[p]?.some(hit))) return;
  S().update((p) => {
    const c = findClip(p, clipId)!.clip;
    for (const prop of props) {
      const gone = c.keyframes[prop]?.filter(hit);
      if (!gone?.length) continue;
      if (prop === 'volume') { for (const k of gone) removeKey(c, k.t); continue; }
      const left = c.keyframes[prop]!.filter((x) => !hit(x));
      if (left.length) c.keyframes[prop] = left;
      else { c.transform[prop] = gone[0].v; delete c.keyframes[prop]; } // the last one: keep the look it had there
    }
  });
  S().showToast('키프레임을 지웠어요 (클립은 그대로예요)');
}

/** Delete with a keyframe picked; false when none is */
export function deletePickedKey() {
  const k = S().keySel;
  if (!k) return false;
  useStore.setState({ keySel: null });
  deleteKeys(k.clipId, k.t, k.props);
  return true;
}
