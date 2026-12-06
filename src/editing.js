import { $, $$, node, icon, formulaDialog, tableSizeDialog } from './ui.js';
import { observeImages } from './images.js';
import { tableCell, markdownTable, selectContents, editTable } from './tables.js';
import { codeBlockAt, codeBody, codeInfo, initCodePicker, updateCodePicker } from './code-blocks.js';

let editor, modelText = '', rawText = '', changed, sourceMode = false, headings = [];
const source = $('#source');
const commands = ['headings','bold','italic','strike','inline-code','list','ordered-list','check','quote','link','code','line','undo','redo'];
const tick = String.fromCharCode(96);
export const isSource = () => sourceMode;
export const focusEditor = () => (sourceMode ? source : $('.vditor-ir pre[contenteditable]'))?.focus();
const codeTheme = () => document.body.classList.contains('night') ? 'github-dark' : 'github';
export function updateCodeTheme() {
  if (!editor) return;
  editor.vditor.options.preview.hljs.style=codeTheme();
  const sheet=document.getElementById('vditorHljsStyle');
  const href='/vendor/vditor/dist/js/highlight.js/styles/'+codeTheme()+'.min.css';
  if (sheet && sheet.getAttribute('href')!==href) sheet.href=href;
}
export function initEditor(onChange) {
  changed = onChange;
  return new Promise(resolve => {
    editor = new Vditor('editor', {
      cdn:'/vendor/vditor', mode:'ir', lang:'zh_CN', height:'100%', value:'',
      cache:{enable:false}, toolbar:commands, placeholder:'开始写作…',
      hint:{emojiPath:'/vendor/vditor/dist/images/emoji'}, typewriterMode:false,
      link:{isOpen:false}, image:{isPreview:false},
      preview:{delay:100, hljs:{style:codeTheme()}, theme:{path:'/vendor/vditor/dist/css/content-theme'}, markdown:{sanitize:true, autoSpace:false}, math:{inlineDigit:true}},
      input:()=>{ if (!sourceMode) sync(); },
      after:()=>{
        editor.vditor.lute.SetImgPathAllowSpace(true);
        observeImages($('.vditor-ir pre[contenteditable]'));
        $('.vditor-ir pre[contenteditable]').setAttribute('aria-label','Markdown 正文');
        $('.vditor-ir').addEventListener('scroll',highlightOutline,{passive:true});
        source.addEventListener('input',sync);
        source.addEventListener('selectionchange',toolbarState);
        source.addEventListener('input',toolbarState);
        initCodePicker(setCodeLanguage);
        document.addEventListener('selectionchange',toolbarState);
        resolve();
      }
    });
  });
}
export function setText(value) {
  rawText=value;source.value=value;editor.setValue(value,true);modelText=editor.getValue();
  $('.vditor-ir').scrollTop=0;source.scrollTop=0;refreshOutline();stats();toolbarState();
}
export function sync() {
  const value=sourceMode?source.value:editor.getValue();
  if (sourceMode ? value!==rawText : value!==modelText) {
    rawText=value;modelText=value;changed(value);refreshOutline();stats();
  }
  return rawText;
}
export function toggleSource() {
  sync();
  sourceMode=!sourceMode;
  if (sourceMode) source.value=rawText;
  else { editor.setValue(rawText,true);modelText=editor.getValue(); }
  source.hidden=!sourceMode;$('#editor').hidden=sourceMode;
  $('[data-action="source"].mode-btn').classList.toggle('active',sourceMode);
  $('[data-action="source"].mode-btn').setAttribute('aria-pressed',String(sourceMode));
  $('#mode-status').replaceChildren(icon(sourceMode?'square-code':'pen-line'),node('span','',sourceMode?'源码模式':'即时编辑'));
  focusEditor();refreshOutline();toolbarState();
}
function sourceInsert(value) {
  source.focus();document.execCommand('insertText',false,value);sync();
}
function sourceBlock(markdown) {
  const before = source.value.slice(0, source.selectionStart);
  const after = source.value.slice(source.selectionEnd);
  const prefix = before ? '\n'.repeat(2 - before.match(/\n{0,2}$/)[0].length) : '';
  const start = before.length + prefix.length;
  const suffix = after ? '\n'.repeat(2 - after.match(/^\n{0,2}/)[0].length) : '\n';
  sourceInsert(prefix + markdown + suffix);
  return start;
}
export function insertMarkdown(value) {
  if (sourceMode) sourceInsert(value);
  else { focusEditor();editor.insertMD(value);sync(); }
}
async function promptAtCursor(prompt) {
  focusEditor();
  const selection = window.getSelection();
  const rich = $('.vditor-ir pre[contenteditable]');
  const range = !sourceMode && rich.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null;
  const start = source.selectionStart, end = source.selectionEnd;
  const selected = sourceMode ? source.value.slice(start,end) : range?.toString() || '';
  const result = await prompt(selected);
  focusEditor();
  if (sourceMode) source.setSelectionRange(start,end);
  else if (range) { selection.removeAllRanges();selection.addRange(range); }
  return result;
}
export async function insertFormula(block) {
  const tex = await promptAtCursor(selected=>formulaDialog(block,selected));
  if (!tex) return;
  const markdown = block ? '$$\n' + tex + '\n$$' : '$' + tex + '$';
  if (sourceMode && block) sourceBlock(markdown);
  else insertMarkdown(markdown);
  if (!sourceMode) Vditor.mathRender(editor.vditor.ir.element, { cdn:'/vendor/vditor', math:{engine:'KaTeX'} });
}
function richTransaction(change) {
  const state = editor.vditor;
  state.undo.addToUndoStack(state);
  change();
  sync();
  state.undo.addToUndoStack(state);
  toolbarState();
}
async function insertTable() {
  const size = await promptAtCursor(tableSizeDialog);
  if (!size) return;
  const markdown = markdownTable(size.rows,size.columns);
  if (sourceMode) {sourceBlock(markdown);return;}
  const rich = editor.vditor.ir.element;
  const previous = new Set(rich.querySelectorAll('table'));
  richTransaction(()=>{
    editor.insertMD(markdown);
    const inserted = [...rich.querySelectorAll('table')].find(table=>!previous.has(table));
    if (inserted) selectContents(inserted.rows[0].cells[0],true);
  });
}
export function tableAction(cell, action) {
  if (sourceMode || !cell?.isConnected || tableCell(cell) !== cell) return;
  focusEditor();
  selectContents(cell);
  richTransaction(()=>selectContents(editTable(cell,action)));
}
function setCodeLanguage(language, block, fence, bodyRange) {
  if (sourceMode && fence) {
    const start=source.selectionStart, end=source.selectionEnd;
    const tokenEnd=fence.start+fence.language.length;
    function adjusted(pos) {
      if (pos<fence.start) return pos;
      if (pos<=tokenEnd) return fence.start+Math.min(pos-fence.start,language.length);
      return pos+language.length-fence.language.length;
    }
    source.focus();source.setSelectionRange(fence.start,tokenEnd);
    document.execCommand(language?'insertText':'delete',false,language);
    source.setSelectionRange(adjusted(start),adjusted(end));sync();toolbarState();return;
  }
  if (sourceMode || !block?.isConnected) return;
  const marker=codeInfo(block), body=codeBody(block), selection=window.getSelection();
  if (!marker || !body) return;
  let start=0, end=0;
  if (bodyRange && body.contains(bodyRange.commonAncestorContainer)) {
    const before=bodyRange.cloneRange();
    before.selectNodeContents(body);before.setEnd(bodyRange.startContainer,bodyRange.startOffset);
    start=before.toString().length;end=start+bodyRange.toString().length;
  }
  const suffix=marker.textContent.replace(/\u200b/g,'').trimStart().replace(/^\S+/,'');
  const parent=block.parentElement, index=[...parent.children].indexOf(block);
  focusEditor();
  block.classList.add('vditor-ir__node--expand');
  const state=editor.vditor;
  state.undo.addToUndoStack(state);
  selectContents(marker,true);
  document.execCommand('insertText',false,'\u200b'+language+suffix);
  const newBlock=parent.children[index];
  const updated=newBlock && codeBody(newBlock);
  if (updated) {
    newBlock.classList.add('vditor-ir__node--expand');
    selectContents(updated);
    const text=updated.firstChild;
    if (text?.nodeType===Node.TEXT_NODE) selection.setBaseAndExtent(text,Math.min(start,text.length),text,Math.min(end,text.length));
    // Vditor fills the preview asynchronously. Capture its finished DOM for redo.
    setTimeout(()=>{if (updated.isConnected && !sourceMode) state.undo.addToUndoStack(state);},0);
  }
  state.hint.element.style.display='none';sync();toolbarState();
}
export function leaveHeaderOnlyTable(table) {
  let next = table.nextElementSibling;
  if (!next) {
    next = document.createElement('p');
    next.dataset.block = '0';
    next.append(document.createElement('br'));
    table.after(next);
  }
  selectContents(next);
}
function sourceCommand(cmd) {
  source.focus();
  if (cmd==='undo'||cmd==='redo') { document.execCommand(cmd);sync();return; }
  const start=source.selectionStart, end=source.selectionEnd;
  const value=source.value.slice(start,end);
  const wrap={bold:['**','**'],italic:['*','*'],strike:['~~','~~'],'inline-code':[tick,tick],link:['[','](https://)']};
  if (wrap[cmd]) {
    const [left,right]=wrap[cmd];sourceInsert(left+value+right);source.setSelectionRange(start+left.length,start+left.length+value.length);return;
  }
  if (cmd==='code') {
    const runs=value.match(/\x60+/g)||[];
    const fence=tick.repeat(runs.reduce((n,run)=>Math.max(n,run.length+1),3));
    const body=sourceBlock(fence+'\n'+value+'\n'+fence)+fence.length+1;
    source.setSelectionRange(body,body+value.length);return;
  }
  if (cmd==='line') {sourceInsert('\n\n---\n\n');return;}
  const prefixes={list:'- ','ordered-list':'1. ',check:'- [ ] ',quote:'> ',p:''};
  const prefix=/^h[1-6]$/.test(cmd)?'#'.repeat(+cmd[1])+' ':prefixes[cmd];
  if (prefix===undefined) return;
  const line=start===0?0:source.value.lastIndexOf('\n',start-1)+1;
  const stop=source.value.indexOf('\n',end);
  source.setSelectionRange(line,stop<0?source.value.length:stop);
  sourceInsert(source.value.slice(source.selectionStart,source.selectionEnd).split('\n').map(s=>prefix+s.replace(/^(#{1,6}\s+|>\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)/,'')).join('\n'));
}
export function format(cmd) {
  if (cmd==='table') return insertTable();
  if (sourceMode) {sourceCommand(cmd);return;}
  focusEditor();
  if (/^h[1-6]$/.test(cmd)) $('.vditor-toolbar [data-tag="'+cmd+'"]').click();
  else if (cmd==='p') {
    const heading=$('.vditor-toolbar [data-type="headings"]');
    const sel=window.getSelection(); const parent=sel.anchorNode?.parentElement;
    if (parent?.closest('h1,h2,h3,h4,h5,h6')) {heading.classList.add('vditor-menu--current');heading.click();}
  } else $('.vditor-toolbar [data-type="'+cmd+'"]')?.click();
  sync();toolbarState();
}
function toolbarState() {
  const sel=window.getSelection();
  const active=!sourceMode && codeBlockAt(sel.anchorNode);
  updateCodePicker(active || null,sourceMode ? source : null);
  const cell=!sourceMode && tableCell(sel.anchorNode);
  $('.paragraph-type').dataset.menu=cell?'table':'paragraph';
  if (!cell) $('#block-label').textContent='正文';
  if (!sourceMode&&!$('.vditor-ir')?.contains(sel.anchorNode)) return;
  const block=sourceMode?null:sel.anchorNode?.parentElement?.closest('h1,h2,h3,h4,h5,h6');
  $('#block-label').textContent=cell?'表格操作':block?'标题 '+block.tagName[1]:'正文';
  $$('.toolbar [data-cmd]').forEach(btn=>{
    const native=$('.vditor-toolbar [data-type="'+btn.dataset.cmd+'"]');
    btn.classList.toggle('active',!sourceMode&&native?.classList.contains('vditor-menu--current'));
  });
}
function stats() {
  const prose=rawText.replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1');
  const count=(prose.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}]+/gu)||[]).reduce((sum,word)=>sum+(word.match(/\p{Script=Han}/gu)?.length||1),0);
  $('#word-count').textContent=count.toLocaleString()+' 字';$('#read-time').textContent='约 '+Math.max(1,Math.ceil(count/350))+' 分钟阅读';
}
function sourceHeadings() {
  let fence=null,offset=0;const rows=[];
  for (const line of rawText.split('\n')) {
    const trimmed=line.trimStart(),lead=trimmed[0];
    const len=(lead===tick||lead==='~')?[...trimmed].findIndex(c=>c!==lead):0;
    const run=len===-1?trimmed.length:len;
    if (run>=3) {if(!fence)fence={lead,run};else if(lead===fence.lead&&run>=fence.run&&!trimmed.slice(run).trim())fence=null;}
    else if(!fence) {const m=line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);if(m)rows.push({level:m[1].length,title:m[2],offset});}
    offset+=line.length+1;
  }return rows;
}
export function refreshOutline() {
  headings=sourceMode?sourceHeadings():[...$('.vditor-ir pre.vditor-reset').querySelectorAll('h1,h2,h3,h4,h5,h6')].map(el=>{
    const content=el.cloneNode(true);content.querySelectorAll('[class*="vditor-ir__marker"]').forEach(n=>n.remove());
    return {level:+el.tagName[1],title:content.textContent.trim()||'未命名标题',el};
  });
  const wrap=$('#outline');wrap.replaceChildren();
  if(!headings.length) {wrap.append(node('p','muted-note','暂无标题'));return;}
  const min=Math.min(...headings.map(h=>h.level));
  headings.forEach((h,i)=>{
    const btn=node('button','outline-row'+(i===0?' active':''),h.title);btn.style.setProperty('--depth',h.level-min);
    btn.onclick=()=>{ if(sourceMode){source.focus();source.setSelectionRange(h.offset,h.offset);source.scrollTop=rawText.slice(0,h.offset).split('\n').length*parseFloat(getComputedStyle(source).lineHeight)-50;}else h.el.scrollIntoView({block:'start'});wrap.querySelector('.active')?.classList.remove('active');btn.classList.add('active'); };wrap.append(btn);
  });highlightOutline();
}
function highlightOutline() {
  if(sourceMode||!headings.length)return;
  const top=$('.vditor-ir').getBoundingClientRect().top+60;
  let active=0;headings.forEach((h,i)=>{if(h.el?.getBoundingClientRect().top<=top)active=i;});
  [...$('#outline').children].forEach((b,i)=>b.classList.toggle('active',i===active));
}
let lastFind='', occurrence=-1;
export function findInDocument(direction=1, reset=false) {
  const query=$('#find-query').value;
  if(!query){$('#find-result').textContent='';return;}
  const ranges=[];
  if (sourceMode) {
    const hay=source.value.toLowerCase(),needle=query.toLowerCase();
    for(let i=hay.indexOf(needle);i!==-1;i=hay.indexOf(needle,i+needle.length)) ranges.push(i);
  } else {
    const walker=document.createTreeWalker($('.vditor-ir pre.vditor-reset'),NodeFilter.SHOW_TEXT);
    let n;while(n=walker.nextNode()){
      if(!n.parentElement.checkVisibility()||n.parentElement.closest('[class*="vditor-ir__marker"]'))continue;
      const hay=n.textContent.toLowerCase(),needle=query.toLowerCase();
      for(let i=hay.indexOf(needle);i!==-1;i=hay.indexOf(needle,i+needle.length)){const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+query.length);ranges.push(r);}
    }
  }
  if(!ranges.length){$('#find-result').textContent='无匹配';CSS.highlights?.delete('mdreader-find');return;}
  occurrence=query!==lastFind||reset?0:(occurrence+direction+ranges.length)%ranges.length;lastFind=query;
  const hit=ranges[occurrence];
  if(sourceMode){source.focus();source.setSelectionRange(hit,hit+query.length);source.scrollTop=source.value.slice(0,hit).split('\n').length*parseFloat(getComputedStyle(source).lineHeight)-70;$('#find-query').focus();}
  else {CSS.highlights?.set('mdreader-find',new Highlight(hit));hit.startContainer.parentElement.scrollIntoView({block:'nearest'});}
  $('#find-result').textContent=(occurrence+1)+' / '+ranges.length;
}
export function closeFind() {$('#findbar').hidden=true;CSS.highlights?.delete('mdreader-find');}
