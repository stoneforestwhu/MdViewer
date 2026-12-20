const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

async function main() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(),'interleaf-tabs-'));
  const first = path.join(temp,'第一份.md');
  const second = path.join(temp,'另一份.md');
  const third = path.join(temp,'子目录','第一份.md');
  const original = '# 原文\n\n' + '中英文 content\n'.repeat(120);
  await fs.mkdir(path.dirname(third));
  await fs.writeFile(first,original);
  await fs.writeFile(second,'# 第二份\n');
  await fs.writeFile(third,'# 第三份\n');
  const app = await _electron.launch({
    executablePath:require('electron'), args:[path.resolve(__dirname,'..'),first],
    env:{ ...process.env, MDREADER_PROFILE:path.join(temp,'profile') }
  });
  try {
    const p = await app.firstWindow();
    p.setDefaultTimeout(7000);
    const errors = [];
    p.on('pageerror',error=>errors.push(error.message));
    const tabs = p.getByRole('tab');
    const source = p.locator('#source');
    const press = keys=>p.keyboard.press(keys);
    const waitTitle = name=>p.waitForFunction(expected=>document.title===expected+' · 纸间',name);
    const dialogButton = name=>p.getByRole('dialog').getByRole('button',{name,exact:true});
    await waitTitle('第一份.md');
    await app.evaluate(({dialog},files)=>{
      dialog.showOpenDialog = async (_win,options)=>{
        if (!options.properties.includes('multiSelections')) throw Error('multi-select unavailable');
        return { filePaths:files };
      };
    },[first,second,third]);
    await press('Control+/');
    await source.fill(original+'来自第一份\n');
    await source.evaluate(el=>{el.setSelectionRange(300,304);el.scrollTop=550;});
    await press('Control+Alt+o');
    await p.waitForFunction(()=>document.querySelectorAll('[role=tab]').length===3);
    assert.deepEqual(await tabs.allInnerTexts(),['第一份.md','另一份.md','第一份.md']);
    assert.notEqual(await tabs.first().getAttribute('title'),await tabs.last().getAttribute('title'));
    assert.equal(await source.inputValue(),'# 第三份\n');
    await source.fill('# 第三份修改\n');
    await press('Control+Shift+Tab');
    await waitTitle('另一份.md');
    await p.waitForFunction(()=>!document.querySelector('.doc-tab[data-dirty=true]'));
    assert.equal(await fs.readFile(first,'utf8'),original+'来自第一份\n');
    assert.equal(await fs.readFile(second,'utf8'),'# 第二份\n');
    assert.equal(await fs.readFile(third,'utf8'),'# 第三份修改\n');
    await press('Control+/');
    await p.locator('#outline').getByText('第二份',{exact:true}).waitFor();
    await tabs.first().click();
    await source.waitFor();
    assert.deepEqual(await source.evaluate(el=>[el.selectionStart,el.selectionEnd,Math.round(el.scrollTop)]),[300,304,550]);
    assert.equal(await p.locator('#source-lines > div').count(),original.split('\n').length+1);
    await tabs.nth(1).click();
    await p.locator('.vditor-ir h1').waitFor();
    assert.ok(await source.isHidden());
    console.log('PASS multi-select, same names, independent autosave, source mode, selection, scroll and outline');

    await p.locator('[data-action=settings]').click();
    await p.locator('.setting input').uncheck();
    await press('Escape');
    await p.locator('.vditor-ir h1').click();
    await press('End');
    await p.keyboard.insertText('草稿');
    await tabs.first().click();
    await source.fill('临时修改');
    await tabs.last().click();
    await press('Control+z');
    assert.equal(await source.inputValue(),'# 第三份修改\n','undo must never insert another tab’s text');
    await tabs.first().click();
    await app.evaluate(({dialog},filePath)=>{
      dialog.showSaveDialog = async ()=>({filePath});
    },second);
    await press('Control+Shift+s');
    await p.locator('#toast').filter({hasText:'其他标签页'}).waitFor();
    assert.equal(await fs.readFile(second,'utf8'),'# 第二份\n');
    await p.locator('[data-win=close]').click();
    await dialogButton('放弃修改').click();
    await dialogButton('取消').click();
    assert.equal(await source.inputValue(),'临时修改');
    assert.equal(await tabs.count(),3);
    await press('Control+w');
    await dialogButton('放弃修改').click();
    await waitTitle('● 另一份.md');
    assert.ok((await p.locator('.vditor-ir h1').innerText()).includes('草稿'));
    await press('Control+w');
    await dialogButton('保存').click();
    await waitTitle('第一份.md');
    assert.match(await fs.readFile(second,'utf8'),/第二份草稿/);
    assert.equal(await fs.readFile(first,'utf8'),original+'来自第一份\n');
    await press('Control+w');
    await p.locator('#empty').waitFor();
    assert.equal(await tabs.count(),0);
    await p.locator('#empty [data-action=new]').click();
    await p.locator('#new-name').fill('重新开始');
    await dialogButton('创建').click();
    await waitTitle('重新开始.md');
    assert.deepEqual(await tabs.allInnerTexts(),['重新开始.md']);
    assert.deepEqual(errors,[]);
    console.log('PASS save-as protection, window close cancellation, save/discard, empty state and new tab');
  } finally {
    await app.close();
    if (path.dirname(temp)===os.tmpdir() && path.basename(temp).startsWith('interleaf-tabs-')) {
      await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:150});
    }
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
