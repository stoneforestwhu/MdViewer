const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');

const execute = promisify(execFile);
const progId = 'Interleaf.Markdown';
const extensions = ['.md', '.markdown', '.mdown', '.mkd'];

function executablePath(env = process.env, fallback = process.execPath) {
  // NSIS extracts Electron into a disposable folder; only the outer EXE persists.
  const file = env.PORTABLE_EXECUTABLE_FILE || fallback;
  if (!path.win32.isAbsolute(file) || /["\r\n]/.test(file) || !/\.exe$/i.test(file)) throw new Error('无效的程序路径。');
  return file;
}

function createAssociations(root = 'HKCU\\Software') {
  const classes = root + '\\Classes';
  const capabilities = root + '\\Interleaf\\Capabilities';
  const reg = args => execute(path.join(process.env.SystemRoot, 'System32', 'reg.exe'), args, { windowsHide:true });
  const add = (key, name, value) => reg(['add', key, ...(name ? ['/v',name] : ['/ve']), '/t','REG_SZ','/d',value,'/f']);
  async function register(executable) {
    executable = executablePath({}, executable);
    const command = '"' + executable + '" "%1"';
    const icon = '"' + executable + '",0';
    for (const key of [classes+'\\'+progId, classes+'\\Applications\\'+path.win32.basename(executable)]) {
      await add(key, '', 'Markdown 文档');
      await add(key, 'FriendlyAppName', '纸间 Interleaf');
      await add(key+'\\DefaultIcon', '', icon);
      await add(key+'\\shell\\open\\command', '', command);
    }
    for (const ext of extensions) {
      await add(classes+'\\'+ext+'\\OpenWithProgids', progId, '');
      await add(classes+'\\Applications\\'+path.win32.basename(executable)+'\\SupportedTypes', ext, '');
      await add(capabilities+'\\FileAssociations', ext, progId);
    }
    await add(capabilities, 'ApplicationName', '纸间 Interleaf');
    await add(capabilities, 'ApplicationDescription', '本地 Markdown 编辑器');
    await add(capabilities, 'ApplicationIcon', icon);
    await add(root+'\\RegisteredApplications', 'Interleaf', capabilities.replace(/^HKCU\\/, ''));
  }
  async function refresh(executable) {
    // Refresh an existing opt-in after an upgrade or move; never change UserChoice.
    const registered = await reg(['query',root+'\\RegisteredApplications','/v','Interleaf']).then(()=>true,()=>false);
    if (registered) await register(executable);
  }
  return { register, refresh };
}

module.exports = { createAssociations, executablePath };
