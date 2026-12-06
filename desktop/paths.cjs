const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const vendor = fs.existsSync(path.join(root, 'vendor'));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
function resource(url) {
  if (url === '/' || url === '/index.html') return path.join(root, 'index.html');
  const dirs = [
    ['/vendor/vditor/dist/', vendor ? 'vendor/vditor' : 'node_modules/vditor/dist'],
    ['/vendor/vditor/', vendor ? 'vendor/vditor' : 'node_modules/vditor/dist'],
    ['/vendor/icons/', vendor ? 'vendor/icons' : 'node_modules/lucide/icons'],
    ['/src/', 'src'], ['/assets/', 'assets']
  ];
  for (const [prefix, dir] of dirs) {
    if (!url.startsWith(prefix)) continue;
    const base = path.join(root, dir);
    const file = path.resolve(base, url.slice(prefix.length));
    if (file.startsWith(base + path.sep)) return file;
  }
}
module.exports = { root, resource, types };
