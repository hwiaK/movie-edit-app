import { useStore } from '../model/store';
import { rootProject } from './compound';
import { previewCanvasRef } from '../ui/Preview';

let timer: ReturnType<typeof setTimeout> | undefined;

function thumbnail(): string | null {
  const c = previewCanvasRef.current;
  if (!c || !c.width) return null;
  try {
    const t = document.createElement('canvas');
    const k = 360 / Math.max(c.width, c.height);
    t.width = Math.round(c.width * k);
    t.height = Math.round(c.height * k);
    t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height);
    return t.toDataURL('image/jpeg', 0.7);
  } catch {
    return null;
  }
}

export async function saveNow() {
  clearTimeout(timer);
  const s = useStore.getState();
  if (!s.project) return;
  // inside an open compound clip: save the whole project with the compound's edits merged in
  const nested = s.nest.length > 0;
  const root = nested ? rootProject(s.project) : s.project;
  const p = { ...root, thumbnail: (nested ? null : thumbnail()) ?? root.thumbnail ?? null };
  await window.moa.saveProject(p.id, JSON.stringify(p));
  if (useStore.getState().project?.updatedAt === s.project.updatedAt) useStore.setState({ dirty: false });
}

/** saves the open project a moment after every change */
export function startAutosave() {
  return useStore.subscribe((s, prev) => {
    if (s.project && s.project !== prev.project && s.dirty) {
      clearTimeout(timer);
      timer = setTimeout(saveNow, 1200);
    }
  });
}
