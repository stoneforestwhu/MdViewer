const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

async function main() {
  const project=path.resolve(__dirname,'..'), exe=process.argv[2];
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mdreader-code-lang-'));
  const file=path.join(dir,'代码语言.md');
  const code='def greet(name):\n    return "你好 " + name';
  await fs.writeFile(file,['# 语言','~~~js\n'+code+'\n~~~','~~~sql\nSELECT 1;\n~~~','尾段'].join('\n\n')+'\n');
  const app=await _electron.launch({executablePath:exe||require('electron'),args:exe?[file]:[project,file],env:{...process.env,MDREADER_PROFILE:path.join(dir,'profile')}});
  try {
    const p=await app.firstWindow(), errors=[];
    p.on('pageerror',error=>errors.push(error.message));
    const blocks=p.locator('.vditor-ir div[data-type="code-block"]');
    const first=blocks.first(), preview=first.locator('.vditor-ir__preview'), source=p.locator('#source');
    const select=p.getByRole('combobox',{name:'代码块语言'});
    await p.waitForFunction(()=>document.title==='代码语言.md · 纸间');
    await preview.locator('.hljs').waitFor();
    await preview.click();await select.waitFor();
    assert.equal(await select.inputValue(),'js');
    const bounds=await first.boundingBox(), picker=await select.boundingBox();
    assert.ok(picker.x >= bounds.x && picker.y >= bounds.y && picker.y < bounds.y+40,'picker on the code block');
    await select.focus();
    assert.ok(Math.abs((await select.boundingBox()).y-picker.y)<2,'picker stays on block when focused');
    await select.selectOption('python');
    await p.waitForFunction(()=>[...document.querySelectorAll('.vditor-ir__preview .language-python .hljs-keyword')].some(el=>el.textContent==='def'));
    const colors=()=>p.evaluate(()=>[...CSS.highlights].filter(([name])=>name.startsWith('md-code-')).flatMap(([,group])=>[...group].map(r=>r.toString())));
    await p.waitForFunction(()=>[...CSS.highlights].some(([name,group])=>name.startsWith('md-code-') && [...group].some(r=>r.toString()==='def')));
    assert.ok((await colors()).includes('"你好 "'));
    assert.equal(await preview.isVisible(),false);
    const originalBody=await first.locator('.vditor-ir__marker--pre code').textContent();
    await p.keyboard.press('Control+z');
    await p.waitForFunction(()=>document.querySelector('.vditor-ir [data-type="code-block-info"]').textContent.includes('js'));
    await p.keyboard.press('Control+y');
    await p.waitForFunction(()=>document.querySelector('.vditor-ir [data-type="code-block-info"]').textContent.includes('python'));
    await p.locator('.vditor-ir p').getByText('尾段').click();
    await preview.waitFor();
    await preview.locator('.hljs-keyword').filter({hasText:'def'}).waitFor();
    assert.equal((await preview.locator('code').textContent()).trimEnd(),code);
    assert.equal(await blocks.nth(1).locator('.vditor-ir__preview code').getAttribute('class'),'language-sql hljs');
    async function checkPanel() {
      const style=await first.evaluate(el=>({panel:getComputedStyle(el).backgroundColor,paper:getComputedStyle(document.body).backgroundColor,border:getComputedStyle(el).borderTopStyle,code:getComputedStyle(el.querySelector('.vditor-ir__preview code')).backgroundColor}));
      assert.notEqual(style.panel,style.paper);assert.equal(style.border,'solid');assert.equal(style.code,'rgba(0, 0, 0, 0)');
      return style.panel;
    }
    const light=await checkPanel();
    await p.locator('[data-action="settings"]').click();await p.locator('.setting select').first().selectOption('dark');
    await p.keyboard.press('Escape');assert.notEqual(await checkPanel(),light);
    await p.waitForFunction(()=>document.querySelector('#vditorHljsStyle').href.includes('github-dark'));
    await p.keyboard.press('Control+s');await p.waitForFunction(()=>document.getElementById('save-state').textContent==='已保存');
    assert.match(await fs.readFile(file,'utf8'),/[\x60~]{3}python/);
    await p.locator('.doc-options').click();await p.getByRole('menuitem',{name:'重新载入'}).click();
    await preview.locator('.language-python .hljs-keyword').first().waitFor();
    assert.equal(await first.locator('.vditor-ir__marker--pre code').textContent(),originalBody);
    await p.locator('.vditor-ir p').getByText('尾段').click();await p.keyboard.press('End');await p.keyboard.press('Enter');
    await p.locator('.app-menus [data-menu="insert"]').click();await p.getByRole('menuitem',{name:'代码块',exact:true}).click();
    await select.waitFor();await select.selectOption('python');await p.keyboard.insertText('return False');
    await p.waitForFunction(()=>[...CSS.highlights].some(([name,group])=>name.startsWith('md-code-') && [...group].some(r=>r.toString()==='False')));
    await select.selectOption('');assert.equal(await blocks.last().locator('[data-type="code-block-info"]').textContent(),'\u200b');
    await p.keyboard.press('Control+/');await source.waitFor();
    const raw='前言\n\n> ~~~~js caption\n> const n = 1;\n> ~~~~\n\n段尾';
    await source.fill(raw);await source.evaluate(el=>el.setSelectionRange(el.value.indexOf('const n')+8,el.value.indexOf('const n')+8));
    await select.waitFor();assert.equal(await select.inputValue(),'js');
    await select.selectOption('typescript');
    assert.equal(await source.inputValue(),raw.replace('~~~~js','~~~~typescript'));
    assert.equal(await source.evaluate(el=>el.selectionStart),raw.indexOf('const n')+8+'typescript'.length-2);
    await source.press('Control+z');assert.equal(await source.inputValue(),raw);
    await source.press('Control+End');await p.locator('.app-menus [data-menu="insert"]').click();await p.getByRole('menuitem',{name:'代码块',exact:true}).click();
    await select.waitFor();await select.selectOption('json');await p.keyboard.insertText('{"ok": true}');
    assert.match(await source.inputValue(),/[\x60]{3}json\n\{"ok": true\}/);
    assert.deepEqual(errors,[]);
    console.log('PASS language picker, live syntax colors, aliases, undo/redo, source fences, two themes, save and reload');
  } finally {
    await app.close();
    if(path.dirname(dir)===os.tmpdir() && path.basename(dir).startsWith('mdreader-code-lang-')) await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
