export function tableCell(node) {
  const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  const cell = el?.closest('th,td');
  const table = cell?.closest('table');
  return table?.matches('table[data-type="table"][data-block]') &&
    table.closest('.vditor-ir [contenteditable="true"]') ? cell : null;
}

export function selectContents(element, selectText = false) {
  const range = document.createRange();
  range.selectNodeContents(element);
  if (!selectText) range.collapse(true);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

export function markdownTable(rows, columns) {
  const row = values => '| ' + values.join(' | ') + ' |';
  const headers = Array.from({length:columns}, (_,index) => '列 ' + (index + 1));
  const divider = row(Array(columns).fill('---'));
  const empty = row(Array(columns).fill(''));
  return [row(headers), divider, ...Array(rows-1).fill(empty)].join('\n');
}

// Markdown always uses its first row as the header. Move the existing inline
// nodes when that row changes role so links, emphasis and escapes survive.
function insertRow(table, index) {
  const header = table.rows[0];
  const before = table.rows[Math.max(1,index)];
  const body = before?.parentElement || table.tBodies[table.tBodies.length-1] || table.createTBody();
  const inserted = document.createElement('tr');
  for (const th of header.cells) {
    const td = inserted.insertCell();
    if (th.hasAttribute('align')) td.setAttribute('align',th.getAttribute('align'));
    if (index === 0) td.append(...th.childNodes);
  }
  body.insertBefore(inserted, before || null);
  return index === 0 ? header : inserted;
}

// Return the surviving cell (or paragraph) that should receive the caret.
export function editTable(cell, action) {
  const row = cell.parentElement, table = cell.closest('table');
  const r = row.rowIndex, c = cell.cellIndex;
  if ((action === 'row-delete' && table.rows.length === 1) ||
      (action === 'col-delete' && row.cells.length === 1)) {
    const paragraph = document.createElement('p');
    paragraph.dataset.block = '0';
    paragraph.append(document.createElement('br'));
    table.replaceWith(paragraph);
    return paragraph;
  }
  switch (action) {
    case 'row-before':
    case 'row-after':
      return insertRow(table,r + Number(action === 'row-after')).cells[c];
    case 'row-delete': {
      const removed = r === 0 ? table.rows[1] : row;
      if (r === 0) {
        for (const th of row.cells) th.replaceChildren(...removed.cells[th.cellIndex].childNodes);
      }
      const section = removed.parentElement;
      removed.remove();
      if (!section.rows.length) section.remove();
      return table.rows[Math.min(r,table.rows.length-1)].cells[c];
    }
    case 'col-before':
    case 'col-after': {
      const index = c + Number(action === 'col-after');
      for (const tr of table.rows) {
        const newCell = document.createElement(tr.rowIndex === 0 ? 'th' : 'td');
        tr.insertBefore(newCell,tr.cells[index] || null);
      }
      return row.cells[index];
    }
    case 'col-delete':
      for (const tr of table.rows) tr.deleteCell(c);
      return row.cells[Math.min(c,row.cells.length-1)];
  }
}
