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
  const sql="SELECT 1;\n\n    SELECT '你好世界';\n-- "+'x'.repeat(200)+' 行尾';
  await fs.writeFile(file,['# 语言','~~~js\n'+code+'\n~~~','~~~sql\n'+sql+'\n~~~','尾段'].join('\n\n')+'\n');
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
    assert.equal(await blocks.nth(1).locator('.vditor-ir__preview code.language-sql.hljs').count(),1);
    assert.equal(await preview.locator('.vditor-linenumber__rows > span').count(),2);
    const sqlPreview=blocks.nth(1).locator('.vditor-ir__preview > code');
    const sqlBody=blocks.nth(1).locator('.vditor-ir__marker--pre > code');
    async function clickCharacter(token, offset) {
      const point=await token.evaluate((el,index)=>{
        const range=new Range();
        range.setStart(el.firstChild,index);range.setEnd(el.firstChild,index+1);
        const box=range.getBoundingClientRect();
        return {x:box.x+box.width/4,y:box.y+box.height/2};
      },offset);
      await p.mouse.click(point.x,point.y);
    }
    async function checkCaret(offset) {
      assert.equal(await sqlBody.evaluate(el=>{
        const sel=getSelection();
        if (!sel.isCollapsed || !el.contains(sel.focusNode)) return -1;
        const prefix=new Range();
        prefix.selectNodeContents(el);prefix.setEnd(sel.focusNode,sel.focusOffset);
        return prefix.toString().length;
      }),offset);
    }
    const leaveCode=()=>p.locator('.vditor-ir p').getByText('尾段').click();
    await sqlPreview.scrollIntoViewIfNeeded();
    await clickCharacter(sqlPreview.locator('.hljs-string'),3);
    await checkCaret(sql.indexOf('世'));
    await clickCharacter(sqlBody,sql.indexOf('好'));
    await checkCaret(sql.indexOf('好'));
    await leaveCode();
    await sqlPreview.scrollIntoViewIfNeeded();
    const box=await sqlPreview.boundingBox(), lineHeight=await sqlPreview.evaluate(el=>parseFloat(getComputedStyle(el).lineHeight));
    await p.mouse.click(box.x+200,box.y+lineHeight*1.5);
    await checkCaret(sql.indexOf('\n')+1);
    await leaveCode();
    await p.mouse.click(box.x+200,box.y+lineHeight*.5);
    await checkCaret(sql.indexOf('\n'));
    await leaveCode();
    await sqlPreview.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
    const comment=sqlPreview.locator('.hljs-comment');
    await clickCharacter(comment,(await comment.textContent()).indexOf('尾'));
    await checkCaret(sql.indexOf('尾'));
    await p.keyboard.insertText('末');
    assert.equal(await sqlBody.textContent(),sql.replace('行尾','行末尾')+'\n');
    await leaveCode();
    console.log('PASS mouse caret on highlighted and editable text, blank lines, line ends and horizontally scrolled code');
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
    const inserted=blocks.last(), body=inserted.locator('.vditor-ir__marker--pre > code');
    assert.ok(await body.evaluate(el=>el.contains(getSelection().anchorNode)),'insertion caret is in the code body');
    const hints=p.locator('.vditor-hint:visible button[data-value]');
    assert.equal(await hints.count(),0);
    await p.keyboard.type('abc');assert.equal(await hints.count(),0);
    await p.keyboard.press('Enter');await p.keyboard.insertText('第二行');
    assert.equal(await body.textContent(),'abc\n第二行\n');
    assert.equal(await inserted.locator('[data-type="code-block-info"]').textContent(),'\u200b');
    await p.waitForFunction(()=>document.querySelector('.vditor-ir__node--expand > .vditor-ir__marker--pre')?.dataset.lineNumbers==='1\n2');
    assert.ok(await inserted.evaluate(el=>el.offsetHeight < 3*parseFloat(getComputedStyle(el).lineHeight)),'two code lines fit without extra fence rows');
    await select.waitFor();await select.selectOption('python');await p.keyboard.press('Enter');await p.keyboard.insertText('return False');
    await p.waitForFunction(()=>[...CSS.highlights].some(([name,group])=>name.startsWith('md-code-') && [...group].some(r=>r.toString()==='False')));
    await select.selectOption('');assert.equal(await blocks.last().locator('[data-type="code-block-info"]').textContent(),'\u200b');
    await p.keyboard.press('Control+/');await source.waitFor();
    assert.match(await source.inputValue(),/[`~]{3}\nabc\n第二行\nreturn False\n[`~]{3}/);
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
    console.log('PASS direct code entry, compact numbered blocks, language picker, live syntax colors, undo/redo, source fences, two themes, save and reload');
  } finally {
    await app.close();
    if(path.dirname(dir)===os.tmpdir() && path.basename(dir).startsWith('mdreader-code-lang-')) await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
