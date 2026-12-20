import { browserApi } from './browser.js';
import { documentImageRoot, setImageContext } from './images.js';
import { $, $$, node, icon, initIcons, notify, failure, button, showDialog, choices, promptName, pickDocument } from './ui.js';
import { initEditor, setText, editorView, restoreView, sync, format, toggleSource, isSource, focusEditor, insertMarkdown, insertFormula, findInDocument, closeFind, tableAction, leaveHeaderOnlyTable, updateCodeTheme } from './editing.js';
import { tableCell } from './tables.js';

const native = window.nativeMdReader, api = native || browserApi;
const defaults = { auto:true, theme:'light', size:17, font:'serif' };
let prefs;
try { prefs={...defaults,...JSON.parse(localStorage.getItem('mdreader.preferences')||'{}')}; } catch {prefs={...defaults};}
let library={name:'我的笔记本',items:[]}, queue=Promise.resolve(), currentMenu;
const external=new Map();
const allItems=()=>[...new Map([...external.values(),...library.items].filter(item=>item.kind==='file').map(item=>[item.id,item])).values()];
function run(fn) {
  const work=queue.then(fn);queue=work.catch(failure);return queue;
}
async function switchDocument(operation) {
  const area = $('.paper-area');
  if (active) {
    sync();
    active.view = editorView();
  }
  area.inert = true;
  try { return await operation(); }
  finally {
    area.inert = false;
    if (active) restoreView(active.view);
  }
}
function applyPrefs() {
  document.body.classList.toggle('night',prefs.theme==='dark');
  updateCodeTheme();
  document.documentElement.style.setProperty('--doc-size',prefs.size+'px');
  if(prefs.font==='sans')document.documentElement.style.setProperty('--font-doc','var(--font-ui)');else document.documentElement.style.removeProperty('--font-doc');
  localStorage.setItem('mdreader.preferences',JSON.stringify(prefs));
}
const tabs = [];
const tabList = $('#tabs');
let active = null;

