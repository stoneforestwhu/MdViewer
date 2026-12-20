const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { _electron } = require('playwright-core');

async function main() {
  const project = path.resolve(__dirname,'..');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(),'interleaf-windows-'));
  const files = ['原文','文档 A','文档 B','拖放','标签','另一份','空白窗口'].map(name=>path.join(temp,name+'.md'));
  const env = {...process.env,MDREADER_PROFILE:path.join(temp,'profile')};
  delete env.ELECTRON_RUN_AS_NODE;
  let app;
  try {
    await Promise.all(files.map(file=>fs.writeFile(file,'# '+path.basename(file,'.md')+'\n')));
    app = await _electron.launch({
      executablePath:process.argv[2] || require('electron'),
      args:process.argv[2] ? [files[0]] : [project,files[0]],env
    });
    const first = await app.firstWindow();
    first.setDefaultTimeout(8000);
    const title = (page,index)=>page.waitForFunction(name=>document.title===name+' · 纸间',path.basename(files[index]),{timeout:8000});
    const tabs = page=>page.getByRole('tab').allInnerTexts();
    const close = page=>Promise.all([page.waitForEvent('close'),page.locator('[data-win=close]').click()]);
    const select = filePaths=>app.evaluate(({dialog},paths)=>{
      dialog.showOpenDialog = async ()=>({filePaths:paths});
    },filePaths);
    // Chromium provides a real disk-backed File, as on a drop from Explorer.
    async function drop(page,file,shiftKey=false) {
      await page.evaluate(()=>{
        const input = document.createElement('input');
        input.type='file'; input.id='drop-test'; input.hidden=true;
        document.body.append(input);
      });
      const input = page.locator('#drop-test');
      await input.setInputFiles(file);
      await input.evaluate((field,shiftKey)=>{
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(field.files[0]);
        document.dispatchEvent(new DragEvent('drop',{dataTransfer,shiftKey,bubbles:true,cancelable:true}));
        field.remove();
      },shiftKey);
    }
    await title(first,0);
    await select([files[1],files[2]]);
    await first.keyboard.press('Control+o');
    await first.waitForFunction(()=>document.querySelector('.paper-area').inert===false);
    const waitCount = async count=>{
      const end = Date.now()+10000;
      while (app.windows().length<count && Date.now()<end) await new Promise(resolve=>setTimeout(resolve,50));
      assert.equal(app.windows().length,count);
    };
    await waitCount(3);
    const others=app.windows().filter(page=>page!==first);
    for (const p of others) await p.getByRole('tab').waitFor({timeout:8000});
    assert.deepEqual((await Promise.all(others.map(tabs))).flat().sort(),['文档 A.md','文档 B.md']);
    assert.deepEqual(await tabs(first),['原文.md']);
    await close(others[0]);
    await close(others[1]);
    const opened = app.waitForEvent('window',{timeout:9000});
    await drop(first,files[3]);
    const second = await opened;
    await title(second,3);
    await drop(first,files[4],true);
    await title(first,4);
    await select([files[5]]);
    await first.locator('[data-menu=file]').click();
    await first.getByRole('menuitem',{name:'在新标签页中打开…'}).click();
    await title(first,5);
    assert.deepEqual(await tabs(first),['原文.md','标签.md','另一份.md']);
    assert.deepEqual(await tabs(second),['拖放.md']);
    await drop(second,files[4]);
    await title(first,4);
    await waitCount(2);
    console.log('PASS multi-select, file drops, Shift+drop, explicit tab menu and activating a tab in another window');

    await first.keyboard.press('Control+/');
    await first.locator('#source').fill('# 窗口一\n');
    await second.keyboard.press('Control+/');
    await second.locator('#source').fill('# 窗口二\n');
    for (const page of [first,second]) {
      await page.waitForFunction(()=>document.querySelector('#save-state').textContent==='已保存');
    }
    assert.equal(await fs.readFile(files[4],'utf8'),'# 窗口一\n');
    assert.equal(await fs.readFile(files[3],'utf8'),'# 窗口二\n');
    const blank = app.waitForEvent('window',{timeout:9000});
    await first.keyboard.press('Control+Shift+n');
    const third = await blank;
    await third.locator('#empty').waitFor({timeout:8000});
    await select([files[6]]);
    await third.keyboard.press('Control+o');
    await title(third,6);
    await waitCount(3);
    const folder=path.join(temp,'独立工作区');
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder,'笔记.md'),'# 笔记\n');
    await select([folder]);
    await third.keyboard.press('Control+Shift+o');
    await third.waitForFunction(()=>document.title==='笔记.md · 纸间');
    assert.equal(await third.evaluate(async ()=>(await window.nativeMdReader.list()).name),'独立工作区');
    assert.equal(await first.evaluate(async ()=>(await window.nativeMdReader.list()).name),'我的笔记本');
    await close(third);
    await close(second);
    await waitCount(1);
    assert.equal(await first.locator('#source').inputValue(),'# 窗口一\n');
    console.log('PASS independent autosave, Ctrl+Shift+N, empty window reuse, workspace isolation and close');
  } finally {
    if (app) await app.close();
    if (path.dirname(temp)===os.tmpdir() && path.basename(temp).startsWith('interleaf-windows-')) {
      await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:150});
    }
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
