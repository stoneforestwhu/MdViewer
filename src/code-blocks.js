const control = document.querySelector('#code-language-control');
const picker = control.querySelector('select');
const blockSelector = 'div[data-type="code-block"][data-block]';
const rawSelector = ':scope > .vditor-ir__marker--pre > code';
const common = {
  python:'Python', javascript:'JavaScript', typescript:'TypeScript', html:'HTML', css:'CSS',
  json:'JSON', c:'C', cpp:'C++', csharp:'C#', java:'Java', go:'Go', rust:'Rust',
  bash:'Bash', powershell:'PowerShell', sql:'SQL', yaml:'YAML', markdown:'Markdown'
};
let block, bodyRange, sourceFence, frame, lastSource, fences = [];
const colors = new Map();
const tokenStyles = new CSSStyleSheet();
document.adoptedStyleSheets = [...document.adoptedStyleSheets, tokenStyles];
const observer = new MutationObserver(schedulePaint);
const blockResize = new ResizeObserver(positionPicker);

export function codeBlockAt(node) {
  const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  return el?.closest(blockSelector) || null;
}
export const codeBody = el => el.querySelector(rawSelector);
export const codeInfo = el => el.querySelector(':scope > [data-type="code-block-info"]');

// Offsets refer to the language token only. Keep the original fence, indentation
// and any info-string suffix intact when editing Markdown in source mode.
function scanFences(value) {
  const result = [];
  let offset = 0, open = null, listIndent = 0, lastQuote = 0;
  for (const line of value.split('\n')) {
    const quote = line.match(/^(?: {0,3}>[ \t]?)+/)?.[0] || '';
    const depth = quote.split('>').length-1;
    let content = line.slice(quote.length);
    if (open && depth !== open.depth) {open.end=offset-1;open=null;}
    if (!open) {
      if (lastQuote !== depth) listIndent=0;
      const item = content.match(/^( *[+*-]| *\d{1,9}[.)])([ \t]+)/);
      if (item) {listIndent=item[0].length;content=content.slice(listIndent);}
      else if (listIndent && content.startsWith(' '.repeat(listIndent))) content=content.slice(listIndent);
      else if (content.trim()) listIndent=0;
    } else if (listIndent && content.startsWith(' '.repeat(listIndent))) content=content.slice(listIndent);
    const match = content.match(/^ {0,3}([\x60]{3,}|~{3,})([^\n]*)$/);
    if (match) {
      const [,marker,info] = match;
      if (open) {
        if (marker[0]===open.marker[0] && marker.length>=open.marker.length && !info.trim()) {
          open.end=offset+line.length;open=null;
        }
      } else if (marker[0]==='~' || !info.includes(marker[0])) {
        const language=info.trimStart().match(/^\S+/)?.[0] || '';
        const start=offset+line.length-info.trimStart().length;
        open={begin:offset,end:value.length,start,language,marker,depth};
        result.push(open);
      }
    }
    lastQuote=depth;offset+=line.length+1;
  }
  return result;
}

function setPickerValue(value) {
  if (picker.value === value) return;
  picker.querySelector('[data-original]')?.remove();
  if (value && ![...picker.options].some(option=>option.value===value)) {
    const original = new Option(value,value);
    original.dataset.original='';picker.add(original);
  }
  picker.value=value;
}

export function initCodePicker(onChange) {
  picker.add(new Option('未指定',''));
  picker.add(new Option('纯文本','plaintext'));
  const group = document.createElement('optgroup');
  group.label='常用语言';
  for (const [id,label] of Object.entries(common)) group.append(new Option(label,id));
  picker.append(group);
  const more = document.createElement('optgroup');
  more.label='其他语言';
  for (const id of window.hljs.listLanguages().sort()) {
    if (!Object.hasOwn(common,id) && id!=='plaintext') more.append(new Option(window.hljs.getLanguage(id).name || id,id));
  }
  picker.append(more);
  picker.onchange=()=>onChange(picker.value,block,sourceFence,bodyRange);
  document.querySelector('.vditor-ir').addEventListener('scroll',positionPicker,{passive:true});
  window.addEventListener('resize',positionPicker);
  blockResize.observe(document.querySelector('.paper-area'));
  document.addEventListener('load',event=>{
    if (event.target.id==='vditorHljsStyle') schedulePaint();
  },true);
}

function positionPicker() {
  if (!block?.isConnected) {control.classList.remove('on-block');return;}
  const rect=block.getBoundingClientRect(), area=document.querySelector('.paper-area').getBoundingClientRect();
  control.classList.toggle('on-block',rect.top>=area.top && rect.top+24<=area.bottom);
  control.style.top=(rect.top+4)+'px';
  control.style.right=(document.documentElement.clientWidth-rect.right+8)+'px';
}

export function updateCodePicker(active, source) {
  if (document.activeElement===picker && (block?.isConnected || sourceFence && source)) return;
  sourceFence=null;
  if (source) {
    if (source.value!==lastSource) {lastSource=source.value;fences=scanFences(lastSource);}
    sourceFence=fences.find(item=>source.selectionStart>=item.begin && source.selectionEnd<=item.end);
  }
  if (active!==block) {
    observer.disconnect();if (block) blockResize.unobserve(block);
    block=active;bodyRange=null;
    if (block) {
      observer.observe(block,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class']});
      blockResize.observe(block);
    }
    positionPicker();
    schedulePaint();
  }
  control.hidden=!active && !sourceFence;
  if (active) {
    const selection=window.getSelection();
    if (selection.rangeCount && codeBody(active)?.contains(selection.getRangeAt(0).commonAncestorContainer)) bodyRange=selection.getRangeAt(0).cloneRange();
    setPickerValue(codeInfo(active)?.textContent.replace(/\u200b/g,'').trim().split(/\s/)[0] || '');
  }
  else if (sourceFence) setPickerValue(sourceFence.language);
}

// Paint the preview's syntax tokens directly onto the editable text. Keeping
// those ranges outside the DOM preserves the caret, IME and Markdown output.
function schedulePaint() {
  if (!frame) frame=requestAnimationFrame(paint);
}
function paint() {
  frame=0;
  if (!CSS.highlights) return;
  for (const name of colors.values()) CSS.highlights.delete(name);
  if (!block?.isConnected) return;
  const raw=codeBody(block), preview=block.querySelector(':scope > .vditor-ir__preview > code.hljs');
  if (!raw || !preview || raw.textContent.trimEnd()!==preview.textContent.trimEnd()) return;
  const source=document.createTreeWalker(raw,NodeFilter.SHOW_TEXT);
  const rendered=document.createTreeWalker(preview,NodeFilter.SHOW_TEXT);
  let src=source.nextNode(), offset=0, token;
  while (src && (token=rendered.nextNode())) {
    let remaining=token.length;
    const color=token.parentElement!==preview ? getComputedStyle(token.parentElement).color : null;
    while (src && remaining) {
      const length=Math.min(remaining,src.length-offset);
      if (color && length) {
        let name=colors.get(color);
        if (!name) {
          name='md-code-'+colors.size;colors.set(color,name);
          tokenStyles.insertRule('::highlight('+name+') {color:'+color+'}');
        }
        if (!CSS.highlights.has(name)) CSS.highlights.set(name,new Highlight());
        const range=new Range();
        range.setStart(src,offset);range.setEnd(src,offset+length);
        CSS.highlights.get(name).add(range);
      }
      offset+=length;remaining-=length;
      if (offset===src.length) {src=source.nextNode();offset=0;}
    }
  }
}
