const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

async function main() {
  const project = path.resolve(__dirname, '..');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(),'mdreader-blocks-'));
  const file = path.join(temp, '排版.md');
  const fence = String.fromCharCode(96).repeat(3);
  const text = [
    '# 排版', '| 项目 | 数值 |\n| --- | ---: |\n| 半径 | 2 |',
    fence+'python\nprint("<标签>")\n'+fence, '已有公式 $3+4=7$。', '$$\n\\frac{1}{2}\n$$', '甲待替换乙'
  ].join('\n\n')+'\n';
  await fs.writeFile(file,text);
  const exe = process.argv[2];
  const app = await _electron.launch({executablePath:exe||require('electron'),args:exe?[file]:[project,file],env:{...process.env,MDREADER_PROFILE:path.join(temp,'profile')}});
  try {
    const p = await app.firstWindow(), rich = p.locator('.vditor-ir pre[contenteditable]'), source=p.locator('#source');
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.route(/^https?:\/\//, route=>route.abort());
    async function insert(name) {
      const count = name==='表格' ? await rich.locator('table').count() : 0;
      const sourceOpen = await source.isVisible();
      await p.locator('.app-menus [data-menu="insert"]').click();
      await p.getByRole('menuitem',{name,exact:true}).click();
      if(name==='表格'){
        await p.locator('#dialog .primary').click();
        if(sourceOpen) await p.waitForFunction(()=>document.querySelector('#source').value.includes('| 列 1 | 列 2 | 列 3 |'));
        else await rich.locator('table').nth(count).waitFor();
      }
    }
    async function formula(name, tex) {
      await insert(name);await p.locator('#formula-input').fill(tex);
      await p.locator('.formula-preview .katex').waitFor();
      await p.locator('#dialog .primary').click();
      await p.waitForFunction(tex=>{
        const source=document.querySelector('#source');
        if(!source.hidden)return source.value.includes(tex);
        return [...document.querySelectorAll('.vditor-ir [data-math]')].some(n=>n.dataset.math.trim()===tex && n.querySelector('.katex'));
      },tex,{timeout:4000});
    }
    await p.waitForFunction(()=>document.title==='排版.md · 纸间');
    await rich.locator('[data-math="3+4=7"] .katex').waitFor();
    await rich.locator('[data-type="math-block"] .katex').first().waitFor();
    assert.equal(await rich.locator('tbody td').first().innerText(),'半径');
    await rich.locator('.hljs .hljs-string').first().waitFor();
    assert.match(await rich.locator('.hljs').first().innerText(),/print\("<标签>"\)/);
    await rich.locator('p').filter({hasText:'甲待替换乙'}).evaluate(el=>{
      el.closest('[contenteditable]').focus();
      const r=document.createRange();r.setStart(el.firstChild,1);r.setEnd(el.firstChild,4);
      getSelection().removeAllRanges();getSelection().addRange(r);
    });
    await insert('行内公式…');
    assert.equal(await p.locator('#formula-input').inputValue(),'待替换');
    await p.locator('#formula-input').fill('\\notAFormulaCommand');
    assert.ok(await p.locator('#dialog .primary').isDisabled());
    await p.locator('#formula-input').fill('2+2=4');
    await p.locator('#dialog .primary').click();
    await rich.locator('[data-math="2+2=4"] .katex').waitFor();
    await p.keyboard.press('Control+/');
    assert.ok((await source.inputValue()).includes('甲$2+2=4$乙'));
    await source.evaluate(el=>{el.focus();el.setSelectionRange(el.value.length,el.value.length);});
    await formula('公式块…','\\sum_{i=1}^{n} i');
    assert.ok((await source.inputValue()).includes('$$\n\\sum_{i=1}^{n} i\n$$'));
    await source.press('Control+End');await insert('代码块');
    await p.keyboard.insertText('a < b');
    await source.press('Control+End');await insert('表格');
    await p.keyboard.press('Control+/');
    assert.equal(await rich.locator('table').count(),2);
    assert.equal(await rich.locator('div[data-type="code-block"]').count(),2);
    await rich.locator('p').filter({hasText:'甲'}).click();
    await formula('公式块…','\\sqrt{a^2+b^2}');
    await rich.focus();await p.keyboard.press('Control+End');await p.keyboard.press('Enter');
    await insert('表格');
    assert.equal(await rich.locator('table').count(),3);
    await rich.locator('table').last().locator('td').first().click();await p.keyboard.insertText('可编辑');
    await rich.focus();await p.keyboard.press('Control+End');await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter');
    await p.waitForFunction(()=>!document.querySelector('.vditor-toolbar [data-type="code"]').classList.contains('vditor-menu--disabled'));
    await insert('代码块');
    assert.equal(await rich.locator('div[data-type="code-block"]').count(),3);
    await p.keyboard.press('Control+s');
    await p.waitForFunction(()=>document.querySelector('#save-state').textContent==='已保存');
    const saved=await fs.readFile(file,'utf8');
    for(const value of ['甲$2+2=4$乙','\\sum_{i=1}^{n} i','\\sqrt{a^2+b^2}','a < b','可编辑','print("<标签>")']) assert.ok(saved.includes(value),value);
    assert.doesNotMatch(saved,/<span class="katex|data-math=|hljs-string/);
    await p.locator('.doc-options').click();await p.getByRole('menuitem',{name:'重新载入'}).click();
    await rich.locator('[data-math="2+2=4"] .katex').waitFor();
    await p.keyboard.press('Control+n');await p.locator('#new-name').fill('空白.md');await p.locator('#dialog .primary').click();
    await p.waitForFunction(()=>document.title==='空白.md · 纸间');
    await formula('行内公式…','x^2');
    await p.keyboard.press('Control+/');assert.equal((await source.inputValue()).trim(),'$x^2$');
    assert.deepEqual(errors,[]);
    console.log('PASS offline table, fenced code, inline and display math, both insertion modes, selection, save and reload');
  } finally {
    await app.close();
    if(path.dirname(temp)===os.tmpdir()&&path.basename(temp).startsWith('mdreader-blocks-')) await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
