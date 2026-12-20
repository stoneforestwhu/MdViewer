// The desktop bridge uses native dialogs. The browser preview keeps a separate local notebook.
const disk = new Map(), directories = new Map();
let store, rootHandle, currentName, pictureFolder;
function imageRootRecord(mode, operation) {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('mdreader-picture-settings',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('settings');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result, tx=db.transaction('settings',mode);
      const result=operation(tx.objectStore('settings'));
      tx.oncomplete=()=>{db.close();resolve(result.result);};
      tx.onabort=()=>{db.close();reject(tx.error);};
    };
  });
}
async function imageInFolder(folder, relative) {
  if (!folder) return;
  const parts=[];
  for (const part of relative.replaceAll('\\','/').split('/')) {
    if (!part||part==='.') continue;
    if (part==='..') { if (!parts.length) return; parts.pop(); }
    else parts.push(part);
  }
  if (!parts.length) return;
  const name=parts.pop();
  if (!/\.(avif|apng|bmp|gif|ico|jfif|jpe?g|png|svg|webp)$/i.test(name)) return;
  try {
    for (const part of parts) folder=await folder.getDirectoryHandle(part);
    return URL.createObjectURL(await (await folder.getFileHandle(name)).getFile());
  } catch { return null; }
}
const key = 'mdreader.browser-notebook.v1';
const isMd = name => /\.(md|markdown|mdown|mkd|txt)$/i.test(name);
const normalize = text => text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
const revision = async text => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), v => v.toString(16).padStart(2, '0')).join('');
function persist() { localStorage.setItem(key, JSON.stringify(store)); }
function listing() {
  const paths = rootHandle ? [...disk].filter(([,x]) => x.inRoot).map(([id]) => id) : Object.keys(store);
  const items = [], seen = new Set();
  for (const rel of paths) {
    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/');
      if (!seen.has(dir)) { seen.add(dir); items.push({ kind: 'folder', rel: dir }); }
    }
    items.push({ kind: 'file', rel, id: rel });
  }
  return { name: currentName, items, imageRoot:pictureFolder?.name||'' };
}
async function read(id) {
  const ref = disk.get(id);
  const raw = ref ? await (await ref.handle.getFile()).text() : store[id];
  if (raw === undefined) throw new Error('文档不存在。');
  return { id, rel: ref?.rel || id, name: ref?.handle.name || id.split('/').at(-1), text: normalize(raw), revision: await revision(raw), eol: raw.includes('\r\n') ? 'CRLF' : 'LF', bom: raw.startsWith('\uFEFF') };
}
function fileInput(accept, multiple = false) {
  return new Promise(resolve => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(multiple ? [...input.files] : input.files[0]);
    input.oncancel = () => resolve(multiple ? [] : null);
    input.click();
  });
}
async function importFile(file) {
  if (!file) return;
  if (!isMd(file.name)) throw new Error('请选择 Markdown 或纯文本文件。');
  let rel = file.name;
  for (let n = 2; Object.hasOwn(store, rel) || disk.has(rel); n++) rel = file.name.replace(/(\.[^.]+)$/, ' (' + n + ')$1');
  store[rel] = await file.text(); persist(); return read(rel);
}
const pickerTypes = [{ description: 'Markdown', accept: { 'text/plain': ['.md', '.markdown', '.txt', '.mdown', '.mkd'] } }];
async function registerHandle(handle) {
  for (const [id, ref] of disk) {
    if (ref.handle.name === handle.name && await handle.isSameEntry(ref.handle)) return id;
  }
  const id = 'external-' + crypto.randomUUID();
  disk.set(id, { handle, rel: handle.name });
  return id;
}
function encode(doc) { return (doc.bom ? '\uFEFF' : '') + (doc.eol === 'CRLF' ? doc.text.replace(/\n/g, '\r\n') : doc.text); }
async function writeHandle(handle, text) { const stream = await handle.createWritable(); await stream.write(text); await stream.close(); }
export const browserApi = {
  async init() {
    const saved = localStorage.getItem(key);
    store = saved ? JSON.parse(saved) : await (await fetch('/src/examples.json')).json();
    pictureFolder=await imageRootRecord('readonly',s=>s.get('root')).catch(()=>null);
    currentName = '我的笔记本'; return listing();
  },
  list: listing, read, ready() {}, dropFile: importFile,
  async imageRoot(reset) {
    if (!reset && !window.showDirectoryPicker) throw new Error('请选择桌面版，或在支持本地目录的浏览器中打开。');
    const folder=reset?null:await window.showDirectoryPicker({mode:'read'});
    await imageRootRecord('readwrite',s=>folder?s.put(folder,'root'):s.delete('root'));
    pictureFolder=folder;
    return folder?.name||'';
  },
  async previewImage(id, src, frontMatter) {
    if (/^(?:[a-z][\w+.-]*:|\\\\)/i.test(src)) return;
    let value=src;
    try {value=decodeURIComponent(src);} catch {}
    const ref=disk.get(id);
    const parent=ref?.inRoot?ref.rel.split('/').slice(0,-1).join('/'):'';
    const relative=!/^[\\/]/.test(value);
    if (relative && ref?.inRoot) {
      const local=await imageInFolder(rootHandle,parent+'/'+value);
      if (local) return local;
    }
    if (frontMatter && rootHandle && !/^(?:[a-z]:|[\\/])/i.test(frontMatter)) {
      const override=await imageInFolder(rootHandle,parent+'/'+frontMatter+'/'+value);
      if(override)return override;
    }
    const selected=await imageInFolder(pictureFolder||rootHandle,value);
    if(selected)return selected;
    if (!ref && id==='旅行手记/山间漫步.md' && value==='alpine-lake.jpg') return '/assets/alpine-lake.jpg';
  },
  async open() {
    const files = window.showOpenFilePicker
      ? await window.showOpenFilePicker({ types: pickerTypes, multiple:true })
      : await fileInput('.md,.markdown,.txt,.mdown,.mkd', true);
    const documents = [];
    for (const file of files) {
      try { documents.push(file.getFile ? await read(await registerHandle(file)) : await importFile(file)); }
      catch (error) { documents.push({ error:file.name+'：'+error.message }); }
    }
    return documents;
  },
  async folder() {
    if (!window.showDirectoryPicker) throw new Error('当前浏览器不支持选择目录。可使用桌面版或通过「打开文件」导入文档。');
    const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
    const next = new Map(), dirs = new Map();
    async function walk(dir, parent) {
      dirs.set(parent, dir);
      for await (const ent of dir.values()) {
        if (ent.name.startsWith('.') || ent.name === 'node_modules') continue;
        const rel = parent ? parent + '/' + ent.name : ent.name;
        if (ent.kind === 'directory') await walk(ent, rel);
        else if (isMd(ent.name)) next.set(rel, { handle: ent, rel, inRoot: true });
      }
    }
    await walk(handle, ''); disk.clear(); directories.clear();
    next.forEach((v,k) => disk.set(k,v)); dirs.forEach((v,k) => directories.set(k,v));
    rootHandle = handle; currentName = handle.name; return listing();
  },
  async new(name, sibling) {
    if (!name.trim() || /[<>:"/\\|?*]/.test(name)) throw new Error('请输入有效的文件名。');
    if (!isMd(name)) name += '.md';
    const parent = sibling?.split('/').slice(0,-1).join('/') || '';
    const rel = parent ? parent + '/' + name : name;
    if (rootHandle) {
      const dir = directories.get(parent) || rootHandle;
      try { await dir.getFileHandle(name); throw new Error('已有同名文档。'); } catch (e) { if (e.name !== 'NotFoundError') throw e; }
      disk.set(rel, { handle: await dir.getFileHandle(name, { create: true }), rel, inRoot: true });
    } else { if (Object.hasOwn(store, rel)) throw new Error('已有同名文档。'); store[rel] = ''; persist(); }
    return read(rel);
  },
  async save(doc) {
    const current = await read(doc.id);
    if (current.revision !== doc.revision) throw new Error('原文件已改变，请另存为保留当前编辑。');
    const raw = encode(doc);
    if (disk.has(doc.id)) await writeHandle(disk.get(doc.id).handle, raw);
    else { store[doc.id] = raw; persist(); }
    return revision(raw);
  },
  async saveAs(doc, otherIds = []) {
    if (window.showSaveFilePicker) {
      const handle = await window.showSaveFilePicker({ suggestedName:doc.name, types:pickerTypes });
      const id = await registerHandle(handle);
      if (otherIds.includes(id)) throw new Error('目标文档已在其他标签页中打开，请先关闭该标签页。');
      await writeHandle(handle, encode(doc));
      return read(id);
    }
    const a = document.createElement('a'); a.download = doc.name; a.href = URL.createObjectURL(new Blob([encode(doc)], { type:'text/markdown' }));
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); return null;
  },
  async attach() {
    const file = await fileInput('image/png,image/jpeg,image/gif,image/webp');
    if (!file) return;
    return new Promise((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
  },
  print() { window.print(); }
};
