import { contextBridge, ipcRenderer, webUtils } from 'electron';

const api = {
  openMedia: (): Promise<string[]> => ipcRenderer.invoke('dialog:openMedia'),
  pickFolder: (): Promise<{ folder: string; files: string[] } | null> => ipcRenderer.invoke('media:pickFolder'),
  expandPaths: (paths: string[]): Promise<{ folder: string; files: string[] }> => ipcRenderer.invoke('media:expand', paths),
  matchSound: (videos: string[], audios: string[]): Promise<{ video: number; audio: number; offset: number; speed: number; sure: number; ok: boolean; drift: number }[]> => ipcRenderer.invoke('media:matchSound', videos, audios),
  onMatchProgress: (cb: (p: number) => void) => {
    const fn = (_: unknown, p: number) => cb(p);
    ipcRenderer.on('media:matchProgress', fn);
    return () => { ipcRenderer.removeListener('media:matchProgress', fn); };
  },
  audioCopy: (file: string): Promise<string> => ipcRenderer.invoke('media:audioCopy', file),
  probe: (file: string) => ipcRenderer.invoke('media:probe', file),
  makeProxy: (file: string): Promise<string> => ipcRenderer.invoke('media:proxy', file),
  makeReverse: (file: string, inT: number, outT: number): Promise<string> => ipcRenderer.invoke('media:reverse', file, inT, outT),
  makeSpeedCurve: (file: string, inT: number, outT: number, points: number[], fps: number): Promise<string> => ipcRenderer.invoke('media:speedCurve', file, inT, outT, points, fps),
  stabilize: (file: string, inT: number, outT: number, strength: number): Promise<string> => ipcRenderer.invoke('media:stabilize', file, inT, outT, strength),
  lutList: (): Promise<{ id: string; name: string }[]> => ipcRenderer.invoke('lut:list'),
  lutRead: (id: string): Promise<{ size: number; data: Float32Array } | null> => ipcRenderer.invoke('lut:read', id),
  lutAdd: (paths: string[]): Promise<{ added: { id: string; name: string }[]; failed: string[] }> => ipcRenderer.invoke('lut:add', paths),
  lutImport: (): Promise<{ added: { id: string; name: string }[]; failed: string[] }> => ipcRenderer.invoke('lut:import'),
  lutRemove: (id: string): Promise<void> => ipcRenderer.invoke('lut:remove', id),
  applyLut: (file: string, inT: number, outT: number, lutId: string, strength: number): Promise<string> => ipcRenderer.invoke('media:applyLut', file, inT, outT, lutId, strength),
  ttsVoices: (): Promise<{ id: string; name: string; lang: string }[]> => ipcRenderer.invoke('tts:voices'),
  ttsSpeak: (text: string, voice: string, rate: number): Promise<string> => ipcRenderer.invoke('tts:speak', text, voice, rate),
  filmstrip: (file: string): Promise<{ path: string; count: number; interval: number; cols: number; rows: number; tileH: number }> => ipcRenderer.invoke('media:filmstrip', file),
  makeAudioFx: (file: string, preset: string, denoise: boolean): Promise<string> => ipcRenderer.invoke('media:audioFx', file, preset, denoise),
  writeBinary: (name: string, data: ArrayBuffer): Promise<string> => ipcRenderer.invoke('media:writeBinary', name, data),
  toWav: (file: string): Promise<string> => ipcRenderer.invoke('media:toWav', file),
  convertHeic: (file: string): Promise<string> => ipcRenderer.invoke('media:heic', file),
  missingFiles: (files: string[]): Promise<string[]> => ipcRenderer.invoke('media:missing', files),
  whereNow: (files: string[]): Promise<{ moved: Record<string, string>; missing: string[]; unplugged: string[] }> => ipcRenderer.invoke('media:whereNow', files),
  findInFolder: (files: string[]): Promise<Record<string, string> | null> => ipcRenderer.invoke('media:findInFolder', files),
  /** the window is about to close: save, then call the given function */
  onClosing: (cb: () => Promise<void>) => {
    ipcRenderer.on('app:closing', () => { cb().catch(() => {}).finally(() => ipcRenderer.send('app:saved')); });
  },
  onProxyProgress: (cb: (p: { file: string; progress: number }) => void) => {
    const fn = (_: unknown, p: { file: string; progress: number }) => cb(p);
    ipcRenderer.on('media:proxyProgress', fn);
    return () => { ipcRenderer.removeListener('media:proxyProgress', fn); };
  },

  saveExportDialog: (name: string): Promise<string | null> => ipcRenderer.invoke('dialog:saveExport', name),
  exportStart: (opts: unknown) => ipcRenderer.invoke('export:start', opts),
  timelinePcm: (duration: number, segs: unknown[]): Promise<Float32Array | null> => ipcRenderer.invoke('audio:timelinePcm', duration, segs),
  exportAudioOnly: (outPath: string, duration: number, segs: unknown[]): Promise<boolean> => ipcRenderer.invoke('export:audioOnly', outPath, duration, segs),
  exportFrame: (frame: Uint8Array) => ipcRenderer.invoke('export:frame', frame),
  exportFinish: () => ipcRenderer.invoke('export:finish'),
  exportCancel: () => ipcRenderer.invoke('export:cancel'),
  decoderOpen: (id: string, o: unknown) => ipcRenderer.invoke('decoder:open', id, o),
  decoderRead: (id: string): Promise<Uint8Array | null> => ipcRenderer.invoke('decoder:read', id),
  decoderClose: (id: string) => ipcRenderer.invoke('decoder:close', id),

  listProjects: () => ipcRenderer.invoke('project:list'),
  saveProject: (id: string, json: string) => ipcRenderer.invoke('project:save', id, json),
  loadProject: (id: string): Promise<string> => ipcRenderer.invoke('project:load', id),
  deleteProject: (id: string) => ipcRenderer.invoke('project:delete', id),

  listTemplates: (): Promise<string[]> => ipcRenderer.invoke('template:list'),
  saveTemplate: (id: string, json: string) => ipcRenderer.invoke('template:save', id, json),
  deleteTemplate: (id: string) => ipcRenderer.invoke('template:delete', id),
  exportTemplateFile: (name: string, json: string): Promise<boolean> => ipcRenderer.invoke('template:exportFile', name, json),
  importTemplateFiles: (): Promise<string[]> => ipcRenderer.invoke('template:importFile'),

  saveText: (name: string, ext: string, text: string): Promise<boolean> => ipcRenderer.invoke('file:saveText', name, ext, text),
  saveBinary: (name: string, ext: string, data: ArrayBuffer): Promise<string | null> => ipcRenderer.invoke('file:saveBinary', name, ext, data),
  openText: (ext: string): Promise<string | null> => ipcRenderer.invoke('file:openText', ext),
  readCaptions: (p: string): Promise<string> => ipcRenderer.invoke('file:readCaptions', p),
  showItem: (p: string) => ipcRenderer.invoke('shell:showItem', p),
  appVersion: (): Promise<string> => ipcRenderer.invoke('app:version'),
  checkUpdate: (): Promise<{ version: string; notes: string; pageUrl: string; assetUrl: string | null; assetName: string | null } | null> =>
    ipcRenderer.invoke('update:check'),
  installUpdate: (info: unknown): Promise<string> => ipcRenderer.invoke('update:install', info),
  onUpdateProgress: (cb: (p: number) => void) => {
    const fn = (_: unknown, p: number) => cb(p);
    ipcRenderer.on('update:progress', fn);
    return () => { ipcRenderer.removeListener('update:progress', fn); };
  },
  peaks: (file: string): Promise<Uint8Array> => ipcRenderer.invoke('media:peaks', file),
  claudeKeyStatus: (): Promise<{ hasKey: boolean; hint: string }> => ipcRenderer.invoke('claude:keyStatus'),
  claudeSetKey: (key: string | null): Promise<{ hasKey: boolean; hint: string }> => ipcRenderer.invoke('claude:setKey', key),
  claudeOpenConsole: () => ipcRenderer.invoke('claude:openConsole'),
  claudePickShorts: (ask: unknown): Promise<{ picks?: { start: number; end: number; title: string; reason: string }[]; error?: string }> => ipcRenderer.invoke('claude:pickShorts', ask),
  aiStatus: (): Promise<{ chatgpt: { on: boolean; email: string; plan: boolean }; claude: { hasKey: boolean; hint: string }; gemini: { hasKey: boolean; hint: string } }> => ipcRenderer.invoke('ai:status'),
  aiModels: (provider: string): Promise<{ models?: { id: string; name: string }[]; error?: string }> => ipcRenderer.invoke('ai:models', provider),
  aiAsk: (provider: string, prompt: string, model?: string): Promise<{ text?: string; error?: string }> => ipcRenderer.invoke('ai:ask', provider, prompt, model),
  aiSetGeminiKey: (key: string | null): Promise<{ hasKey: boolean; hint: string }> => ipcRenderer.invoke('ai:setGeminiKey', key),
  aiOpen: (page: string) => ipcRenderer.invoke('ai:open', page),
  chatgptSignIn: (): Promise<{ ok?: boolean; error?: string }> => ipcRenderer.invoke('ai:chatgptSignIn'),
  chatgptCancel: () => ipcRenderer.invoke('ai:chatgptCancel'),
  chatgptSignOut: (): Promise<{ revoked: boolean }> => ipcRenderer.invoke('ai:chatgptSignOut'),
  levels: (file: string): Promise<Float32Array> => ipcRenderer.invoke('media:levels', file),
  hiss: (file: string): Promise<Uint8Array> => ipcRenderer.invoke('media:hiss', file),
  beats: (file: string): Promise<{ bpm: number; beats: number[] }> => ipcRenderer.invoke('media:beats', file),
  editText: (cmd: string) => ipcRenderer.invoke('edit:text', cmd),
  clipboardText: (): Promise<string> => ipcRenderer.invoke('edit:clipboard'),
  onMenuCommand: (cb: (cmd: string) => void) => {
    const fn = (_: unknown, cmd: string) => cb(cmd);
    ipcRenderer.on('menu:command', fn);
    return () => { ipcRenderer.removeListener('menu:command', fn); };
  },
  pathForFile: (f: File): string => webUtils.getPathForFile(f),
  saveProjectFile: (json: string, name: string, archive: boolean): Promise<string | null> => ipcRenderer.invoke('projectfile:save', json, name, archive),
  openProjectFile: (file?: string): Promise<{ json: string; file: string; missing: number } | null> => ipcRenderer.invoke('projectfile:open', file),
  pendingProjectFile: (): Promise<string | null> => ipcRenderer.invoke('projectfile:pending'),
  onProjectFileOpen: (cb: (file: string) => void) => {
    const fn = (_: unknown, f: string) => cb(f);
    ipcRenderer.on('projectfile:openRequest', fn);
    return () => { ipcRenderer.removeListener('projectfile:openRequest', fn); };
  },
  onProjectFileProgress: (cb: (label: string) => void) => {
    const fn = (_: unknown, l: string) => cb(l);
    ipcRenderer.on('projectfile:progress', fn);
    return () => { ipcRenderer.removeListener('projectfile:progress', fn); };
  },
  platform: process.platform,
};

contextBridge.exposeInMainWorld('moa', api);
export type MoaApi = typeof api;
