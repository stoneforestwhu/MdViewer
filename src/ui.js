export const $ = sel => document.querySelector(sel);
export const $$ = sel => [...document.querySelectorAll(sel)];
export function node(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}
export function icon(name, cls = '') {
  const i = node('i', cls); i.dataset.i = name; i.setAttribute('aria-hidden','true');
  i.style.setProperty('--icon','url("/vendor/icons/' + name + '.svg")'); return i;
}
export function initIcons() {
  $$('i[data-i]').forEach(i => { i.style.setProperty('--icon','url("/vendor/icons/' + i.dataset.i + '.svg")'); i.setAttribute('aria-hidden','true'); });
}
let toastTimer;
export function notify(text, delay = 3200) {
  const el = $('#toast'); el.textContent = text; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.hidden = true, delay);
}
export function failure(err) {
  if (err?.name === 'AbortError') return;
  notify(String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 8500);
}
export function showDialog(title, build) {
  const el = $('#dialog'), body = $('#dialog-body');
  if (el.open) el.close();
  body.replaceChildren();
  const header = node('div','dialog-head'), heading = node('h2','',title);
  heading.id = 'dialog-title'; el.setAttribute('aria-labelledby', heading.id);
  const close = node('button','icon'); close.setAttribute('aria-label','关闭'); close.append(icon('x')); close.onclick = () => el.close();
  header.append(heading,close); body.append(header);
  return new Promise(resolve => {
    let result = null;
    const done = value => { result = value; el.close(); };
    build(body,done);
    el.addEventListener('close', () => resolve(result), { once:true });
    el.showModal();
    (body.querySelector('[autofocus]') || body.querySelector('input,select,.primary') || close).focus();
  });
}
export function button(label, cls, fn) {
  const el = node('button',cls,label); el.type='button'; el.onclick=fn; return el;
}
export function choices(title, message, options) {
  return showDialog(title,(body,done) => {
    body.append(node('p','dialog-text',message));
    const row=node('div','dialog-actions');
    options.forEach(([value,label,cls]) => row.append(button(label,cls || 'secondary',() => done(value))));
    body.append(row);
  });
}
export function promptName() {
  return showDialog('新建文档',(body,done) => {
    const form=node('form'), label=node('label','form-label','文件名'), input=node('input','field');
    input.id='new-name'; label.htmlFor=input.id; input.value='未命名.md'; input.required=true; input.autofocus=true;
    const row=node('div','dialog-actions'), submit=node('button','primary','创建'); submit.type='submit';
    row.append(button('取消','secondary',() => done(null)),submit); form.append(label,input,row); body.append(form);
    form.onsubmit=e=>{e.preventDefault();if(input.value.trim())done(input.value.trim());};
    requestAnimationFrame(()=>input.setSelectionRange(0,3));
  });
}
export function formulaDialog(block, initial) {
  return showDialog(block ? '插入公式块' : '插入行内公式', (body, done) => {
    const label = node('label','form-label','LaTeX 表达式');
    const input = node(block ? 'textarea' : 'input','field formula-input');
    input.id = label.htmlFor = 'formula-input';
    input.autofocus = true;
    input.spellcheck = false;
    input.placeholder = block ? '\\frac{a}{b}' : 'E=mc^2';
    input.value = initial;
    if (block) input.rows = 3;
    const preview = node('div','formula-preview');
    preview.setAttribute('aria-label','公式预览');
    const actions = node('div','dialog-actions');
    const submit = button('插入','primary',() => done(input.value.trim()));
    actions.append(button('取消','secondary',() => done(null)), submit);
    function render() {
      const tex = input.value.trim();
      preview.hidden = !tex;
      submit.disabled = !tex;
      if (!tex) return;
      try {
        window.katex.render(tex, preview, { displayMode:block, output:'html' });
        preview.classList.remove('dialog-error');
      } catch (error) {
        preview.textContent = error.message.replace(/^KaTeX parse error:\s*/, '');
        preview.classList.add('dialog-error');
        submit.disabled = true;
      }
    }
    input.oninput = render;
    input.onkeydown = event => {
      if (event.key === 'Enter' && !event.isComposing && (!block || event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        if (!submit.disabled) submit.click();
      }
    };
    body.append(label,input,preview,actions);
    render();
  });
}
export function tableSizeDialog() {
  return showDialog('插入表格',(body,done)=>{
    const form = node('form'), fields = node('div','table-dimensions');
    function dimension(labelText, id) {
      const label = node('label','form-label',labelText), input = node('input','field');
      input.type = 'number'; input.id = id; input.min = '1'; input.step = '1';
      input.required = true; input.value = '3';
      label.append(input); fields.append(label); return input;
    }
    const rows = dimension('行数（含表头）','table-rows');
    const cols = dimension('列数','table-columns');
    rows.autofocus = true;
    const actions = node('div','dialog-actions'), submit = node('button','primary','插入');
    submit.type = 'submit';
    actions.append(button('取消','secondary',()=>done(null)),submit);
    form.append(fields,actions);body.append(form);
    form.oninput = () => cols.setCustomValidity('');
    form.onsubmit = event => {
      event.preventDefault();
      const count = rows.valueAsNumber * cols.valueAsNumber;
      if (count > 10000) {
        cols.setCustomValidity('一次最多可创建 10,000 个单元格。');cols.reportValidity();return;
      }
      done({rows:rows.valueAsNumber,columns:cols.valueAsNumber});
    };
    requestAnimationFrame(()=>rows.select());
  });
}
export function pickDocument(items) {
  return showDialog('查找文档',(body,done)=>{
    const input=node('input','field'), results=node('div','results'); input.type='search'; input.placeholder='输入文件名或路径…';input.autofocus=true;
    input.setAttribute('aria-label','查找文件名或路径');body.append(input,results);
    let matches=[],pos=0;
    function draw() {
      results.replaceChildren();
      matches.forEach((item,i)=>{
        const row=button('', 'result' + (pos===i?' chosen':''),()=>done(item.id));
        const parts=item.rel.split('/');row.append(icon('file-text'),node('span','',parts.pop()),node('small','',parts.join('/')));results.append(row);
      });
      if (!matches.length) results.append(node('p','muted-note','没有匹配的文档'));
    }
    input.oninput=()=>{ matches=items.filter(x=>x.kind==='file'&&x.rel.toLowerCase().includes(input.value.toLowerCase()));pos=0;draw(); };
    input.onkeydown=e=>{
      if (e.key==='Enter'&&matches[pos]) {e.preventDefault();done(matches[pos].id);}
      if (['ArrowDown','ArrowUp'].includes(e.key)&&matches.length){e.preventDefault();pos=(pos+(e.key==='ArrowUp'?-1:1)+matches.length)%matches.length;draw();results.children[pos].scrollIntoView({block:'nearest'});}
    };input.oninput();
  });
}
