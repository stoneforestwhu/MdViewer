const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const markdown = /\.(md|markdown|mdown|mkd|txt)$/i;
const files = new Map();
const byPath = new Map();
const stamp = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const slash = name => name.split(path.sep).join('/');
const within = (parent, file) => { const rel = path.relative(parent, file); return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)); };

function register(file) {
  file = path.resolve(file);
  if (!byPath.has(file)) {
    const id = crypto.randomUUID();
    files.set(id, file);
    byPath.set(file, id);
  }
  return byPath.get(file);
}
function locate(id) {
  if (!files.has(id)) throw new Error('未找到此文档，请重新打开。');
  return files.get(id);
}
async function list(root) {
  const items = [];
  async function visit(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name, 'zh-CN'));
    for (const ent of entries) {
      if (ent.name.startsWith('.') || ['node_modules', '$RECYCLE.BIN'].includes(ent.name) || ent.isSymbolicLink()) continue;
      const file = path.join(dir, ent.name);
      const rel = slash(path.relative(root, file));
      if (ent.isDirectory()) {
        const before = items.length;
        try { await visit(file); } catch (e) { if (!['EACCES', 'EPERM', 'ENOENT'].includes(e.code)) throw e; }
        if (before < items.length) items.splice(before, 0, { kind: 'folder', rel });
      } else if (ent.isFile() && markdown.test(ent.name)) {
        items.push({ kind: 'file', rel, id: register(file) });
      }
    }
  }
  await visit(root);
  return items;
}
async function read(id, root) {
  const file = locate(id);
  const bytes = await fs.readFile(file);
  let raw;
  try { raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw new Error('此文档使用其他字符编码。请先将文件转换为 UTF-8，再重新打开。'); }
  const inWorkspace = within(root, file);
  const volumePath = path.relative(path.parse(file).root, path.dirname(file));
  const imageDirectory = slash(volumePath).split('/').filter(Boolean).map(encodeURIComponent).join('/');
  return { id, path:file, name: path.basename(file), rel: inWorkspace ? slash(path.relative(root, file)) : path.basename(file),
    text: raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'), revision: stamp(bytes),
    bom: raw.startsWith('\uFEFF'), eol: raw.includes('\r\n') ? 'CRLF' : 'LF', imageDirectory };
}
function encode(doc) {
  return Buffer.from((doc.bom ? '\uFEFF' : '') + (doc.eol === 'CRLF' ? doc.text.replace(/\r?\n/g, '\r\n') : doc.text));
}
async function write(file, bytes, revision) {
  const temp = path.join(path.dirname(file), '.' + crypto.randomUUID() + '.tmp');
  try {
    await fs.writeFile(temp, bytes, { flag: 'wx' });
    if (revision && stamp(await fs.readFile(file)) !== revision) throw new Error('文件已在其他程序中改变。请另存为以保留当前编辑，或重新载入磁盘版本。');
    await fs.rename(temp, file);
  } finally { await fs.rm(temp, { force: true }); }
  return stamp(bytes);
}
module.exports = { markdown, within, register, locate, list, read, encode, write };
