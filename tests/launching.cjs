const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {_electron}=require('playwright-core');

(async()=>{
  const project=path.resolve(__dirname,'..');
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'interleaf-launch-test-'));
  const first=path.join(temp,'初始.md'), early=path.join(temp,'启动期间 空格.md'), later=path.join(temp,'再次打开.md');
  const wrapper=path.join(temp,'early-launch.cjs');
  const env={...process.env,MDREADER_PROFILE:path.join(temp,'profile')};
  delete env.ELECTRON_RUN_AS_NODE;
  let app;
  try {
    await Promise.all([[first,'# 初始'],[early,'# 启动期间'],[later,'# 再次打开']].map(([file,text])=>fs.writeFile(file,text+'\n')));
    await fs.writeFile(wrapper,`
      const {app,BrowserWindow}=require('electron');
      const ready=app.whenReady.bind(app);
      app.whenReady=()=>ready().then(()=>{
        if(BrowserWindow.getAllWindows().length)throw new Error('Expected no window yet');
        app.emit('second-instance',{},[],${JSON.stringify(temp)},{file:${JSON.stringify(early)}});
      });
      require(${JSON.stringify(path.join(project,'desktop/main.cjs'))});
    `);
    app=await _electron.launch({executablePath:require('electron'),args:[wrapper,first],env});
    async function findWindow(title) {
      const until = Date.now()+12000;
      do {
        for (const page of app.windows()) {
          if (await page.title()===title+' · 纸间') {
            page.setDefaultTimeout(6000);
            return page;
          }
        }
        await new Promise(resolve=>setTimeout(resolve,50));
      } while (Date.now()<until);
      throw new Error('Window not found: '+title);
    }
    const original=await findWindow('初始.md');
    const p=await findWindow('启动期间 空格.md');
    assert.deepEqual(await original.getByRole('tab').allInnerTexts(),['初始.md']);
    assert.deepEqual(await p.getByRole('tab').allInnerTexts(),['启动期间 空格.md']);
    const processes = await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().map(win=>win.webContents.getOSProcessId()));
    assert.equal(new Set(processes).size,2,'each editor has its own renderer process');
    await p.locator('[data-action="settings"]').click();
    await p.locator('.setting input').uncheck();
    await p.keyboard.press('Escape');
    await p.keyboard.press('Control+/');
    await p.locator('#source').fill('# 尚未保存\n');
    async function secondLaunch(...files) {
      const child=spawn(require('electron'),[project,...files],{env,stdio:'ignore'});
      assert.equal((await once(child,'exit'))[0],0);
    }
    await secondLaunch(later);
    const other=await findWindow('再次打开.md');
    assert.equal(app.windows().length,3);
    assert.equal(await p.title(),'● 启动期间 空格.md · 纸间');
    await p.locator('[data-win=min]').click();
    await secondLaunch(later,early);
    await p.waitForFunction(()=>!document.hidden);
    assert.equal(app.windows().length,3);
    assert.equal(await p.locator('#source').inputValue(),'# 尚未保存\n');
    await p.locator('[data-win=close]').click();
    await p.getByRole('button',{name:'取消',exact:true}).click();
    assert.equal(await p.locator('#source').inputValue(),'# 尚未保存\n');
    assert.equal(await fs.readFile(early,'utf8'),'# 启动期间\n');
    await app.evaluate(({dialog},filePath)=>{dialog.showSaveDialog=async()=>({filePath});},later);
    await p.keyboard.press('Control+Shift+s');
    await p.locator('#toast').filter({hasText:'窗口'}).waitFor();
    assert.equal(await fs.readFile(later,'utf8'),'# 再次打开\n');
    await Promise.all([original.waitForEvent('close'),original.locator('[data-win=close]').click()]);
    assert.equal(await other.title(),'再次打开.md · 纸间');
    await p.locator('[data-win=close]').click();
    await Promise.all([p.waitForEvent('close'),p.getByRole('button',{name:'保存',exact:true}).click()]);
    assert.equal(await fs.readFile(early,'utf8'),'# 尚未保存\n');
    assert.equal(app.windows().length,1);
    await secondLaunch(first,early);
    await findWindow('初始.md');
    await findWindow('启动期间 空格.md');
    assert.equal(app.windows().length,3);
    console.log('PASS independent renderers, queued and repeated launches, restore, save-as protection, cancel and close');
  } finally {
    if(app)await app.close();
    if(path.dirname(temp)===os.tmpdir()&&path.basename(temp).startsWith('interleaf-launch-test-'))await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
