const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { _electron } = require('playwright-core');

async function main() {
  const project = path.resolve(__dirname, '..');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'mdreader-images-'));
  const folder = path.join(temp, 'notes'), pictures = path.join(temp, '图片 根目录');
  const doc = path.join(folder, '测试.md'), sibling = path.join(temp, '上级 空格.png');
  const asset = 'attachments/0fff98e4-%E6%96%B0%E5%AF%B9%E8%AF%9D.png';
  await fs.mkdir(folder);
  await fs.mkdir(path.join(pictures, 'attachments'), {recursive:true});
  await fs.copyFile(path.join(project, 'assets/icon.png'), sibling);
  await fs.copyFile(sibling, path.join(pictures, decodeURIComponent(asset)));
  const markdown = ['# 图片', '![相对]('+asset+')', '![根路径](/'+asset+')', '![上级](../上级 空格.png)',
    '![盘符]('+sibling+')', '![文件 URL]('+pathToFileURL(sibling).href+')', '<img src="/'+asset+'" width="85" />'].join('\n\n')+'\n';
  await fs.writeFile(doc, markdown);
  let app, page;
  const executablePath = process.argv[2] || require('electron');
  async function launch() {
    app = await _electron.launch({executablePath, args:process.argv[2]?[doc]:[project,doc], env:{...process.env,MDREADER_PROFILE:path.join(temp,'profile')}});
    page = await app.firstWindow();
    await page.waitForFunction(()=>document.title==='测试.md · 纸间');
  }
  async function quit() {
    if (app) await app.close().catch(()=>{});
    app = null;
  }
  async function checkImages(loaded) {
    await page.waitForFunction(expected=>{
      const images = [...document.querySelectorAll('.vditor-ir img')];
      return images.length===6 && images.every((img,index)=>img.complete && img.naturalWidth===(expected.includes(index)?256:0));
    },loaded,{timeout:6000});
  }
  async function imageSettings() {
    await page.locator('.app-menus [data-menu="format"]').click();
    await page.getByRole('menuitem',{name:'图片根目录…'}).click();
  }
  try {
    await launch();
    await checkImages([2,3,4]);
    await imageSettings();
    await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({filePaths:[folder]});},pictures);
    await page.getByRole('button',{name:'选择文件夹…'}).click();
    await checkImages([0,1,2,3,4,5]);
    assert.equal(await page.locator('.image-root-path').innerText(),await fs.realpath(pictures));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+/');
    assert.equal(await page.locator('#source').inputValue(),markdown);
    await page.keyboard.press('Control+/');
    await checkImages([0,1,2,3,4,5]);
    await page.locator('.vditor-ir h1').click();
    await page.keyboard.press('End');await page.keyboard.press('Enter');await page.keyboard.insertText('追加一段');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(()=>document.querySelector('#save-state').textContent==='已保存');
    const saved = await fs.readFile(doc,'utf8');
    assert.ok(saved.includes('追加一段')&&saved.includes('![相对]('+asset+')')&&saved.includes('<img src="/'+asset+'" width="85" />'));
    assert.doesNotMatch(saved,/mdreader:\/\/|srcset=|\/media\/[a-f0-9-]{36}/);
    await quit();await launch();
    await checkImages([0,1,2,3,4,5]);
    await imageSettings();await page.getByRole('button',{name:'恢复默认'}).click();
    await checkImages([2,3,4]);await page.keyboard.press('Escape');
    await page.keyboard.press('Control+/');
    await page.locator('#source').fill('---\ntypora-root-url: "../图片 根目录"\n---\n\n'+markdown);
    await page.keyboard.press('Control+/');await checkImages([0,1,2,3,4,5]);
    console.log('PASS encoded attachment, roots, parent and Windows paths, HTML, source integrity, restart, reset and front matter');
  } finally {
    await quit();
    if (path.dirname(temp)===os.tmpdir() && path.basename(temp).startsWith('mdreader-images-')) await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
