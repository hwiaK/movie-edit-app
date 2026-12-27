// Markers (M key) and music beats: find beats in a song, cut the main track on beats, fit clip lengths to beats.
import { useStore } from '../model/store';
import { closeGaps, findClip, followMain, maxDuration, mediaOf, splitClip } from '../model/ops';

const S = () => useStore.getState();
const EPS = 1 / 120;

export function addMarkerAtPlayhead() {
  const { project, time } = S();
  if (!project) return;
  const fps = project.fps;
  const t = Math.round(time * fps) / fps;
  const existing = (project.markers ?? []).find((m) => !m.beat && Math.abs(m.t - t) < 1 / fps);
  S().update((p) => {
    p.markers = p.markers ?? [];
    if (existing) p.markers = p.markers.filter((m) => !(!m.beat && Math.abs(m.t - t) < 1 / fps));
    else p.markers.push({ t });
    p.markers.sort((a, b) => a.t - b.t);
  });
  S().showToast(existing ? '마커 지움' : '마커 넣음 (M)');
}

export function clearMarkers(kind: 'beat' | 'mark' | 'all') {
  S().update((p) => {
    p.markers = (p.markers ?? []).filter((m) => (kind === 'all' ? false : kind === 'beat' ? !m.beat : !!m.beat));
  });
}

/** beat positions on the timeline, in order */
export const beatTimes = () => (S().project?.markers ?? []).filter((m) => m.beat).map((m) => m.t);
export const markerTimes = () => (S().project?.markers ?? []).map((m) => m.t);

/** finds the beats of a song clip and shows them on the timeline (every 1, 2 or 4 beats) */
export async function findBeats(clipId: string, every: 1 | 2 | 4 = 1) {
  const { project } = S();
  const f = project && findClip(project, clipId);
  const m = project && mediaOf(project, f?.clip);
  if (!f || !m || !(m.hasAudio || m.kind === 'audio')) return S().showToast('소리가 있는 클립을 골라 주세요');
  S().setBusy({ label: '박자 찾는 중…', progress: 0.5 });
  try {
    const { bpm, beats } = await window.moa.beats(m.path);
    const c = f.clip;
    const times: number[] = [];
    beats.forEach((b, i) => {
      if (i % every) return;
      const t = c.start + (b - c.in) / c.speed;
      if (t >= c.start - EPS && t <= c.start + c.duration + EPS) times.push(Math.round(t * 1000) / 1000);
    });
    if (!times.length) return S().showToast('박자를 찾지 못했어요');
    S().update((p) => {
      p.markers = [...(p.markers ?? []).filter((x) => !x.beat), ...times.map((t) => ({ t, beat: true }))].sort((a, b) => a.t - b.t);
    });
    S().showToast(`박자 ${times.length}개를 찾았어요 (빠르기 ${Math.round(bpm)} BPM)`);
  } catch (e) {
    console.error(e);
    S().showToast('박자를 찾지 못했어요');
  } finally {
    S().setBusy(null);
  }
}

/** splits the main-track clips at every beat (or marker if there are no beats) */
export function cutAtBeats() {
  const pts = beatTimes().length ? beatTimes() : markerTimes();
  if (!pts.length) return S().showToast('먼저 음악을 골라 "박자 찾기"를 눌러 주세요');
  let n = 0;
  S().update((p) => {
    const main = p.tracks.find((t) => t.kind === 'video');
    if (!main) return;
    for (const t of pts) {
      const c = main.clips.find((x) => t > x.start + EPS && t < x.start + x.duration - EPS);
      if (c && splitClip(p, c.id, t)) n++;
    }
  });
  S().showToast(n ? `${n}곳을 박자에 맞춰 잘랐어요` : '자를 곳이 없어요');
}

/** changes each main-track clip's length so every cut lands on a beat (photos and videos) */
export function fitClipsToBeats() {
  const beats = beatTimes().length ? beatTimes() : markerTimes();
  if (!beats.length) return S().showToast('먼저 음악을 골라 "박자 찾기"를 눌러 주세요');
  let n = 0;
  S().update((p) => {
    const main = p.tracks.find((t) => t.kind === 'video');
    if (!main) return;
    closeGaps(main);
    let cursor = 0;
    for (const c of main.clips) {
      const maxD = maxDuration(p, c);
      const want = cursor + c.duration;
      const ok = beats.filter((b) => b > cursor + 0.2 && b <= cursor + maxD + EPS);
      if (ok.length) {
        const best = ok.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
        if (Math.abs(best - want) > EPS) n++;
        c.duration = best - cursor;
        c.fadeIn = Math.min(c.fadeIn, c.duration / 2);
        c.fadeOut = Math.min(c.fadeOut, c.duration / 2);
      }
      c.start = cursor;
      cursor += c.duration;
    }
    followMain(S().project!, p);
  });
  S().showToast(n ? `클립 ${n}개의 길이를 박자에 맞췄어요` : '이미 박자에 맞아요');
}
