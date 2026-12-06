const fs = require('node:fs/promises');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { within } = require('./files.cjs');

const imageTypes = { '.png':'image/png', '.apng':'image/apng', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.jfif':'image/jpeg', '.gif':'image/gif', '.webp':'image/webp', '.avif':'image/avif', '.svg':'image/svg+xml', '.bmp':'image/bmp', '.ico':'image/x-icon' };
function decode(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

function allowedPath(file, trustedFolders) {
  if (/^[\\/]{2}[?.][\\/]/.test(file) || file.includes('\0')) return false;
  if (!file.startsWith('\\\\')) return true;
  return trustedFolders.some(dir => dir && dir.startsWith('\\\\') && within(dir, file));
}

function context(documentPath, workspace, preference, frontMatter = '') {
  const dir = path.dirname(documentPath);
  const trustedFolders = [dir, workspace, preference];
  let root = preference || (within(workspace, documentPath) ? workspace : dir);
  if (frontMatter) {
    const candidate = path.resolve(dir, /^file:/i.test(frontMatter) ? fileURLToPath(frontMatter) : frontMatter);
    if (allowedPath(candidate, trustedFolders)) root = candidate;
  }
  return { dir, root, trustedFolders, custom: Boolean(preference || frontMatter) };
}

async function resolveImage(reference, { dir, root, trustedFolders }) {
  const decoded = /^file:/i.test(reference) ? fileURLToPath(reference) : decode(reference);
  const candidates = new Set();
  function add(value) {
    if (/^[a-z]:[\\/]|^\\\\/i.test(value)) candidates.add(path.normalize(value));
    else if (/^[\\/]/.test(value)) {
      const file = path.resolve(root, '.' + value.replace(/\\/g,'/'));
      if (within(root, file)) candidates.add(file);
    } else if (!/^[a-z][\w+.-]*:/i.test(value)) {
      candidates.add(path.resolve(dir, value));
      const fallback = path.resolve(root, value);
      if (within(root, fallback)) candidates.add(fallback);
    }
  }
  add(decoded);
  if (!/^file:/i.test(reference) && /[?#]/.test(reference)) add(decode(reference.split(/[?#]/,1)[0]));
  for (const file of candidates) {
    if (!allowedPath(file, trustedFolders) || !imageTypes[path.extname(file).toLowerCase()]) continue;
    try {
      const real = await fs.realpath(file);
      const type = imageTypes[path.extname(real).toLowerCase()];
      if (type && allowedPath(real, trustedFolders)) return { bytes: await fs.readFile(real), type };
    } catch (e) { if (!['ENOENT','ENOTDIR','EACCES','EPERM','EINVAL','EISDIR'].includes(e.code)) throw e; }
  }
}
module.exports = { context, resolveImage };
