const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { randomUUID } = require('node:crypto');
const { createAssociations, executablePath } = require('../desktop/associations.cjs');
const run=promisify(execFile);
const root='HKCU\\Software\\Interleaf-Association-Test-'+randomUUID();
const registry=createAssociations(root);
const reg=args=>run('reg.exe',args,{windowsHide:true});
async function value(key,name='') {
  const psKey=key.replace(/^HKCU\\/,'Registry::HKEY_CURRENT_USER\\');
  const script='[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-ItemPropertyValue -LiteralPath $env:INTERLEAF_REG_KEY -Name $env:INTERLEAF_REG_VALUE | ConvertTo-Json -Compress';
  const {stdout}=await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,env:{...process.env,INTERLEAF_REG_KEY:psKey,INTERLEAF_REG_VALUE:name||'(default)'}});
  return JSON.parse(stdout.replace(/^\uFEFF/,''));
}
(async()=>{
  try {
    const outer='D:\\中文 空格\\Interleaf.exe', inner='C:\\Temp\\temporary\\纸间.exe';
    assert.equal(executablePath({PORTABLE_EXECUTABLE_FILE:outer},inner),outer);
    assert.equal(executablePath({},outer),outer);
    assert.throws(()=>executablePath({},'relative.exe'));
    assert.throws(()=>executablePath({},'C:\\bad"path.exe'));
    await reg(['add',root+'\\Classes\\.md','/ve','/d','Previous.Editor','/f']);
    await registry.refresh(outer);
    assert.equal(await reg(['query',root+'\\RegisteredApplications']).then(()=>true,()=>false),false);
    await registry.register(outer);
    assert.equal(await value(root+'\\Classes\\Interleaf.Markdown\\shell\\open\\command'),'"'+outer+'" "%1"');
    assert.equal(await value(root+'\\Classes\\Applications\\Interleaf.exe\\shell\\open\\command'),'"'+outer+'" "%1"');
    assert.equal(await value(root+'\\Interleaf\\Capabilities\\FileAssociations','.md'),'Interleaf.Markdown');
    assert.equal(await value(root+'\\RegisteredApplications','Interleaf'),root.replace(/^HKCU\\/,'')+'\\Interleaf\\Capabilities');
    assert.equal(await value(root+'\\Classes\\.md'),'Previous.Editor');
    const moved='E:\\移动位置\\Interleaf-1.0.7.exe';
    await registry.refresh(moved);
    assert.equal(await value(root+'\\Classes\\Interleaf.Markdown\\shell\\open\\command'),'"'+moved+'" "%1"');
    console.log('PASS portable outer EXE, quoted paths, per-user registration, preserving defaults and upgrade refresh');
  } finally {await reg(['delete',root,'/f']).catch(()=>{});}
})().catch(e=>{console.error(e);process.exitCode=1;});
