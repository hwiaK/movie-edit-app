import React, { useState } from 'react';
import { useStore } from '../model/store';
import { coverOf, placePlan, SyncPlan, SyncSound } from '../lib/folderSync';
import { Media } from '../model/types';
import { fmtTime } from '../lib/util';
import { Icon } from './icons';

/** which recording was found to belong to which video; the user looks it over and puts it on the timeline */
export function SyncDialog() {
  const plan = useStore((s) => s.syncPlan);
  return plan ? <Inner plan={plan} /> : null;
}

function place(v: Media, s: SyncSound) {
  const [a, b] = coverOf(v, s);
  if (a > 0.3) return `영상 ${fmtTime(a)}부터 녹음이 있어요`;
  if (v.duration - b > 0.3) return `영상 ${fmtTime(b)}까지 녹음이 있어요`;
  return `녹음의 ${fmtTime(Math.max(0, s.offset))} 지점부터`;
}

function Inner({ plan }: { plan: SyncPlan }) {
  const set = useStore((s) => s.setSyncPlan);
  const [camera, setCamera] = useState(false);
  const close = () => set(null);
  const change = (fn: (p: SyncPlan) => void) => { const n = { ...plan, rows: plan.rows.map((r) => ({ ...r, sounds: r.sounds.map((s) => ({ ...s })) })) }; fn(n); set(n); };
  const found = plan.rows.filter((r) => r.sounds.length).length;
  const n = plan.rows.filter((r) => r.on).length;
  return (
    <div className="modal-bg">
      <div className="modal sync-modal">
        <button className="modal-x" onClick={close} title="타임라인에 넣지 않고 닫기"><Icon name="close" /></button>
        <h2>소리·영상 싱크 맞추기</h2>
        <p className="muted">{found ? `영상 ${plan.rows.length}개 중 ${found}개에 맞는 녹음을 찾았어요.` : '영상에 맞는 녹음을 찾지 못했어요. 카메라에 녹음과 같은 소리가 들어 있어야 맞출 수 있어요.'}</p>
        <div className="sync-rows">
          {plan.rows.map((r, i) => (
            <div key={r.media.id} className={`sync-row ${r.on ? '' : 'off'}`}>
              <label className="check sync-video">
                <input type="checkbox" checked={r.on} onChange={() => change((p) => { p.rows[i].on = !p.rows[i].on; })} />
                <span className="sync-thumb" style={{ backgroundImage: r.media.thumb ? `url(${r.media.thumb})` : undefined }} />
                <span className="sync-name"><b>{r.media.name}</b><small className="muted">{fmtTime(r.media.duration)}</small></span>
              </label>
              {r.sounds.map((s, k) => (
                <label key={s.media.id} className="check sync-sound">
                  <input type="checkbox" disabled={!r.on} checked={s.on} onChange={() => change((p) => { p.rows[i].sounds[k].on = !p.rows[i].sounds[k].on; })} />
                  <Icon name="mic" size={14} />
                  <span className="sync-name"><b>{s.media.name}</b><small className="muted">{place(r.media, s)}</small>
                    {s.together && <small className="warn">영상에서는 안 들려서, 함께 녹음한 파일과 같은 자리에 넣어요. 들어 보고 확인해 주세요</small>}
                    {s.drift > 0.04 && <small className="warn">중간에 조금 어긋나는 곳이 있을 수 있어요. 들어 보고 확인해 주세요</small>}
                  </span>
                </label>
              ))}
              {!r.sounds.length && <p className="sync-none">{r.media.hasAudio ? '맞는 녹음을 찾지 못해서 카메라 소리 그대로 넣어요' : '영상에 소리가 없어서 맞출 수 없어요'}</p>}
            </div>
          ))}
        </div>
        {plan.loose.length > 0 && <p className="hint">어느 영상과도 맞지 않은 소리: {plan.loose.map((m) => m.name).join(', ')} (미디어 칸에 있어요)</p>}
        {found > 0 && (
          <label className="check"><input type="checkbox" checked={!camera} onChange={() => setCamera(!camera)} /> <span>카메라 소리 끄기 <small className="muted">· 녹음한 소리만 들려요. 녹음이 없는 부분은 카메라 소리를 써요</small></span></label>
        )}
        <button className="wide-btn primary" disabled={!n} onClick={() => placePlan(plan, camera)}>영상 {n}개 타임라인에 넣기</button>
      </div>
    </div>
  );
}
