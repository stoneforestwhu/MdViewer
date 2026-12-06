const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { getMakeNsisPath } = require('app-builder-lib/out/toolsets/windows');
const { build } = require('./package.cjs');
const pkg = require('../package.json');
const root = path.resolve(__dirname,'..');

async function portable() {
  const staging = await fs.mkdtemp(path.join(os.tmpdir(),'interleaf-portable-'));
  const output = path.resolve(process.argv[2] || path.join(root,'release'));
  const name = 'Interleaf-' + pkg.version + '-Portable-x64.exe';
  try {
    const unpacked = await build(staging);
    const compiler = await getMakeNsisPath();
    const artifact = path.join(staging,name);
    const defines = {
      APP_DIR:unpacked, ARTIFACT:artifact, VERSION:pkg.version,
      ICON:path.join(root,'assets','icon.ico'), BUILD_ID:pkg.version+'-'+randomUUID()
    };
    const args = Object.entries(defines).map(([key,value]) => '/D'+key+'='+value);
    args.push(path.join(__dirname,'portable.nsi'));
    await promisify(execFile)(compiler.path,args,{env:{...process.env,...compiler.env},windowsHide:true});
    await fs.mkdir(output,{recursive:true});
    await fs.copyFile(artifact,path.join(output,name));
    console.log(path.join(output,name));
  } finally {
    if (path.dirname(staging)===os.tmpdir() && path.basename(staging).startsWith('interleaf-portable-')) {
      await fs.rm(staging,{recursive:true,force:true,maxRetries:5,retryDelay:300});
    }
  }
}
portable().catch(error=>{console.error(error);process.exitCode=1;});
