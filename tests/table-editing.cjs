const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {_electron} = require('playwright-core');

async function main() {
  const project=path.resolve(__dirname,'..'), exe=process.argv[2];
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'mdreader-table-edit-'));
  const file=path.join(temp,'表格编辑.md');
  const initial=['# 测试','~~~js\nconst x = 1;\n~~~','| 名称 | 数量 |\n| :--- | ---: |\n| **甲** | 2 |\n| [乙](https://example.org) | 3 |','末段'].join('\n\n')+'\n';
  await fs.writeFile(file,initial);
  const app=await _electron.launch({executablePath:exe||require('electron'),args:exe?[file]:[project,file],env:{...process.env,MDREADER_PROFILE:path.join(temp,'profile')}});
  try {
    const p=await app.firstWindow(), rich=p.locator('.vditor-ir pre[contenteditable]'), tables=rich.locator('table'), source=p.locator('#source');
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.waitForFunction(()=>document.title==='表格编辑.md · 纸间');
    const block=rich.locator('div[data-type="code-block"]'), preview=block.locator(':scope > .vditor-ir__preview');
    const code=block.locator(':scope > .vditor-ir__marker--pre');
    await preview.click();
    await p.waitForFunction(()=>document.querySelector('div[data-type="code-block"]').classList.contains('vditor-ir__node--expand'));
    assert.equal(await preview.isVisible(),false,'editing a fenced block should show only the editable code');
    assert.ok(await code.isVisible());
    await p.keyboard.press('End');await p.keyboard.insertText(' // edited');
    await rich.getByText('末段',{exact:true}).click();
    await preview.waitFor({state:'visible'});
    assert.match(await preview.innerText(),/edited/);
    await code.waitFor({state:'hidden'});
    console.log('PASS one code surface while editing, highlighted preview on leaving');

    async function insert(rows,columns,shortcut=false) {
      if(shortcut) await p.keyboard.press('Control+m');
      else {await p.locator('.app-menus [data-menu="insert"]').click();await p.getByRole('menuitem',{name:'表格',exact:true}).click();}
      await p.locator('#table-rows').fill(String(rows));await p.locator('#table-columns').fill(String(columns));
      await p.locator('#dialog .primary').click();await p.locator('#dialog').waitFor({state:'hidden'});
    }
    async function cellAction(row,col,label,toolbar=false) {
      const cell=tables.first().locator('tr').nth(row).locator('td,th').nth(col);
      await cell.click({button:toolbar?'left':'right'});
      if(toolbar) await p.getByRole('button',{name:'表格操作',exact:true}).click();
      await p.getByRole('menuitem',{name:label,exact:true}).click();
    }
    async function shape(index,rows,columns) {
      await p.waitForFunction(({index,rows,columns})=>{
        const table=document.querySelectorAll('.vditor-ir table')[index];
        return table?.rows.length===rows&&[...table.rows].every(row=>row.cells.length===columns);
      },{index,rows,columns},{timeout:3000});
    }
    await cellAction(1,1,'在下方插入行',true);await shape(0,4,2);
    await cellAction(2,0,'在上方插入行');await shape(0,5,2);
    await cellAction(2,1,'在左侧插入列');await shape(0,5,3);
    await cellAction(3,1,'在右侧插入列');await shape(0,5,4);
    await cellAction(3,2,'删除当前列');await shape(0,5,3);
    await p.keyboard.press('Control+z');await shape(0,5,4);
    await p.keyboard.press('Control+y');await shape(0,5,3);
    await cellAction(2,0,'删除当前行');await shape(0,4,3);
    await cellAction(0,0,'在上方插入行');await shape(0,5,3);
    assert.equal((await tables.first().locator('tbody tr').first().locator('td').first().innerText()).trim(),'名称');
    await cellAction(0,0,'删除当前行');await shape(0,4,3);
    assert.equal((await tables.first().locator('th').first().innerText()).trim(),'名称');
    assert.equal(await tables.first().locator('th').last().getAttribute('align'),'right');
    await rich.getByText('末段',{exact:true}).click();await p.keyboard.press('End');
    await p.keyboard.press('Control+m');
    await p.locator('#table-rows').fill('0');
    await p.locator('#dialog .primary').click();
    assert.ok(await p.locator('#table-rows').evaluate(input=>!input.validity.valid));
    await p.getByRole('button',{name:'取消',exact:true}).click();
    assert.equal(await tables.count(),1);
    await insert(4,5);await shape(1,4,5);
    await p.keyboard.press('Control+/');
    const raw=await source.inputValue();
    assert.ok(raw.includes('**甲**')&&raw.includes('[乙](https://example.org)')&&raw.includes('// edited'));
    assert.equal(raw.match(/const x = 1;/g).length,1);
    await source.press('Control+End');await insert(1,1,true);
    await p.keyboard.press('Control+/');await shape(2,1,1);
    await tables.nth(2).locator('th').click();await p.keyboard.press('ArrowDown');
    assert.ok(await p.evaluate(()=>!getSelection().anchorNode.parentElement.closest('table')));
    await tables.nth(2).locator('th').click();await p.keyboard.press('Control+Equal');await shape(2,2,1);
    await p.keyboard.press('Control+Minus');await shape(2,1,1);
    await tables.nth(2).locator('th').click({button:'right'});
    await p.getByRole('menuitem',{name:'删除最后一列（移除表格）'}).click();
    await p.waitForFunction(()=>document.querySelectorAll('.vditor-ir table').length===2);
    await p.keyboard.press('Control+z');await shape(2,1,1);
    await p.keyboard.press('Control+s');
    await p.waitForFunction(()=>document.querySelector('#save-state').textContent==='已保存');
    await p.locator('.doc-options').click();await p.getByRole('menuitem',{name:'重新载入'}).click();
    await shape(0,4,3);await shape(1,4,5);await shape(2,1,1);
    assert.deepEqual(errors,[]);
    console.log('PASS dimensions, cell toolbar and context menu, header promotion, undo/redo, source insertion and reopen');
  } finally {
    await app.close();
    if(path.dirname(temp)===os.tmpdir()&&path.basename(temp).startsWith('mdreader-table-edit-'))await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
