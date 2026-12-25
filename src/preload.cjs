const { contextBridge, ipcRenderer: ipc, webUtils } = require('electron');
ipc.on('screen', (e) => window.postMessage('sadnji:screen', '*', e.ports)); // a port cannot cross the bridge, so the page gets it as a message from itself
const call = (n) => (...a) => ipc.invoke(n, ...a);
contextBridge.exposeInMainWorld('bridge', {
  info: call('info'), pickProject: call('pick'), beginProject: call('pick:begin'), run: call('run'), stop: call('stop'), keep: call('keep'), discard: call('discard'),
  mixLook: call('mix:look'), mixCheck: call('mix:check'), mixBest: call('mix:best'), mixStop: call('mix:stop'), mixSave: call('mix:save'), mixClash: call('mix:clash'), mixSettle: call('mix:settle'), mixForget: call('mix:forget'),
  hubList: call('hub:list'), hubSearch: call('hub:search'), agentGet: call('agent:get'), modelOn: call('model:on'), modelList: call('model:list'), modelPick: call('model:pick'), accList: call('acc:list'), accPick: call('acc:pick'), accAdd: call('acc:add'), duoSend: call('duo:send'), duoStop: call('duo:stop'), duoAgain: call('duo:again'), duoMerge: call('duo:merge'), duoPlace: call('duo:place'), duoUndo: call('duo:undo'), duoLink: call('duo:link'), duoUnlink: call('duo:unlink'), onDuo: (f) => ipc.on('duo', (_, e) => f(e)), hubAbout: call('hub:about'), secTools: call('sec:tools'), secScan: call('sec:scan'), mixAudit: call('mix:audit'),
  qList: call('q:list'), qOpen: call('q:open'), qWhere: call('q:where'), qStart: call('q:start'), qStop: call('q:stop'), qAnswer: call('q:answer'), qClear: call('q:clear'), qAccept: call('q:accept'), qDiff: call('q:diff'), qSave: call('q:save'), onQueue: (f) => ipc.on('queue', (_, e) => f(e)),
  fileTake: (file, bytes, look) => { const p = webUtils.getPathForFile(file); return ipc.invoke('file:take', p, p ? null : bytes, file.name, look); },
  usage: call('usage'), termOpen: call('term:open'), termAway: call('term:away'), termOutside: call('term:outside'),
  termWrite: (id, d) => ipc.send('term:write', id, d), termResize: (id, c, r) => ipc.send('term:resize', id, c, r), termClose: (id) => ipc.send('term:close', id),
  machState: call('mach:state'), machList: call('mach:list'), machUse: call('mach:use'), machPower: call('mach:power'), machCheck: call('mach:check'), machForge: call('mach:forge'), machForget: call('mach:forget'), machAgain: call('mach:again'), machBring: call('mach:bring'), machAllow: call('mach:allow'), onForging: (f) => ipc.on('forging', (_, e) => f(e)), machMake: call('mach:make'), machPod: call('mach:pod'), clip: call('clip'), onMaking: (f) => ipc.on('making', (_, e) => f(e)),
  machScreen: call('mach:screen'),
  onProject: (f) => ipc.on('project', (_, e) => f(e)), onWhere: (f) => ipc.on('where', (_, e) => f(e)), onShell: (f) => ipc.on('shell', (_, e) => f(e)),
  onRun: (f) => ipc.on('run', (_, e) => f(e)), onTerm: (f) => ipc.on('term', (_, e) => f(e)), onInstall: (f) => ipc.on('install', (_, e) => f(e)),
  test: process.argv.includes('--sadnji-test'),
});
