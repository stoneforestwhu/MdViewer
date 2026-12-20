const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Arch, Platform, build } = require('electron-builder');
const { build: packageApp } = require('./package.cjs');
const pkg = require('../package.json');

async function installer() {
  const root = path.resolve(__dirname,'..');
  const output = path.resolve(process.argv[2] || path.join(root,'release'));
  const staging = await fs.mkdtemp(path.join(os.tmpdir(),'interleaf-setup-'));
  const name = 'Interleaf-' + pkg.version + '-Setup-x64.exe';
  try {
    const unpacked = await packageApp(staging,'Interleaf');
    await build({
      projectDir:root,
      prepackaged:unpacked,
      targets:Platform.WINDOWS.createTarget('nsis',Arch.x64),
      publish:'never',
      config:{
        appId:'MdReader.Zhijian.Desktop',
        productName:'纸间 Interleaf',
        executableName:'Interleaf',
        directories:{output:staging},
        win:{icon:'assets/icon.ico'},
        nsis:{
          artifactName:name,
          oneClick:false,
          perMachine:false,
          allowElevation:true,
          allowToChangeInstallationDirectory:true,
          installerLanguages:['zh_CN','en_US'],
          include:'scripts/installer.nsh',
          differentialPackage:false,
          shortcutName:'纸间 Interleaf'
        }
      }
    });
    await fs.mkdir(output,{recursive:true});
    await fs.copyFile(path.join(staging,name),path.join(output,name));
    console.log(path.join(output,name));
  } finally {
    if (path.dirname(staging)===os.tmpdir() && path.basename(staging).startsWith('interleaf-setup-')) {
      await fs.rm(staging,{recursive:true,force:true,maxRetries:5,retryDelay:300});
    }
  }
}

installer().catch(error=>{console.error(error);process.exitCode=1;});
