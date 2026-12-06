const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { resource, types } = require('../desktop/paths.cjs');
const portArg = process.argv.indexOf('--port');
const port = Number(portArg < 0 ? process.env.PORT || 5173 : process.argv[portArg + 1]);
http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const file = resource(decodeURIComponent(url.pathname));
    if (!file) { res.writeHead(404).end(); return; }
    const bytes = await fs.readFile(file);
    res.writeHead(200, { 'content-type':types[path.extname(file)] || 'application/octet-stream', 'cache-control':'no-cache' }); res.end(bytes);
  } catch { res.writeHead(404).end(); }
}).listen(port, '127.0.0.1', () => console.log('纸间预览 http://127.0.0.1:' + port));
