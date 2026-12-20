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
    const p=await app.firstWindow();
    p.setDefaultTimeout(6000);
    await p.waitForFunction(()=>document.title==='启动期间 空格.md · 纸间');
    const tabs = p.getByRole('tab');
    assert.deepEqual(await tabs.allInnerTexts(),['初始.md','启动期间 空格.md']);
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
    await p.waitForFunction(()=>document.title==='再次打开.md · 纸间');
    assert.equal(await tabs.count(),3);
    await secondLaunch(later,early);
    await p.waitForFunction(()=>document.title==='● 启动期间 空格.md · 纸间');
    assert.equal(await tabs.count(),3);
    assert.equal(await p.locator('#source').inputValue(),'# 尚未保存\n');
    await p.keyboard.press('Control+w');
    await p.getByRole('button',{name:'取消',exact:true}).click();
    assert.equal(await p.locator('#source').inputValue(),'# 尚未保存\n');
    assert.equal(await fs.readFile(early,'utf8'),'# 启动期间\n');
    await p.keyboard.press('Control+Tab');
    await p.waitForFunction(()=>document.title==='再次打开.md · 纸间');
    await p.getByRole('button',{name:'关闭 启动期间 空格.md',exact:true}).click();
    await p.getByRole('button',{name:'保存',exact:true}).click();
    await p.waitForFunction(()=>document.querySelectorAll('[role=tab]').length===2);
    assert.equal(await p.title(),'再次打开.md · 纸间');
    assert.equal(await fs.readFile(early,'utf8'),'# 尚未保存\n');
    console.log('PASS early and repeated launches, duplicate tabs, unsaved drafts, cancel and save on background close');
  } finally {
    if(app)await app.close();
    if(path.dirname(temp)===os.tmpdir()&&path.basename(temp).startsWith('interleaf-launch-test-'))await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
