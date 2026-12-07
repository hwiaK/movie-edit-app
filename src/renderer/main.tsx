import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { useStore } from './model/store';
import * as actions from './lib/actions';
import { runExport } from './render/exporter';
import { builtinTemplates } from './templates/builtin';
import { projectFromTemplate, templateFromProject, parseTemplate } from './templates/apply';
import { importFiles } from './lib/mediaImport';
import './styles/app.css';

// hooks for the automated smoke test (scripts/smoke-test.mjs)
(window as unknown as { __moa: unknown }).__moa = { store: useStore, actions, builtinTemplates, projectFromTemplate, templateFromProject, parseTemplate, importFiles };
(window as unknown as { __moaExport: unknown }).__moaExport = runExport;

createRoot(document.getElementById('root')!).render(<App />);
