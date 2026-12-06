const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { spawn, execFile } = require('node:child_process');
const { once } = require('node:events');
const { chromium } = require('playwright-core');

async function freePort() {
  const server=net.createServer();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const port=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  return port;
}

async function main() {
  const project=path.resolve(__dirname,'..');
  const pkg=require('../package.json');
  const artifact=path.resolve(process.argv[2] || path.join(project,'release','Interleaf-'+pkg.version+'-Portable-x64.exe'));
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'interleaf-portable-test-'));
  const standalone=path.join(temp,'独立目录 空格');
  const profile=path.join(temp,'profile');
  const extracts=path.join(temp,'extracts');
  const notes=path.join(temp,'文档');
  await Promise.all([standalone,extracts,notes].map(folder=>fs.mkdir(folder)));
  let executable=path.join(standalone,'纸间便携版.exe');
  await fs.copyFile(artifact,executable);
  assert.deepEqual(await fs.readdir(standalone),['纸间便携版.exe']);
  const file=path.join(notes,'离线测试.md');
  const initial='# 便携测试\n\n![图片](示例.png)\n\n~~~python\nprint("离线")\n~~~\n\n公式 $E=mc^2$。\n\n| 名称 | 数值 |\n| --- | --- |\n| 项目 | 1 |\n';
  await fs.copyFile(path.join(project,'assets/icon.png'),path.join(notes,'示例.png'));
  await fs.writeFile(file,initial);
  let child, browser;
  async function launch() {
    const port=await freePort();
    const env={...process.env,MDREADER_PROFILE:profile,TEMP:extracts,TMP:extracts};
    for (const name of Object.keys(env)) {
      if (/^path$/i.test(name)) delete env[name];
    }
    env.Path=path.join(process.env.SystemRoot,'System32');
    delete env.ELECTRON_RUN_AS_NODE;
    child=spawn(executable,['--remote-debugging-port='+port,file],{cwd:path.dirname(executable),env,stdio:'ignore'});
    const endpoint='http://127.0.0.1:'+port;
    const deadline=Date.now()+60000;
    while (true) {
      if (child.exitCode!==null) throw new Error('Portable launcher exited with '+child.exitCode);
      if (await fetch(endpoint+'/json/version').then(r=>r.ok).catch(()=>false)) break;
      if (Date.now()>deadline) throw new Error('Portable launcher did not start within 60 seconds');
      await new Promise(resolve=>setTimeout(resolve,200));
    }
    browser=await chromium.connectOverCDP(endpoint);
    const context=browser.contexts()[0];
    await context.route(/^https?:\/\//,route=>route.abort());
    const p=context.pages()[0] || await context.waitForEvent('page');
    await p.waitForFunction(()=>document.title==='离线测试.md · 纸间');
    assert.equal(await p.locator('.brand em').innerText(),'Interleaf');
    await p.waitForFunction(()=>document.querySelector('.vditor-ir img')?.naturalWidth===256);
    await p.locator('.vditor-ir .hljs-string').waitFor();
    await p.locator('.vditor-ir .katex').first().waitFor();
    assert.equal(await p.locator('.vditor-ir table').count(),1);
    return p;
  }
  async function close(p) {
    const exit=once(child,'exit');
    await p.locator('[data-win="close"]').click();
    const timeout=setTimeout(()=>child.kill(),20000);
    try {
      const [code]=await exit;
      assert.equal(code,0);
    } finally {clearTimeout(timeout);}
    child=null;browser=null;
    assert.deepEqual(await fs.readdir(extracts),[],'launcher should clean its extracted runtime');
  }
  try {
    let p=await launch();
    await p.keyboard.press('Control+/');
    await p.locator('#source').fill(initial+'\n保存成功。\n');
    await p.keyboard.press('Control+s');
    await p.waitForFunction(()=>document.querySelector('#save-state').textContent==='已保存');
    assert.match(await fs.readFile(file,'utf8'),/保存成功/);
    await close(p);
    console.log('PASS isolated single EXE, offline resources, document open/save, runtime cleanup');
    const moved=path.join(temp,'移动后');
    await fs.mkdir(moved);
    const relocated=path.join(moved,'Interleaf.exe');
    await fs.rename(executable,relocated);executable=relocated;
    p=await launch();
    await p.keyboard.press('Control+/');
    assert.match(await p.locator('#source').inputValue(),/保存成功/);
    await close(p);
    console.log('PASS renamed and relocated EXE, persistent document and profile, second launch');
  } finally {
    if(child && child.exitCode===null) {
      await new Promise(resolve=>execFile('taskkill.exe',['/PID',String(child.pid),'/T','/F'],resolve));
    }
    if(browser) await browser.close().catch(()=>{});
    if(path.dirname(temp)===os.tmpdir() && path.basename(temp).startsWith('interleaf-portable-test-')) {
      await fs.rm(temp,{recursive:true,force:true,maxRetries:10,retryDelay:300});
    }
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
