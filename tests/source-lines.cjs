const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

async function main() {
  const root = path.resolve(__dirname, '..');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'interleaf-source-lines-'));
  const file = path.join(temp, '行号.md');
  const lines = ['# 中文标题', '', '长行\t' + '中英文 long words '.repeat(40),
    '  <行号>\t正文  ', ...Array.from({length:130}, (_,i) => '第 '+(i+5)+' 行内容'), ''];
  const original = lines.join('\n');
  await fs.writeFile(file, original);
  const app = await _electron.launch({executablePath:require('electron'), args:[root,file],
    env:{...process.env,MDREADER_PROFILE:path.join(temp,'profile')}});
  try {
    const page = await app.firstWindow(), source = page.locator('#source');
    await page.waitForFunction(()=>document.title==='行号.md · 纸间');
    await page.keyboard.press('Control+/');
    await source.waitFor();
    await page.waitForFunction(n=>document.querySelector('#source-lines').childElementCount===n,lines.length);
    const widths = [1200, 700, 1550];
    for (const width of widths) {
      await app.evaluate(({BrowserWindow}, width)=>BrowserWindow.getAllWindows()[0].setSize(width,650),width);
      await page.waitForFunction(width=>innerWidth===width,width);
      const layout = await page.evaluate(()=>{
        const el=document.querySelector('#source'),g=document.querySelector('#source-lines');
        const lineHeight=parseFloat(getComputedStyle(el).lineHeight);
        return { source:el.scrollHeight, mirror:g.scrollHeight,
          wrapped:g.children[2].getBoundingClientRect().height > lineHeight*2,
          visible:getComputedStyle(g.firstElementChild,'::before').visibility,
          numbers:[1,10,100].map(n=>{
            const style=getComputedStyle(g.children[n-1],'::before');
            return {width:parseFloat(style.width),height:parseFloat(style.height)};
          }),
          lineHeight,
          inset:getComputedStyle(el).paddingLeft,mirrorInset:getComputedStyle(g).paddingLeft };
      });
      assert.ok(Math.abs(layout.source-layout.mirror)<=1,JSON.stringify({width,...layout}));
      assert.equal(layout.wrapped,true);
      assert.equal(layout.visible,'visible');
      assert.equal(layout.inset,layout.mirrorInset);
      for (const [index,number] of layout.numbers.entries()) {
        assert.ok(Math.abs(number.height-layout.lineHeight)<1,'each number must fit on one visual row');
        assert.ok(number.width >= (index+1)*layout.numbers[0].width-1);
        assert.ok(number.width+8 <= parseFloat(layout.inset),'digits must fit inside the gutter');
      }
      await source.evaluate(el=>{el.scrollTop=el.scrollHeight});
      await page.waitForFunction(()=>Math.abs(document.querySelector('#source').scrollTop-document.querySelector('#source-lines').scrollTop)<1);
    }
    await source.press('Control+End');await source.press('Enter');
    await page.waitForFunction(n=>document.querySelector('#source-lines').childElementCount===n,lines.length+1);
    await source.press('Backspace');await page.keyboard.press('Control+s');
    assert.equal(await source.inputValue(),original);
    await page.keyboard.press('Control+/');
    assert.ok(await page.locator('#source-lines').isHidden());
    assert.equal(await fs.readFile(file,'utf8'),original);
    console.log('PASS source gutter wraps and scrolls with the textarea, tracks empty lines and edits, and preserves saved Markdown');
  } finally {
    await app.close();
    if (path.dirname(temp)===os.tmpdir() && path.basename(temp).startsWith('interleaf-source-lines-'))
      await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});
