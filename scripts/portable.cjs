const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { build, Platform, Arch } = require('electron-builder');
const { build: packageApp } = require('./package.cjs');
const pkg = require('../package.json');
const root = path.resolve(__dirname,'..');

async function portable() {
  const staging = await fs.mkdtemp(path.join(os.tmpdir(),'interleaf-portable-'));
  const output = path.resolve(process.argv[2] || path.join(root,'release'));
  try {
    const unpacked = await packageApp(staging);
    const artifacts = await build({
      projectDir:root,
      prepackaged:unpacked,
      targets:Platform.WINDOWS.createTarget('portable',Arch.x64),
      publish:'never',
      config:{
        appId:'MdReader.Zhijian.Desktop',
        productName:'纸间',
        electronVersion:pkg.devDependencies.electron,
        directories:{output},
        win:{executableName:'纸间',icon:path.join(root,'assets/icon.ico')},
        portable:{
          artifactName:'Interleaf-${version}-Portable-${arch}.${ext}',
          requestExecutionLevel:'user',
          unpackDirName:false
        }
      }
    });
    for (const artifact of artifacts) console.log(artifact);
  } finally {
    if (path.dirname(staging)===os.tmpdir() && path.basename(staging).startsWith('interleaf-portable-')) {
      await fs.rm(staging,{recursive:true,force:true,maxRetries:5,retryDelay:300});
    }
  }
}
portable().catch(error=>{console.error(error);process.exitCode=1;});
