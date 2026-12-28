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
import * as transcript from './lib/transcript';
import './styles/app.css';

// hooks for the automated smoke test (scripts/smoke-test.mjs)
(window as unknown as { __moa: unknown }).__moa = { store: useStore, actions, builtinTemplates, projectFromTemplate, templateFromProject, parseTemplate, importFiles };
(window as unknown as { __moaExport: unknown }).__moaExport = runExport;
(window as unknown as { __moaCollectAudio: unknown }).__moaCollectAudio = collectAudio;
(window as unknown as { __moaCaptions: unknown }).__moaCaptions = { autoCaptions, useTestRecognizer };
(window as unknown as { __moaShorts: unknown }).__moaShorts = { shortProject };
(window as unknown as { __moaAutoEdit: unknown }).__moaAutoEdit = { ...autoedit, ...transcript };
(window as unknown as { __moaBeats: unknown }).__moaBeats = beats;
(window as unknown as { __moaBoards: unknown }).__moaBoards = { parseBoardText, defaultBoard };

createRoot(document.getElementById('root')!).render(<App />);
