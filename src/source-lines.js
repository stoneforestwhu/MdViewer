// Match the textarea's soft wrapping with an inert copy of each logical line.
// CSS draws a number at the first visual row, including for empty lines.
export function sourceLineNumbers(source, mirror) {
  let previous = [];
  function scroll() {
    mirror.scrollTop = source.scrollTop;
  }
  source.addEventListener('scroll', scroll, { passive:true });
  new ResizeObserver(scroll).observe(source);

  return function update(value) {
    if (source.hidden) return;
    const lines = value.split('\n');
    const digits = String(lines.length).length;
    source.parentElement.style.setProperty('--source-inset', `max(30px, calc(${digits}ch + 12px))`);
    const added = document.createDocumentFragment();
    for (let index = 0; index < lines.length; index++) {
      if (lines[index] === previous[index]) continue;
      const row = mirror.children[index] || document.createElement('div');
      row.textContent = lines[index];
      if (!row.parentNode) added.append(row);
    }
    mirror.append(added);
    while (mirror.childElementCount > lines.length) mirror.lastElementChild.remove();
    previous = lines;
    scroll();
  };
}
