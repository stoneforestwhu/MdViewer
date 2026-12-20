const { app, BrowserWindow, dialog, ipcMain, protocol, shell, Menu, session } = require('electron');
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
let win, workspace, prefsFile, initialFile;
let imageRoot = '';
let canClose = false;
const filters = [{ name: 'Markdown 文档', extensions: ['md', 'markdown', 'mdown', 'mkd', 'txt'] }];
const waitForUi = [];
let uiReady = false;
const inputPaths = args => args.filter(s => !s.startsWith('-') && files.markdown.test(s));
let opening = Promise.resolve();
function openIncoming() {
  opening = opening.then(async () => {
    while (uiReady && waitForUi.length) {
      const file = waitForUi.shift();
      try { win.webContents.send('mdreader:incoming', await docFromPath(file)); }
      catch (e) { dialog.showErrorBox('打开文档失败', e.message); }
    }
  });
}

async function setup() {
  prefsFile = path.join(app.getPath('userData'), 'workspace.json');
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
  workspace = library;
  try {
    const saved = JSON.parse(await fs.readFile(prefsFile, 'utf8'));
    if (typeof saved.imageRoot === 'string' && path.isAbsolute(saved.imageRoot)) imageRoot = saved.imageRoot;
    if ((await fs.stat(saved.root)).isDirectory()) workspace = saved.root;
  } catch {}
}
async function library() {
  return { name: path.basename(workspace) || workspace, items: await files.list(workspace), imageRoot };
}
async function persistPaths(folder, pictures) {
  await files.write(prefsFile, Buffer.from(JSON.stringify({ root:folder, imageRoot:pictures })));
  workspace = folder;
  imageRoot = pictures;
}
async function docFromPath(file) {
  if (!file || !files.markdown.test(file)) throw new Error('请选择 Markdown 或纯文本文件。');
  return files.read(files.register(await fs.realpath(file)), workspace);
}
function bind(name, fn) {
  ipcMain.handle('mdreader:' + name, async (event, ...args) => {
    if (event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== 'mdreader://editor/index.html') throw new Error('无效的窗口。');
    return fn(...args);
  });
}
function handlers() {
  bind('init', async () => {
    if (!initialFile) return library();
    const file = initialFile;
    initialFile = null;
    try {
      // Ctrl+K lists the workspace on demand. A shell open only needs its target.
      return { name:path.basename(workspace) || workspace, items:[], imageRoot, document:await docFromPath(file) };
    } catch (e) {
      return { ...await library(), error:e.message };
    }
  });
  bind('ready', () => { uiReady = true; openIncoming(); });
  bind('list', library);
  bind('read', id => files.read(id, workspace));
  bind('open', async () => {
    const { filePaths } = await dialog.showOpenDialog(win, { title: '打开 Markdown 文件', properties: ['openFile','multiSelections'], filters });
    const documents = [];
    for (const file of filePaths) {
      try { documents.push(await docFromPath(file)); }
      catch (error) { documents.push({ error:path.basename(file)+'：'+error.message }); }
    }
    return documents;
  });
  bind('drop', file => docFromPath(file));
  bind('folder', async () => {
    const { filePaths } = await dialog.showOpenDialog(win, { title: '打开工作区文件夹', properties: ['openDirectory'] });
    if (!filePaths[0]) return;
    const chosen = await fs.realpath(filePaths[0]);
    const items = await files.list(chosen);
    await persistPaths(chosen, imageRoot);
    return { name: path.basename(chosen) || chosen, items, imageRoot };
  });
  bind('imageRoot', async reset => {
    if (reset) await persistPaths(workspace, '');
    else {
      const {filePaths} = await dialog.showOpenDialog(win, { title:'选择图片根目录', defaultPath:imageRoot || workspace, properties:['openDirectory'] });
      if (filePaths[0]) await persistPaths(workspace, await fs.realpath(filePaths[0]));
    }
    return imageRoot;
  });
  bind('new', async (name, sibling) => {
    if (typeof name !== 'string' || !name.trim() || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) throw new Error('请输入有效的文件名。');
    const dir = sibling && files.within(workspace, files.locate(sibling)) ? path.dirname(files.locate(sibling)) : workspace;
    const file = path.join(dir, files.markdown.test(name) ? name : name + '.md');
    try { await fs.writeFile(file, '', { flag: 'wx' }); } catch (e) { if (e.code === 'EEXIST') throw new Error('此目录中已有同名文件。'); throw e; }
    return docFromPath(file);
  });
  bind('save', doc => files.write(files.locate(doc.id), files.encode(doc), doc.revision));
  bind('saveAs', async (doc, otherIds = []) => {
    const { filePath } = await dialog.showSaveDialog(win, { title: '文档另存为', defaultPath: path.join(path.dirname(files.locate(doc.id)), doc.name), filters });
    if (!filePath) return;
    const target = await fs.realpath(filePath).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return filePath;
    });
    const id = files.register(target);
    if (otherIds.includes(id)) throw new Error('目标文档已在其他标签页中打开，请先关闭该标签页。');
    await files.write(target, files.encode(doc), id === doc.id ? doc.revision : undefined);
    return files.read(id, workspace);
  });
  bind('attach', async (id, frontMatter) => {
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
  bind('reveal', () => shell.openPath(workspace));
  bind('defaultApps', async () => {
    if (!app.isPackaged) throw new Error('请在打包后的纸间中设置文件关联。');
    await associations.register(executablePath());
    const windows11 = Number(require('node:os').release().split('.')[2]) >= 22000;
    await shell.openExternal('ms-settings:defaultapps' + (windows11 ? '?registeredAppUser=Interleaf' : ''));
  });
  bind('link', async href => {
    const url = new URL(href);
    if (['https:', 'http:', 'mailto:'].includes(url.protocol)) await shell.openExternal(url.href);
  });
  bind('print', () => { win.webContents.print({ printBackground: true }); });
  bind('window', action => {
    if (action === 'min') win.minimize();
    if (action === 'max') win.isMaximized() ? win.unmaximize() : win.maximize();
    if (action === 'close') win.close();
  });
  bind('closed', () => { canClose = true; win.close(); });
}
async function serve(request) {
  const url = new URL(request.url);
  if (url.host !== 'editor') return new Response(null, { status: 404 });
  let file;
  try {
    if (url.pathname.startsWith('/media/')) {
      const [, , id, context, ...parts] = url.pathname.split('/');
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
function createWindow() {
  win = new BrowserWindow({ width: 1320, height: 880, minWidth: 700, minHeight: 480, frame: false, show: false,
    backgroundColor: '#fcfbf8', title: '纸间', icon: path.join(root, 'assets/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } });
  Menu.setApplicationMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('will-frame-navigate', e => e.preventDefault());
  win.on('close', e => { if (!canClose && uiReady) { e.preventDefault(); win.webContents.send('mdreader:closing'); } });
  win.once('ready-to-show', () => win.show());
  win.loadURL('mdreader://editor/index.html');
}
const launchFiles = inputPaths(process.argv.slice(app.isPackaged ? 1 : 2)).map(file => path.resolve(file));
initialFile = launchFiles[0];
waitForUi.push(...launchFiles.slice(1));
if (!app.requestSingleInstanceLock({files:launchFiles})) app.quit();
else {
  app.on('second-instance', (_e, args, cwd, data) => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();win.focus();
    }
    const incoming = data?.files ?? (data?.file ? [data.file] : inputPaths(args));
    // A second launch can arrive before setup creates the first window.
    for (const file of incoming) waitForUi.push(path.resolve(cwd, file));
    if (uiReady) openIncoming();
  });
  app.whenReady().then(async () => {
    await setup();
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, respond) => respond(false));
    protocol.handle('mdreader', serve);handlers();createWindow();
    if (app.isPackaged && !process.env.MDREADER_PROFILE) associations.refresh(executablePath()).catch(e=>console.error('文件关联更新失败：',e.message));
  }).catch(e => { dialog.showErrorBox('纸间启动失败', e.message); app.quit(); });
  app.on('window-all-closed', () => app.quit());
}
