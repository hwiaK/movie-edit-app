import React from 'react';

// Movie Edit App's own line icon set (24x24, 1.8 stroke).
const P: Record<string, React.ReactNode> = {
  play: <path d="M7 5v14l12-7z" fill="currentColor" stroke="none" />,
  pause: <><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" /><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" /></>,
  blade: <g transform="rotate(-38 12 12)"><rect x="2.5" y="7" width="19" height="10" rx="1.6" /><path d="M7.5 12h9" /><circle cx="6.3" cy="12" r="1.3" /><circle cx="17.7" cy="12" r="1.3" /></g>,
  split: <><path d="M12 3v18" /><path d="M5 8l4 4-4 4" /><path d="M19 8l-4 4 4 4" /></>,
  trash: <><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /></>,
  undo: <><path d="M9 14L4 9l5-5" /><path d="M4 9h11a5 5 0 010 10h-3" /></>,
  redo: <><path d="M15 14l5-5-5-5" /><path d="M20 9H9a5 5 0 000 10h3" /></>,
  plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
  media: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M10 9.5v5l4.5-2.5z" fill="currentColor" /></>,
  audio: <><path d="M9 18V6l11-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></>,
  text: <><path d="M5 6V4h14v2" /><path d="M12 4v16" /><path d="M9 20h6" /></>,
  background: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M4 16.5L14.5 5.5M9.5 18.5L20 7.5" /></>,
  board: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M3 9.5h18M9 9.5V20" /></>,
  kTable: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M3 9.5h18M3 14.8h18M9.5 9.5V20" /></>,
  kList: <><rect x="3.5" y="5" width="4" height="4" rx="1" /><rect x="3.5" y="15" width="4" height="4" rx="1" /><path d="M10.5 7h10M10.5 17h10" /></>,
  kSteps: <><circle cx="5" cy="12" r="2.5" /><circle cx="12" cy="12" r="2.5" /><circle cx="19" cy="12" r="2.5" /><path d="M7.5 12h2M14.5 12h2" /></>,
  kBars: <><path d="M4 20h16" /><rect x="5.5" y="12" width="3" height="8" rx="0.8" /><rect x="10.5" y="7" width="3" height="13" rx="0.8" /><rect x="15.5" y="4" width="3" height="16" rx="0.8" /></>,
  kPie: <><circle cx="12" cy="12" r="8" /><path d="M12 4v8l6.5 4.6" /></>,
  sticker: <><path d="M20 12a8 8 0 11-8-8h8z" /><path d="M20 12h-5a3 3 0 01-3-3V4" /></>,
  effect: <><path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" /><path d="M19 16l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" /></>,
  transition: <><rect x="3" y="6" width="8" height="12" rx="2" /><rect x="13" y="6" width="8" height="12" rx="2" /><path d="M9 12h6" /></>,
  filter: <><circle cx="9" cy="10" r="5" /><circle cx="15" cy="10" r="5" /><circle cx="12" cy="15" r="5" /></>,
  template: <><rect x="3" y="3" width="8" height="10" rx="2" /><rect x="13" y="3" width="8" height="6" rx="2" /><rect x="13" y="11" width="8" height="10" rx="2" /><rect x="3" y="15" width="8" height="6" rx="2" /></>,
  export: <><path d="M12 15V3" /><path d="M7 8l5-5 5 5" /><path d="M5 15v4a2 2 0 002 2h10a2 2 0 002-2v-4" /></>,
  home: <><path d="M4 11l8-7 8 7" /><path d="M6 10v10h12V10" /></>,
  search: <><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></>,
  zoomIn: <><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /><path d="M11 8v6M8 11h6" /></>,
  zoomOut: <><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /><path d="M8 11h6" /></>,
  diamond: <path d="M12 4l7 8-7 8-7-8z" />,
  speak: <><circle cx="8" cy="8" r="3.2" /><path d="M2.5 19c.6-3.6 2.8-5.5 5.5-5.5s4.9 1.9 5.5 5.5" /><path d="M15.5 6.5a4 4 0 010 5" /><path d="M18.5 4a7.5 7.5 0 010 10" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M6 11a6 6 0 0012 0" /><path d="M12 17v4" /></>,
  eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  eyeOff: <><path d="M3 3l18 18" /><path d="M10.6 5.1A10 10 0 0112 5c6 0 10 7 10 7a17 17 0 01-3 3.6M6.4 6.5C3.6 8.3 2 12 2 12s4 7 10 7a9.6 9.6 0 004.2-1" /></>,
  volume: <><path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16 9a4 4 0 010 6" /><path d="M18.5 6.5a8 8 0 010 11" /></>,
  mute: <><path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M17 9l5 6M22 9l-5 6" /></>,
  lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 018 0v4" /></>,
  unlock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 017.5-2" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3" /></>,
  paste: <><rect x="6" y="5" width="12" height="16" rx="2" /><path d="M9 5V3h6v2" /><path d="M9 11h6M9 15h4" /></>,
  prevFrame: <><path d="M6 5v14" /><path d="M18 5l-9 7 9 7z" fill="currentColor" /></>,
  nextFrame: <><path d="M18 5v14" /><path d="M6 5l9 7-9 7z" fill="currentColor" /></>,
  close: <><path d="M6 6l12 12M18 6L6 18" /></>,
  folder: <><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" /></>,
  share: <><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="M8.2 10.9l7.6-4.6M8.2 13.1l7.6 4.6" /></>,
  speed: <><path d="M12 13l4-4" /><path d="M3.5 17a9 9 0 1117 0" /></>,
  magnet: <><path d="M6 4v8a6 6 0 0012 0V4" /><path d="M6 8h4M14 8h4" /><path d="M10 4v8a2 2 0 004 0V4" /></>,
  freeze: <><path d="M12 2v20M4 7l16 10M20 7L4 17" /></>,
  reverse: <><path d="M4 12a8 8 0 1 0 2.3-5.7" /><path d="M4 4v4h4" /></>,
  detach: <><path d="M4 7h10" /><path d="M4 17h6" /><path d="M14 17l3 3 4-6" /><path d="M17 4v6" /></>,
  ratio: <><rect x="3" y="6" width="18" height="12" rx="2" /><rect x="8" y="3" width="8" height="18" rx="2" opacity=".5" /></>,
  sparkle: <><path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2z" /></>,
  check: <path d="M5 12l5 5 9-10" />,
  fullscreenExit: <><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></>,
  fullscreen: <><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></>,
  position: <><rect x="9" y="4" width="6" height="7" rx="1" fill="currentColor" /><path d="M3 16h18M3 13v6M21 13v6M12 13v6" /></>,
  skim: <><path d="M12 3v18" /><path d="M7 8l-4 4 4 4M17 8l4 4-4 4" /></>,
  record: <circle cx="12" cy="12" r="6" fill="currentColor" />,
};

export function Icon({ name, size = 18, className, title }: { name: string; size?: number; className?: string; title?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      {P[name]}
    </svg>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-label="Movie Edit App">
      <defs>
        <linearGradient id="moa-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff7a59" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="18" fill="url(#moa-g)" />
      <path d="M15 44V24c0-3 3.5-4.5 5.6-2.4L32 33l11.4-11.4C45.5 19.5 49 21 49 24v20" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="46" r="4" fill="#fff" />
    </svg>
  );
}
