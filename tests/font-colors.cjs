const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

async function main() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(),'interleaf-font-color-'));
  const file = path.join(temp,'颜色.md');
  const original = [
    '# 标题', '前<font color="red">红色 **加粗** <font color="#0000ff">蓝色</font>回红</font>后',
    "| 表头 |\n| --- |\n| <FONT COLOR='green'>表内</FONT> |",
    '行内代码 `<font color="red">字面量</font>`',
    '~~~html\n<font color="red">代码示例</font>\n~~~',
    '转义 \\<font color="red">转义标签\\</font>',
    '<font color="not-a-color">无效颜色</font>',
    '未闭合<font color="purple">不染整篇'
  ].join('\n\n')+'\n';
  await fs.writeFile(file,original);
  const app = await _electron.launch({executablePath:require('electron'),args:[path.resolve(__dirname,'..'),file],
    env:{...process.env,MDREADER_PROFILE:path.join(temp,'profile')}});
  try {
    const page = await app.firstWindow();
    const rich = page.locator('.vditor-ir pre[contenteditable]');
    const source = page.locator('#source');
    const waitForColor = (text,color) => page.waitForFunction(({text,color})=>{
      for(const [name,highlight] of CSS.highlights) {
        if(!name.startsWith('interleaf-font-')) continue;
        for(const range of highlight) {
          if(range.toString()===text && getComputedStyle(range.startContainer.parentElement,'::highlight('+name+')').color===color) return true;
        }
      }
      return false;
    },{text,color},{timeout:5000});
    await waitForColor('加粗','rgb(255, 0, 0)');
    await waitForColor('蓝色','rgb(0, 0, 255)');
    await waitForColor('回红','rgb(255, 0, 0)');
    await waitForColor('表内','rgb(0, 128, 0)');
    const painted = await page.evaluate(()=>[...CSS.highlights].filter(([name])=>name.startsWith('interleaf-font-'))
      .flatMap(([,highlight])=>[...highlight].map(range=>range.toString())).join(''));
    assert.doesNotMatch(painted,/字面量|代码示例|转义标签|无效颜色|不染整篇|前|后/);
    await page.keyboard.press('Control+/');
    assert.equal(await source.inputValue(),original);
    await source.fill(original.replace('color="red"','color="#a020f0"'));
    await page.keyboard.press('Control+/');
    await waitForColor('加粗','rgb(160, 32, 240)');
    await rich.locator('strong').evaluate(el=>{
      const range=new Range();
      range.selectNodeContents(el);
      const selection=getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.keyboard.insertText('改后');
    await waitForColor('改后','rgb(160, 32, 240)');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(()=>document.querySelector('#save-state').textContent==='已保存');
    const saved=await fs.readFile(file,'utf8');
    assert.match(saved,/<font color="#a020f0">红色 \*\*改后\*\*/);
    assert.match(saved,/<font color="#0000ff">蓝色<\/font>回红<\/font>/);
    await page.locator('.doc-options').click();
    await page.getByRole('menuitem',{name:'重新载入'}).click();
    await waitForColor('改后','rgb(160, 32, 240)');
    console.log('PASS inline and nested colors, table cells, literal code, invalid tags, source round trip, rich edit, save and reload');
  } finally {
    await app.close();
    if(path.dirname(temp)===os.tmpdir() && path.basename(temp).startsWith('interleaf-font-color-'))
      await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});
