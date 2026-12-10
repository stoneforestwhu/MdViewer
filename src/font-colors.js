const inlineHtml = '[data-type="html-inline"]';
const skip = 'code, pre, .vditor-ir__marker, .vditor-ir__preview';

function readFontTag(marker) {
  const tag = marker.textContent.trim();
  if (/^<\/font\s*>$/i.test(tag)) return { closing:true };
  if (!/^<font(?=[\s>])/i.test(tag) || !tag.endsWith('>')) return null;
  // Read complete attributes so a quoted title containing "color=" isn't mistaken for a color.
  const attributes = tag.slice(5,-1).matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g);
  for (const [, name, doubleQuoted, singleQuoted, bare] of attributes) {
    if (name.toLowerCase() !== 'color') continue;
    const color = (doubleQuoted ?? singleQuoted ?? bare ?? '').trim();
    return { color:CSS.supports('color',color) ? color : null };
  }
  return { color:null };
}

export function observeFontColors(editor) {
  const styles = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, styles];
  const registered = [];

  function paint() {
    for (const name of registered) CSS.highlights.delete(name);
    registered.length = 0;
    styles.replaceSync('');
    const open = [];
    const pairs = new Map();
    for (const marker of editor.querySelectorAll(inlineHtml)) {
      if (marker.closest('.vditor-ir__preview, .vditor-ir__marker')) continue;
      const tag = readFontTag(marker);
      if (!tag) continue;
      if (!tag.closing) open.push({ marker, color:tag.color });
      else if (open.length) {
        const start = open.pop();
        pairs.set(start.marker,start);
        pairs.set(marker,tag);
      }
    }
    if (!pairs.size) return;

    // Paint the existing text nodes. Vditor retains ownership of the caret and Markdown.
    const colors = [];
    const groups = new Map();
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return node.nodeType === Node.ELEMENT_NODE && node.matches(skip)
          ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const tag = pairs.get(node);
      if (tag) {
        if (tag.closing) colors.pop();
        else colors.push(tag.color || colors.at(-1));
        continue;
      }
      const color = colors.at(-1);
      if (!color || node.nodeType !== Node.TEXT_NODE || !node.length) continue;
      if (!groups.has(color)) groups.set(color,new Highlight());
      const range = new Range();
      range.selectNodeContents(node);
      groups.get(color).add(range);
    }
    for (const [color, highlight] of groups) {
      const name = 'interleaf-font-' + registered.length;
      const rule = styles.insertRule('::highlight(' + name + ') {}');
      styles.cssRules[rule].style.color = color;
      CSS.highlights.set(name,highlight);
      registered.push(name);
    }
  }

  let frame = 0;
  new MutationObserver(() => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; paint(); });
  }).observe(editor,{subtree:true,childList:true,characterData:true});
  paint();
}
