const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const packager = require('@electron/packager');
const pkg = require('../package.json');
const root = path.resolve(__dirname, '..');
const version = pkg.devDependencies.electron;
async function build(outputDirectory = path.join(root,'release'), executableName = '纸间') {
  // Packager clears its temp directory on startup. Keep concurrent builds isolated.
  const staging = await fs.mkdtemp(path.join(os.tmpdir(), 'mdreader-package-'));
  const tmp = path.join(staging,'app');
  try {
    for (const name of ['assets','src','desktop','index.html']) await fs.cp(path.join(root,name),path.join(tmp,name),{recursive:true});
    await fs.writeFile(path.join(tmp,'package.json'),JSON.stringify({name:pkg.name,productName:pkg.productName,version:pkg.version,author:pkg.author,description:pkg.description,main:pkg.main}));
    const vendor=path.join(tmp,'vendor');
    await fs.mkdir(vendor);
    await fs.cp(path.join(root,'node_modules/vditor/dist'),path.join(vendor,'vditor'),{recursive:true});
    await fs.cp(path.join(root,'node_modules/lucide/icons'),path.join(vendor,'icons'),{recursive:true});
    await fs.copyFile(path.join(root,'node_modules/vditor/LICENSE'),path.join(vendor,'vditor/LICENSE'));
    await fs.copyFile(path.join(root,'node_modules/lucide/LICENSE'),path.join(vendor,'icons/LICENSE'));
    const cache=path.join(process.env.LOCALAPPDATA||os.tmpdir(),'electron','Cache');
    let zipDir;
    for(const dir of await fs.readdir(cache).catch(()=>[])){
      const parent=path.join(cache,dir);
      if(await fs.stat(path.join(parent,'electron-v'+version+'-win32-x64.zip')).then(s=>s.isFile()).catch(()=>false)){zipDir=parent;break;}
    }
    const output=await packager({dir:tmp,tmpdir:staging,out:outputDirectory,name:'MdReader',executableName,platform:'win32',arch:'x64',
      electronVersion:version,electronZipDir:zipDir,icon:path.join(root,'assets/icon.ico'),asar:true,prune:false,overwrite:true,
      win32metadata:{CompanyName:'MdReader',FileDescription:'纸间 Markdown 编辑器',ProductName:'纸间'}});
    console.log(path.join(output[0],executableName+'.exe'));
    return output[0];
  } finally {
    if(path.dirname(staging)===os.tmpdir()&&path.basename(staging).startsWith('mdreader-package-'))await fs.rm(staging,{recursive:true,force:true});
  }
}
module.exports = { build };
if (require.main === module) {
  build(path.resolve(process.argv[2] || path.join(root,'release'))).catch(e=>{console.error(e);process.exitCode=1;});
}
