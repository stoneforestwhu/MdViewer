import { browserApi } from './browser.js';

let active, revision = 0;
const previews = new Map();
const assigned = new WeakMap();

export function documentImageRoot(text) {
  if (!text?.startsWith('---')) return '';
  const header = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text);
  const line = header && /^typora-root-url:[ \t]*(.*)$/m.exec(header[1]);
  if (!line) return '';
  const value = line[1].trim();
  const quoted = /^(["'])(.*?)\1(?:\s+#.*)?$/.exec(value);
  return quoted ? quoted[2] : value.replace(/\s+#.*$/, '').trim();
}

function updateImage(img) {
  if (!active) return;
  const src = img.getAttribute('src') || '';
  // Respect an author's responsive HTML. Our display candidate is separate from the Markdown destination.
  const previous = assigned.get(img);
  if (img.hasAttribute('srcset') && img.getAttribute('srcset') !== previous?.url) return;
  if (previous?.revision === revision && previous.src === src) return;
  if (previous?.url) img.removeAttribute('srcset');
  const entry = { src, revision };
  assigned.set(img, entry);
  if (!src || /^(?:https?:|data:|blob:|#)/i.test(src)) return;
  function use(url) {
    if (!url || assigned.get(img) !== entry || entry.revision !== revision || !img.isConnected) return;
    entry.url = url;
    img.setAttribute('srcset', url);
  }
  if (src.startsWith('//')) { use('https:' + src); return; }
  if (window.nativeMdReader) {
    if (!/^(?:[\\/]|[a-z][\w+.-]*:)/i.test(src) && !/[?#]/.test(src)) {
      use(new URL(src, document.baseURI).href.replaceAll(',', '%2C'));
      return;
    }
    const params = new URLSearchParams({ src, v:String(revision) });
    if (active.frontMatter) params.set('root', active.frontMatter);
    use('/media/' + encodeURIComponent(active.id) + '?' + params);
  } else {
    if (!previews.has(src)) previews.set(src, browserApi.previewImage(active.id, src, active.frontMatter).catch(() => null));
    previews.get(src).then(use);
  }
}
function scan(element) {
  if (element.nodeType !== Node.ELEMENT_NODE) return;
  if (element.matches('img')) updateImage(element);
  else element.querySelectorAll('img').forEach(updateImage);
}
export function observeImages(editor) {
  new MutationObserver(changes => {
    for (const change of changes) {
      if (change.type === 'attributes') updateImage(change.target);
      else change.addedNodes.forEach(scan);
    }
  }).observe(editor, { childList:true, subtree:true, attributes:true, attributeFilter:['src'] });
}
export function setImageContext(doc, preference, refresh = false, replacing = false) {
  const frontMatter = documentImageRoot(doc?.text);
  if (!refresh && doc?.id === active?.id && frontMatter === active?.frontMatter && preference === active?.preference) return;
  active = doc ? { id:doc.id, preference, frontMatter } : null;
  revision++;
  const base = document.getElementById('doc-base');
  if (window.nativeMdReader && doc) {
    const context = revision + '~' + encodeURIComponent(frontMatter);
    base.href = '/media/' + doc.id + '/' + context + '/' + (doc.imageDirectory ? doc.imageDirectory + '/' : '');
  } else base.href = window.nativeMdReader ? '/' : '/assets/';
  for (const preview of previews.values()) preview.then(url => { if (url?.startsWith('blob:')) URL.revokeObjectURL(url); });
  previews.clear();
  if (!replacing) document.querySelectorAll('.vditor-ir img').forEach(updateImage);
}