function state(tab, label) {
  if (tab) {
    tab.element.dataset.dirty = String(tab.dirty);
    tab.element.querySelector('.tab-name').setAttribute('aria-description',tab.dirty ? '未保存' : '已保存');
  }
  if (tab !== active) return;
  const status = $('#save-state');
  status.dataset.dirty = String(!!tab?.dirty);
  status.replaceChildren(node('span'),document.createTextNode(label || tab?.error || (tab?.dirty ? '待保存' : '已保存')));
  document.title = (tab?.dirty ? '● ' : '') + (tab ? tab.doc.name+' · ' : '') + '纸间';
}
function scheduleSave(tab) {
  clearTimeout(tab.timer);
  if (!tab.dirty || !prefs.auto) return;
  tab.timer = setTimeout(()=>run(async()=>{
    if (prefs.auto && tabs.includes(tab)) await save(tab);
  }),650);
}
function change(text) {
  if (!active) return;
  active.doc.text = text;
  active.error = '';
  setImageContext(active.doc,library.imageRoot);
  state(active);
  scheduleSave(active);
}
async function save(tab = active) {
  if (!tab) return true;
  if (tab === active) sync();
  clearTimeout(tab.timer);
  if (!tab.dirty) return true;
  const snapshot = {...tab.doc};
  state(tab,'保存中…');
  try {
    tab.doc.revision = await api.save(snapshot);
    tab.saved = snapshot.text;
    tab.error = '';
    state(tab);
    return !tab.dirty;
  } catch (error) {
    tab.error = '保存失败';
    state(tab);
    throw error;
  }
}
async function saveAs() {
  if (!active) return;
  const others = tabs.filter(tab=>tab!==active).map(tab=>tab.doc.id);
  const copy = await api.saveAs({...active.doc},others);
  if (!copy) return;
  replaceCurrent(copy);
  notify('已另存为 '+copy.name);
}
async function mayClose(tab) {
  if (!tab.dirty) return true;
  if (prefs.auto) {
    try { return await save(tab); }
    catch (error) { failure(error); }
  }
  const name = tab.doc.path || tab.doc.rel;
  const choice = await choices('保存文档？',name+' 有尚未写入的修改。',[
    ['cancel','取消'],['discard','放弃修改'],['save','保存','primary']
  ]);
  if (choice==='save') return save(tab);
  return choice==='discard';
}
async function mayCloseAll() {
  for (const tab of tabs) {
    if (!await mayClose(tab)) return false;
  }
  return true;
}
function createTab(doc) {
  const tab = {
    doc, saved:doc.text, element:node('div','doc-tab'),
    get dirty() { return this.doc.text !== this.saved; }
  };
  const select = button('','tab-name',()=>switchTo(tab));
  select.title = doc.path || doc.rel;
  select.setAttribute('role','tab');
  select.setAttribute('aria-selected','false');
  select.tabIndex = -1;
  select.append(icon('file-text'),node('span','',doc.name));
  const close = button('','tab-close',()=>run(()=>switchDocument(()=>closeTab(tab))));
  close.title = '关闭 '+doc.name;
  close.setAttribute('aria-label',close.title);
  close.append(icon('x'));
  tab.element.append(select,close);
  if (!library.items.some(item=>item.id===doc.id)) {
    external.set(doc.id,{id:doc.id,rel:doc.rel,kind:'file',external:true});
  }
  return tab;
}
function activate(tab) {
  closeFind();
  active = tab;
  for (const item of tabs) {
    const select = item.element.querySelector('.tab-name');
    select.setAttribute('aria-selected',String(item===tab));
    select.tabIndex = item===tab ? 0 : -1;
  }
  const doc = tab?.doc;
  $('#empty').hidden = !!doc;
  $$('.toolbar button').forEach(b=>b.disabled=!doc);
  $('#mode-status').disabled = !doc;
  $('#eol').textContent = doc?.eol || 'LF';
  setImageContext(doc,library.imageRoot,true,true);
  setText(doc?.text || '',doc?.id,tab?.view);
  if (tab) {
    tab.element.scrollIntoView({block:'nearest',inline:'nearest'});
    localStorage.setItem('mdreader.last.'+library.name,doc.rel);
  }
  state(tab,doc ? '' : '无文档');
}
function switchTo(tab) {
  run(()=>switchDocument(()=>{
    if (tabs.includes(tab) && active!==tab) activate(tab);
  }));
}
function cycleTab(step) {
  if (tabs.length < 2) return;
  const index = (tabs.indexOf(active)+step+tabs.length)%tabs.length;
  activate(tabs[index]);
}
function openDocuments(documents) {
  let next;
  for (const doc of documents) {
    if (!doc) continue;
    if (doc.error) { failure(doc.error); continue; }
    next = tabs.find(tab=>tab.doc.id===(doc.activateId || doc.id));
    if (doc.activateId) continue;
    if (!next) {
      next = createTab(doc);
      tabs.push(next);
      tabList.append(next.element);
    }
  }
  if (next && next!==active) activate(next);
}
function replaceCurrent(doc) {
  clearTimeout(active.timer);
  const next = createTab(doc);
  tabs[tabs.indexOf(active)] = next;
  active.element.replaceWith(next.element);
  activate(next);
}
async function closeTab(tab) {
  const index = tabs.indexOf(tab);
  if (index<0 || !await mayClose(tab)) return;
  clearTimeout(tab.timer);
  if (native) await native.release(tab.doc.id);
  tab.element.remove();
  tabs.splice(index,1);
  if (tab===active) activate(tabs[index] || tabs.at(-1) || null);
}
tabList.addEventListener('wheel',event=>{
  if (event.deltaY && tabList.scrollWidth>tabList.clientWidth) {
    event.preventDefault();
    tabList.scrollLeft += event.deltaY;
  }
},{passive:false});
tabList.addEventListener('keydown',event=>{
  if (event.key!=='ArrowLeft' && event.key!=='ArrowRight') return;
  event.preventDefault();
  dispatch(event.key==='ArrowLeft' ? 'prev-tab' : 'next-tab');
});
async function chooseDoc(id) {
  const existing = tabs.find(tab=>tab.doc.id===id);
  if (existing) {
    if (existing!==active) activate(existing);
  } else openDocuments([await api.read(id)]);
}
async function firstDoc() {
  const items=library.items.filter(x=>x.kind==='file'),last=localStorage.getItem('mdreader.last.'+library.name);
  const first=items.find(x=>x.rel===last)||items.find(x=>x.rel==='旅行手记/山间漫步.md')||items[0];
  if (first) await chooseDoc(first.id);
  if (!active) activate(null);
}
async function newDoc() {
  const name = await promptName();
  if (name) openDocuments([await api.new(name,active?.doc.id)]);
}
async function openDoc(asTab = false) {
  openDocuments(await api.open(asTab));
}
async function openFolder() {
  if (!await mayCloseAll()) return;
  const next = await api.folder();
  if (!next) return;
  for (const tab of tabs) clearTimeout(tab.timer);
  tabs.length = 0;
  tabList.replaceChildren();
  external.clear();
  library = next;
  activate(null);
  await firstDoc();
}
async function reload() {
  if (!active) return;
  if (active.dirty && await choices('重新载入文档？','当前编辑将由磁盘中的版本替换。',[['cancel','取消'],['go','重新载入','primary']])!=='go') return;
  replaceCurrent(await api.read(active.doc.id));
  notify('已重新载入');
}
const shortcuts=[['新建文档','Ctrl + N'],['打开文件','Ctrl + O'],['切换标签页','Ctrl + Tab / Ctrl + Shift + Tab'],['关闭标签页','Ctrl + W'],['打开文件夹','Ctrl + Shift + O'],['保存','Ctrl + S'],['另存为','Ctrl + Shift + S'],['查找文档','Ctrl + K'],['查找正文','Ctrl + F'],['加粗 / 斜体','Ctrl + B / I'],['插入表格','Ctrl + M'],['源码模式','Ctrl + /'],['切换侧栏','Ctrl + Shift + L'],['专注模式','F8']];
if (native) shortcuts.splice(2,0,['新建窗口','Ctrl + Shift + N'],['在新标签页中打开','Ctrl + Alt + O']);
function keys() {return showDialog('键盘快捷键',body=>shortcuts.forEach(([title,key])=>{const row=node('div','key-row');row.append(node('span','',title),node('kbd','',key));body.append(row);}));}
function settings(imagesOnly = false) {
  const doc = active?.doc;
  return showDialog(imagesOnly ? '图片根目录' : '偏好设置',body=>{
    const renderImageSetting=()=>{
      const section=node('div','image-setting');
      if(!imagesOnly)section.append(node('strong','','图片根目录'));
      const location=node('div','image-root-path');
      const actions=node('div','image-root-actions');
      const choose=button('选择文件夹…','secondary',()=>update(false));
      const clear=button('恢复默认','secondary',()=>update(true));
      const draw=()=>{location.textContent=library.imageRoot||'默认（工作区或文档所在目录）';clear.disabled=!library.imageRoot;};
      async function update(reset) {
        choose.disabled=true;clear.disabled=true;
        try { library.imageRoot=await api.imageRoot(reset);setImageContext(doc,library.imageRoot,true); }
        catch(e){failure(e);}
        finally{choose.disabled=false;draw();}
      }
      actions.append(choose,clear);
      section.append(location,node('p','image-root-help','以 / 开头的路径从根目录查找。普通相对路径先从文档目录查找，找不到时再从根目录查找。'),actions);
      const override=documentImageRoot(doc?.text);
      if(override)section.append(node('p','image-root-help','当前文档优先使用 typora-root-url 指定的目录：'+override));
      body.append(section);draw();
    };
    if(imagesOnly){renderImageSetting();return;}
    function setting(title,control){const label=node('label','setting');label.append(node('span','',title),control);body.append(label);}
    const auto=node('input');auto.type='checkbox';auto.checked=prefs.auto;
    auto.onchange=()=>{
      prefs.auto=auto.checked;
      applyPrefs();
      tabs.forEach(scheduleSave);
    };
    setting('自动保存',auto);
    function options(label,key,pairs){const select=node('select');for(const [value,name] of pairs){const opt=node('option','',name);opt.value=value;select.append(opt);}select.value=String(prefs[key]);select.onchange=()=>{prefs[key]=key==='size'?Number(select.value):select.value;applyPrefs();};setting(label,select);}
    options('外观','theme',[['light','浅色'],['dark','深色']]);options('正文字体','font',[['serif','宋体'],['sans','黑体']]);options('正文字号','size',[[15,'15 px'],[17,'17 px'],[19,'19 px'],[21,'21 px']]);
    renderImageSetting();
    if(native) {
      const section=node('div','image-setting');
      const choose=button('设置默认打开方式…','secondary',async()=>{
        choose.disabled=true;
        try {await native.defaultApps();notify('请在 Windows 设置中将 .md 的默认应用选为纸间 Interleaf');}
        catch(e){failure(e);}
        finally{choose.disabled=false;}
      });
      section.append(node('strong','','Markdown 文件关联'),node('p','image-root-help','设置后，双击 Markdown 文件即可用纸间打开。移动或更换便携版 EXE 后，可在这里重新设置。'),choose);
      body.append(section);
    }
  });
}
const menus={
  table:[['row-before','在上方插入行'],['row-after','在下方插入行'],['row-delete','删除当前行'],null,['col-before','在左侧插入列'],['col-after','在右侧插入列'],['col-delete','删除当前列']],
  insert:[[':table','表格','Ctrl+M'],[':code','代码块'],null,['inline-math','行内公式…'],['block-math','公式块…'],null,[':link','链接'],['image','图片…']],
  file:[
    ['new','新建文档','Ctrl+N'],
    ...(native ? [['new-window','新建窗口','Ctrl+Shift+N']] : []),
    ['open','打开文件…','Ctrl+O'],
    ...(native ? [['open-tab','在新标签页中打开…','Ctrl+Alt+O']] : []),
    ['folder','打开文件夹…','Ctrl+Shift+O'],
    ...(native ? [['reveal','在资源管理器中显示工作区']] : []),
    null,['save','保存','Ctrl+S'],['save-as','另存为…','Ctrl+Shift+S'],['close-tab','关闭标签页','Ctrl+W'],
    null,['print','打印 / 导出 PDF…','Ctrl+P']
  ],
  edit:[[':undo','撤销','Ctrl+Z'],[':redo','重做','Ctrl+Y'],null,['find','查找正文','Ctrl+F'],['quick','查找文档','Ctrl+K']],
  paragraph:[[':p','正文'],...Array.from({length:6},(_,i)=>[':h'+(i+1),'标题 '+(i+1)]),null,[':list','无序列表'],[':ordered-list','有序列表'],[':check','任务列表'],[':quote','引用'],[':code','代码块'],[':table','表格'],[':line','分隔线']],
  format:[[':bold','加粗','Ctrl+B'],[':italic','斜体','Ctrl+I'],[':strike','删除线'],[':inline-code','行内代码'],[':link','链接'],['image','图片…'],['image-root','图片根目录…']],
  view:[['source','切换源码模式','Ctrl+/'],['focus','切换专注模式','F8'],['sidebar','显示 / 隐藏侧栏','Ctrl+Shift+L'],null,['settings','偏好设置'],['keys','键盘快捷键']],
  document:[['save','保存','Ctrl+S'],['save-as','另存为…'],['reload','重新载入'],['print','打印 / 导出 PDF…'],null,['close-tab','关闭标签页','Ctrl+W']]
};
function hideMenu(){ $('#menu').hidden=true;currentMenu=null; }
function showMenu(name,anchor,point){
  const el=$('#menu');if(!point&&currentMenu===anchor&&!el.hidden){hideMenu();return;}
  const cell=name==='table' && (tableCell(anchor)||tableCell(window.getSelection().anchorNode));
  if(name==='table'&&!cell){hideMenu();return;}
  currentMenu=anchor;el.replaceChildren();
  for(const item of menus[name]){
    if(!item){el.append(node('hr'));continue;}
    const [key,label,hotkey]=item,b=button('','',()=>{
      hideMenu();if(cell)run(()=>tableAction(cell,key));else dispatch(key);
    });
    let title=label;
    if(cell && key==='row-delete' && cell.closest('table').rows.length===1)title='删除最后一行（移除表格）';
    if(cell && key==='col-delete' && cell.parentElement.cells.length===1)title='删除最后一列（移除表格）';
    b.setAttribute('role','menuitem');b.append(node('span','',title));if(hotkey){const hint=node('small','',hotkey);hint.setAttribute('aria-hidden','true');b.append(hint);}
    b.disabled=!active&&(key.startsWith(':')||['close-tab','save','save-as','reload','print','image','inline-math','block-math','source','find'].includes(key));el.append(b);
  }
  el.hidden=false;const rect=anchor.getBoundingClientRect();
  el.style.left=Math.max(0,Math.min(point?.x??rect.left,innerWidth-el.offsetWidth-8))+'px';
  el.style.top=Math.max(0,Math.min(point?.y??(rect.bottom+4),innerHeight-el.offsetHeight-8))+'px';
}
async function act(key) {
  const doc = active?.doc;
  if(key.startsWith(':')){if(doc)return format(key.slice(1));return;}
  switch(key) {
    case 'new':return newDoc();
    case 'new-window':return native.window('new');
    case 'open':return openDoc();
    case 'open-tab':return openDoc(true);
    case 'close-tab':if(active)return closeTab(active);return;
    case 'next-tab':return cycleTab(1);
    case 'prev-tab':return cycleTab(-1);
    case 'folder':return openFolder();
    case 'save':if(doc&&await save())notify('文档已保存');return;
    case 'save-as':return saveAs();
    case 'reload':return reload();
    case 'reveal':return api.reveal();
    case 'quick':{library=await api.list();const id=await pickDocument(allItems());if(id)await chooseDoc(id);return;}
    case 'settings':return settings();
    case 'inline-math':case 'block-math':if(doc)return insertFormula(key==='block-math');return;
    case 'image-root':return settings(true);
    case 'keys':return keys();
    case 'source':if(doc){closeFind();toggleSource();}return;
    case 'sidebar':document.body.classList.toggle('side-hidden');return;
    case 'focus':{const on=document.body.classList.toggle('focus');$('.leave-focus').hidden=!on;focusEditor();return;}
    case 'image':{if(!doc)return;const url=await api.attach(doc.id,documentImageRoot(doc.text));if(url)insertMarkdown('![图片]('+url+')');return;}
    case 'print':if(doc){if(isSource())toggleSource();await api.print();}return;
    case 'find':if(doc){$('#findbar').hidden=false;$('#find-query').focus();$('#find-query').select();}return;
    case 'find-prev':return findInDocument(-1);
    case 'find-next':return findInDocument(1);
    case 'find-close':closeFind();focusEditor();return;
  }
}
const switching=new Set(['new','open','open-tab','folder','save-as','quick','reload','close-tab','next-tab','prev-tab']);
const dispatch=key=>run(()=>switching.has(key)?switchDocument(()=>act(key)):act(key));
document.addEventListener('mousedown',e=>{if(e.target.closest('.toolbar button,.popup button,.app-menus button,.doc-tab button'))e.preventDefault();});
document.addEventListener('contextmenu',e=>{
  const cell=tableCell(e.target);
  if(cell&&!isSource()){e.preventDefault();showMenu('table',cell,{x:e.clientX,y:e.clientY});}
});
document.addEventListener('click',e=>{
  if(e.target.closest('.paper-area #editor')){
    hideMenu();
    const href=e.target.closest('[data-type="a"]')?.querySelector('.vditor-ir__marker--link')?.textContent;
    if((e.ctrlKey||e.metaKey)&&href&&/^(https?:\/\/|mailto:)/i.test(href)){
      if(native)native.link(href).catch(failure);else window.open(href,'_blank','noopener,noreferrer');
    }
    return;
  }
  const menu=e.target.closest('[data-menu]');
  if(menu){showMenu(menu.dataset.menu,menu);return;}
  if(!$('#menu').contains(e.target))hideMenu();
  const target=e.target.closest('[data-action],[data-cmd],[data-win]');
  if(!target)return;
  if(target.dataset.win)native?.window(target.dataset.win);
  else dispatch(target.dataset.action||':'+target.dataset.cmd);
});
document.addEventListener('keydown',e=>{
  if(e.isComposing||e.keyCode===229)return;
  if($('#dialog').open)return;
  if(!$('#menu').hidden&&['Escape','ArrowDown','ArrowUp'].includes(e.key)){
    e.preventDefault();if(e.key==='Escape'){hideMenu();focusEditor();}else{const btns=$$('#menu button:not(:disabled)'),i=btns.indexOf(document.activeElement);btns[(i+(e.key==='ArrowDown'?1:-1)+btns.length)%btns.length]?.focus();}return;
  }
  if(e.key==='Escape'){if(!$('#findbar').hidden){dispatch('find-close');}else if(document.body.classList.contains('focus'))dispatch('focus');return;}
  const mod=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
  const cell=e.target.closest('.vditor-ir [contenteditable="true"]') && tableCell(window.getSelection().anchorNode);
  if(cell && !e.altKey) {
    if(key==='arrowdown' && cell.closest('table').rows.length===1) {
      e.preventDefault();e.stopPropagation();leaveHeaderOnlyTable(cell.closest('table'));return;
    }
    if(mod) {
      const byCode=e.shiftKey ? {KeyF:'row-before',KeyG:'col-before',Equal:'col-after',Minus:'col-delete'} : {Equal:'row-after',Minus:'row-delete'};
      const command=byCode[e.code];
      if(command){e.preventDefault();e.stopPropagation();tableAction(cell,command);return;}
    }
  }
  const map={w:'close-tab',tab:e.shiftKey?'prev-tab':'next-tab',n:'new',o:e.shiftKey?'folder':'open',s:e.shiftKey?'save-as':'save',k:'quick',f:'find','/':'source',p:'print',m:e.shiftKey?null:':table',l:e.shiftKey?'sidebar':null};
  let action=mod&&!e.altKey?map[key]:null;if(e.key==='F8')action='focus';
  if (native && mod && e.shiftKey && !e.altKey && key==='n') action='new-window';
  if (native && mod && !e.shiftKey && e.altKey && key==='o') action='open-tab';
  if(mod&&isSource()&&['b','i'].includes(key))action=key==='b'?':bold':':italic';
  if(action){e.preventDefault();e.stopPropagation();dispatch(action);}
},true);
$('#find-query').oninput=()=>findInDocument(1,true);
$('#find-query').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();findInDocument(e.shiftKey?-1:1);}};
$('#dialog').addEventListener('click',e=>{if(e.target===$('#dialog')){const rect=e.target.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)e.target.close();}});
document.addEventListener('dragover',e=>{
  if (e.dataTransfer.types.includes('Files')) {
    e.preventDefault();
    e.dataTransfer.dropEffect='copy';
  }
});
document.addEventListener('drop',event=>{
  const files = [...event.dataTransfer.files].filter(file=>/\.(md|markdown|mdown|mkd|txt)$/i.test(file.name));
  const asTab = event.shiftKey;
  if (!files.length) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  run(()=>switchDocument(async()=>{
    const documents = [];
    for (const file of files) {
      try { documents.push(await api.dropFile(file,asTab)); }
      catch (error) { failure(error); }
    }
    openDocuments(documents);
  }));
},true);
if(native){
  $('.window-controls').hidden=false;
  native.onClosing(()=>{
    if ($('#dialog').open) $('#dialog').close();
    run(()=>switchDocument(async()=>{if(await mayCloseAll())await native.closed();}));
  });
  native.onActivate(id=>{
    const tab = tabs.find(item=>item.doc.id===id);
    if (tab) switchTo(tab);
  });
}else{
  $('#local-label').textContent='浏览器工作区';
  window.addEventListener('beforeunload',event=>{
    if (active) sync();
    if (tabs.some(tab=>tab.dirty)) {event.preventDefault();event.returnValue='';}
  });
}
async function start(){
  initIcons();applyPrefs();if(innerWidth<=600)document.body.classList.add('side-hidden');
  const [,data]=await Promise.all([initEditor(change),api.init()]);
  library=data;if(data.document)openDocuments([data.document]);else await firstDoc();
  await api.ready();if(data.error)failure(data.error);
}
start().catch(failure);
