const { app, BrowserWindow, dialog, ipcMain, protocol, shell, Menu, session, screen } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { root, resource, types } = require('./paths.cjs');
const files = require('./files.cjs');
const images = require('./images.cjs');
const { createAssociations, executablePath } = require('./associations.cjs');
const associations = createAssociations();

protocol.registerSchemesAsPrivileged([{ scheme: 'mdreader', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
app.setName('纸间');
app.setAppUserModelId('MdReader.Zhijian.Desktop');
app.setPath('userData', process.env.MDREADER_PROFILE ? path.resolve(process.env.MDREADER_PROFILE) : path.join(app.getPath('appData'), 'MdReader-Zhijian'));
const windows = new Map();
// Each open file has exactly one editor, including while its window is loading.
const owners = new Map();
const defaults = {workspace:'', imageRoot:''};
const prefsFile = path.join(app.getPath('userData'), 'workspace.json');
const filters = [{ name: 'Markdown 文档', extensions: ['md', 'markdown', 'mdown', 'mkd', 'txt'] }];
const inputPaths = args => args.filter(s => !s.startsWith('-') && files.markdown.test(s));

async function setup() {
  const library = path.join(app.getPath('userData'), '我的笔记本');
  const marker = path.join(app.getPath('userData'), '.examples-initialized');
  await fs.mkdir(library, { recursive: true });
  if (!(await fs.stat(marker).catch(() => null))) {
    const examples = require('../src/examples.json');
    for (const [rel, contents] of Object.entries(examples)) {
      const dest = path.join(library, rel);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, contents, { flag: 'wx' }).catch(e => { if (e.code !== 'EEXIST') throw e; });
    }
    await fs.copyFile(path.join(root, 'assets/alpine-lake.jpg'), path.join(library, '旅行手记/alpine-lake.jpg'), require('node:fs').constants.COPYFILE_EXCL).catch(e => { if (e.code !== 'EEXIST') throw e; });
    await fs.writeFile(marker, '1');
  }
  defaults.workspace = library;
  try {
    const saved = JSON.parse(await fs.readFile(prefsFile, 'utf8'));
    if (typeof saved.imageRoot === 'string' && path.isAbsolute(saved.imageRoot)) defaults.imageRoot = saved.imageRoot;
    if ((await fs.stat(saved.root)).isDirectory()) defaults.workspace = saved.root;
  } catch {}
}
async function library({workspace,imageRoot}) {
  return { name: path.basename(workspace) || workspace, items: await files.list(workspace), imageRoot };
}
async function persistPaths(state, workspace, imageRoot) {
  await files.write(prefsFile, Buffer.from(JSON.stringify({ root:workspace, imageRoot })));
  Object.assign(defaults,{workspace,imageRoot});
  Object.assign(state,{workspace,imageRoot});
}
async function documentId(file) {
  if (!file || !files.markdown.test(file)) throw new Error('请选择 Markdown 或纯文本文件。');
  return files.register(await fs.realpath(file));
}
function release(state, id) {
  if (owners.get(id) === state) owners.delete(id);
}
function releaseAll(state) {
  for (const [id, owner] of owners) if (owner === state) owners.delete(id);
}
function focusDocument(state, id) {
  const {win} = state;
  if (win.isMinimized()) win.restore();
  if (state.ready) {
    win.show();
    win.focus();
    win.webContents.send('mdreader:activate',id);
  }
}
async function readDocument(state, id) {
  const owner = owners.get(id);
  if (owner && owner !== state) {
    focusDocument(owner,id);
    return null;
  }
  if (state.win.isDestroyed()) return null;
  owners.set(id,state);
  try { return await files.read(id,state.workspace); }
  catch (error) {
    if (!owner) release(state,id);
    throw error;
  }
}
function openDocument(id, state, asTab = false) {
  const owner = owners.get(id);
  if (owner && owner === state) return {activateId:id};
  if (owner) {
    focusDocument(owner,id);
    return null;
  }
  // Reuse an empty editor for the first file, then honour the chosen open mode.
  if (state && (asTab || ![...owners.values()].includes(state))) return readDocument(state,id);
  createWindow(state || defaults,{initialId:id});
  return null;
}
function bind(name, fn) {
  ipcMain.handle('mdreader:' + name, async (event, ...args) => {
    const state = windows.get(event.sender);
    if (!state || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== 'mdreader://editor/index.html') throw new Error('无效的窗口。');
    return fn(state,...args);
  });
}
function handlers() {
  bind('init', async state => {
    const {workspace,imageRoot,initialId,restore} = state;
    if (restore) return library(state);
    const data = { name:path.basename(workspace) || workspace, items:[], imageRoot };
    if (!initialId) return data;
    try {
      // Ctrl+K lists the workspace on demand. A shell open only needs its target.
      return { ...data, document:await readDocument(state,initialId) };
    } catch (e) {
      release(state,initialId);
      return { ...data, error:e.message };
    }
  });
  bind('ready', state => { state.ready = true; });
  bind('list', library);
  bind('read', readDocument);
  bind('release', release);
  bind('open', async (state, asTab) => {
    const {win} = state;
    const { filePaths } = await dialog.showOpenDialog(win, { title: '打开 Markdown 文件', properties: ['openFile','multiSelections'], filters });
    const documents = [];
    for (const file of filePaths) {
      try {
        const doc = await openDocument(await documentId(file),state,asTab);
        if (doc) documents.push(doc);
      }
      catch (error) { documents.push({ error:path.basename(file)+'：'+error.message }); }
    }
    return documents;
  });
  bind('drop', async (state,file,asTab) => openDocument(await documentId(file),state,asTab));
  bind('folder', async state => {
    const {win,imageRoot} = state;
    const { filePaths } = await dialog.showOpenDialog(win, { title: '打开工作区文件夹', properties: ['openDirectory'] });
    if (!filePaths[0]) return;
    const chosen = await fs.realpath(filePaths[0]);
    const items = await files.list(chosen);
    await persistPaths(state, chosen, imageRoot);
    releaseAll(state);
    return { name: path.basename(chosen) || chosen, items, imageRoot };
  });
  bind('imageRoot', async (state, reset) => {
    const {win,workspace,imageRoot} = state;
    if (reset) await persistPaths(state, workspace, '');
    else {
      const {filePaths} = await dialog.showOpenDialog(win, { title:'选择图片根目录', defaultPath:imageRoot || workspace, properties:['openDirectory'] });
      if (filePaths[0]) await persistPaths(state, workspace, await fs.realpath(filePaths[0]));
    }
    return state.imageRoot;
  });
  bind('new', async (state, name, sibling) => {
    const {workspace} = state;
    if (typeof name !== 'string' || !name.trim() || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) throw new Error('请输入有效的文件名。');
    const dir = sibling && files.within(workspace, files.locate(sibling)) ? path.dirname(files.locate(sibling)) : workspace;
    const file = path.join(dir, files.markdown.test(name) ? name : name + '.md');
    try { await fs.writeFile(file, '', { flag: 'wx' }); } catch (e) { if (e.code === 'EEXIST') throw new Error('此目录中已有同名文件。'); throw e; }
    return readDocument(state,await documentId(file));
  });
  bind('save', (state,doc) => {
    if (owners.get(doc.id)!==state) throw new Error('文档已在当前窗口关闭。');
    return files.write(files.locate(doc.id), files.encode(doc), doc.revision);
  });
  bind('saveAs', async (state,doc) => {
    const {win,workspace} = state;
    if (owners.get(doc.id)!==state) throw new Error('文档已在当前窗口关闭。');
    const { filePath } = await dialog.showSaveDialog(win, { title: '文档另存为', defaultPath: path.join(path.dirname(files.locate(doc.id)), doc.name), filters });
    if (!filePath) return;
    const target = await fs.realpath(filePath).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return filePath;
    });
    const id = files.register(target);
    if (id !== doc.id && owners.has(id)) throw new Error('目标文档已在其他标签页或窗口中打开，请先关闭该文档。');
    owners.set(id,state);
    try {
      await files.write(target, files.encode(doc), id === doc.id ? doc.revision : undefined);
      const copy = await files.read(id, workspace);
      if (id !== doc.id) release(state,doc.id);
      return copy;
    } catch (error) {
      if (id !== doc.id) release(state,id);
      throw error;
    }
  });
  bind('attach', async ({win,workspace,imageRoot}, id, frontMatter) => {
    const { filePaths } = await dialog.showOpenDialog(win, { title: '插入图片', properties: ['openFile'], filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'] }] });
    if (!filePaths[0]) return;
    const location = images.context(files.locate(id), workspace, imageRoot, frontMatter);
    if (location.custom && files.within(location.root, filePaths[0])) {
      return '/' + path.relative(location.root, filePaths[0]).split(path.sep).map(encodeURIComponent).join('/');
    }
    const dir = location.dir;
    if (files.within(dir, filePaths[0])) return path.relative(dir, filePaths[0]).split(path.sep).map(encodeURIComponent).join('/');
    const attachments = path.join(dir, 'attachments');
    await fs.mkdir(attachments, { recursive: true });
    const name = randomUUID().slice(0, 8) + '-' + path.basename(filePaths[0]);
    await fs.copyFile(filePaths[0], path.join(attachments, name));
    return 'attachments/' + encodeURIComponent(name);
  });
  bind('reveal', ({workspace}) => shell.openPath(workspace));
  bind('defaultApps', async () => {
    if (!app.isPackaged) throw new Error('请在打包后的纸间中设置文件关联。');
    await associations.register(executablePath());
    const windows11 = Number(require('node:os').release().split('.')[2]) >= 22000;
    await shell.openExternal('ms-settings:defaultapps' + (windows11 ? '?registeredAppUser=Interleaf' : ''));
  });
  bind('link', async (_state,href) => {
    const url = new URL(href);
    if (['https:', 'http:', 'mailto:'].includes(url.protocol)) await shell.openExternal(url.href);
  });
  bind('print', ({win}) => { win.webContents.print({ printBackground: true }); });
  bind('window', (state,action) => {
    const {win} = state;
    if (action === 'new') createWindow(state);
    if (action === 'min') win.minimize();
    if (action === 'max') win.isMaximized() ? win.unmaximize() : win.maximize();
    if (action === 'close') win.close();
  });
  bind('closed', state => { state.canClose = true; state.win.close(); });
}
async function serve(request) {
  const url = new URL(request.url);
  if (url.host !== 'editor') return new Response(null, { status: 404 });
  let file;
  try {
    if (url.pathname.startsWith('/media/')) {
      const [, , id, context, ...parts] = url.pathname.split('/');
      const owner = owners.get(id);
      if (!owner) return new Response(null, { status: 404 });
      const {workspace,imageRoot} = owner;
      const doc = files.locate(id);
      let reference = url.searchParams.get('src'), override = url.searchParams.get('root');
      if (context) {
        // Relative URLs are normalized by Chromium before the protocol handler sees them.
        const absolute = path.join(path.parse(doc).root, ...parts.map(decodeURIComponent));
        reference = encodeURIComponent(path.relative(path.dirname(doc), absolute));
        override = decodeURIComponent(context.slice(context.indexOf('~') + 1));
      }
      if (!reference) return new Response(null, { status:400 });
      const image = await images.resolveImage(reference, images.context(doc, workspace, imageRoot, override));
      if (!image) return new Response(null, { status:404 });
      return new Response(image.bytes, { headers:{ 'Content-Type':image.type, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'" } });
    }
    file = resource(decodeURIComponent(url.pathname));
    if (!file) return new Response(null, { status: 404 });
    return new Response(await fs.readFile(file), { headers: { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' } });
  } catch { return new Response(null, { status: 404 }); }
}
function windowBounds() {
  const previous = [...windows.values()].at(-1)?.win;
  if (!previous) return {width:1320,height:880};
  const bounds = previous.getNormalBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const width = Math.min(area.width,bounds.width), height = Math.min(area.height,bounds.height);
  const x = bounds.x+32, y = bounds.y+32;
  return {
    width,height,
    x:x+width<=area.x+area.width ? Math.max(x,area.x) : area.x,
    y:y+height<=area.y+area.height ? Math.max(y,area.y) : area.y
  };
}
function createWindow({workspace,imageRoot},{initialId,restore=false} = {}) {
  const win = new BrowserWindow({ ...windowBounds(), minWidth: 700, minHeight: 480, frame: false, show: false,
    backgroundColor: '#fcfbf8', title: '纸间', icon: path.join(root, 'assets/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } });
  const state = {win,workspace,imageRoot,initialId,restore,ready:false,canClose:false};
  const contents = win.webContents;
  windows.set(contents,state);
  if (initialId) owners.set(initialId,state);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('will-frame-navigate', e => e.preventDefault());
  win.on('close', e => {
    if (!state.canClose && state.ready && !contents.isCrashed()) {
      e.preventDefault();
      contents.send('mdreader:closing');
    }
  });
  win.once('closed', () => {
    releaseAll(state);
    windows.delete(contents);
  });
  win.once('ready-to-show', () => win.show());
  win.loadURL('mdreader://editor/index.html');
}
async function openLaunch(paths) {
  if (!paths.length) return createWindow(defaults,{restore:windows.size===0});
  for (const file of paths) {
    try { await openDocument(await documentId(file)); }
    catch (error) { dialog.showErrorBox('打开文档失败',error.message); }
  }
  if (!windows.size) createWindow(defaults,{restore:true});
}
const launchFiles = inputPaths(process.argv.slice(app.isPackaged ? 1 : 2)).map(file => path.resolve(file));
if (!app.requestSingleInstanceLock({files:launchFiles})) app.quit();
else {
  // Serialize shell requests even if a second launch arrives before setup finishes.
  let launches = app.whenReady().then(async () => {
    await setup();
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, respond) => respond(false));
    protocol.handle('mdreader', serve);
    handlers();
    await openLaunch(launchFiles);
    if (app.isPackaged && !process.env.MDREADER_PROFILE) associations.refresh(executablePath()).catch(e=>console.error('文件关联更新失败：',e.message));
  }).catch(e => { dialog.showErrorBox('纸间启动失败', e.message); app.quit(); });
  app.on('second-instance', (_e, args, cwd, data) => {
    const incoming = data?.files ?? (data?.file ? [data.file] : inputPaths(args));
    launches = launches.then(()=>openLaunch(incoming.map(file=>path.resolve(cwd,file))))
      .catch(error=>dialog.showErrorBox('打开文档失败',error.message));
  });
  app.on('window-all-closed', () => app.quit());
}
