import { EFFECTS, TEXT_PRESETS } from './model/defaults';
import { STICKERS, STICKERS_3D, stickerUrl } from './model/stickers';
import * as beats from './lib/beats';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { useStore } from './model/store';
import * as actions from './lib/actions';
import { collectAudio, runExport } from './render/exporter';
import { autoCaptions, useTestRecognizer } from './lib/captions';
import { builtinTemplates } from './templates/builtin';
import { projectFromTemplate, templateFromProject, parseTemplate } from './templates/apply';
import { importFiles } from './lib/mediaImport';
import { parseBoardText } from './lib/boardParse';
import { defaultBoard } from './lib/boards';
import { shortProject } from './lib/shorts';
import * as autoedit from './lib/autoedit';
import * as captionLines from './lib/captionLines';
import * as transcript from './lib/transcript';
import './styles/app.css';

// hooks for the automated smoke test (scripts/smoke-test.mjs)
(window as unknown as { __moa: unknown }).__moa = { store: useStore, actions, builtinTemplates, projectFromTemplate, templateFromProject, parseTemplate, importFiles };
(window as unknown as { __moaExport: unknown }).__moaExport = runExport;
(window as unknown as { __moaCollectAudio: unknown }).__moaCollectAudio = collectAudio;
(window as unknown as { __moaCaptions: unknown }).__moaCaptions = { autoCaptions, useTestRecognizer };
(window as unknown as { __moaShorts: unknown }).__moaShorts = { shortProject };
(window as unknown as { __moaAutoEdit: unknown }).__moaAutoEdit = { ...autoedit, ...transcript, ...captionLines };
(window as unknown as { __moaBeats: unknown }).__moaBeats = beats;
(window as unknown as { __moaBoards: unknown }).__moaBoards = { parseBoardText, defaultBoard };
(window as unknown as { __moaStickers: unknown }).__moaStickers = () => [...STICKERS, ...STICKERS_3D].map((s) => ({ id: s.id, url: stickerUrl(s.id) }));
(window as unknown as { __looks: unknown }).__looks = () => TEXT_PRESETS.map((p) => [p.id, p.name]);
(window as unknown as { __fx: unknown }).__fx = () => EFFECTS.map((e) => e.id);

createRoot(document.getElementById('root')!).render(<App />);
