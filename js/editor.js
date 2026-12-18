// 편집기: 모든 줄을 최상위 <div> 하나로 유지한다.
// data-t: h(제목) b(글머리) c(체크) / data-m: 표시 / data-i: 들여쓰기 / data-done: 체크됨
export const MARK_DEFAULT = Object.freeze({ imp: '중요', ask: '질문', exam: '시험', hw: '과제' });
export const MARKS = { ...MARK_DEFAULT }; // 이름은 설정에서 바꿀 수 있고, 저장은 키(imp 등)로 하므로 기존 노트에도 바로 반영된다
export const TEXT_COLORS = [['빨강', 'rgb(200, 45, 35)'], ['주황', 'rgb(184, 88, 0)'], ['초록', 'rgb(20, 120, 70)'], ['파랑', 'rgb(34, 89, 189)'], ['보라', 'rgb(117, 64, 180)'], ['분홍', 'rgb(190, 40, 110)'], ['회색', 'rgb(100, 110, 106)']];
export const HL_COLORS = [['노랑', 'rgb(255, 233, 138)'], ['연두', 'rgb(196, 238, 172)'], ['하늘', 'rgb(181, 222, 255)'], ['분홍', 'rgb(255, 200, 221)'], ['주황', 'rgb(255, 212, 163)'], ['보라', 'rgb(222, 207, 255)']];
const RGB = /^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/, HLSET = new Set(HL_COLORS.map((x) => x[1]));
const INKS = new Set(['rgb(23, 34, 30)', 'rgb(84, 99, 93)', 'rgb(228, 235, 232)', 'rgb(155, 171, 165)', 'rgb(0, 0, 0)', 'rgb(255, 255, 255)']); // 기본 글자색은 저장하지 않는다
export const RULES = { solid: '실선', dash: '점선', dot: '둥근 점', double: '두 줄', thick: '굵은 선' };
const U1 = '\uE000', U2 = '\uE001'; // 요약할 때 밑줄 친 구간을 알리는 표시
const SUMMARY = /(세|3)\s*줄\s*요약/;
// 글자색·형광펜·밑줄 색만 통과시킨다
function styles(n) {
  const s = n.style, r = {};
  if (RGB.test(s.color) && !INKS.has(s.color)) r.color = s.color;
  if (HLSET.has(s.backgroundColor)) r.backgroundColor = s.backgroundColor;
  if (n.nodeName === 'U' && RGB.test(s.textDecorationColor)) r.textDecorationColor = s.textDecorationColor;
  return r;
}
const BLOCK = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'PRE', 'TABLE', 'TBODY', 'TR']);
const DROP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'NOSCRIPT', 'TITLE', 'META', 'LINK', 'TEXTAREA', 'SELECT']);
const IMG = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const isBlock = (n) => BLOCK.has(n.nodeName);
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function attrs(from, to) {
  const { t, m, i, done, a, l } = from.dataset || {};
  if (t === 'l') { to.dataset.t = 'l'; to.dataset.l = Object.hasOwn(RULES, l || '') ? l : 'solid'; to.contentEditable = 'false'; if (RGB.test(from.style.color)) to.style.color = from.style.color; return; }
  if (a === 'c' || a === 'r') to.dataset.a = a;
  if (t === 'h' || t === 'b' || t === 'c') to.dataset.t = t;
  if (Object.hasOwn(MARKS, m || '')) to.dataset.m = m;
  if (/^[1-3]$/.test(i || '')) to.dataset.i = i;
  if (t === 'c' && done === '1') to.dataset.done = '1';
}
function inline(node, to) {
  for (const n of node.childNodes) {
    if (n.nodeType === 3) { to.append(n.data); continue; }
    if (n.nodeType !== 1 || DROP.has(n.nodeName.toUpperCase())) continue;
    let el = null;
    if (n.nodeName === 'B' || n.nodeName === 'STRONG') el = document.createElement('b');
    else if (n.nodeName === 'U') el = document.createElement('u');
    else if (n.nodeName === 'SPAN' && Object.keys(styles(n)).length) el = document.createElement('span');
    else if (n.nodeName === 'FONT') { el = document.createElement('span'); el.style.color = n.getAttribute('color') || ''; Object.assign(el.style, styles(el)); }
    else if (n.nodeName === 'A' && /^https?:\/\//i.test(n.getAttribute('href') || '')) {
      el = document.createElement('a'); el.href = n.getAttribute('href'); el.rel = 'noopener noreferrer';
    } else if (n.nodeName === 'IMG') {
      if (IMG.test(n.getAttribute('src') || '')) { const im = document.createElement('img'); im.src = n.getAttribute('src'); im.alt = '붙여넣은 이미지'; const w = /^(\d{1,3})(\.\d+)?%$/.exec(n.style.width); if (w) im.style.width = `${Math.min(100, Math.max(10, Number(w[1])))}%`; to.append(im); }
      continue;
    }
    if (el && el.nodeName !== 'A' && n.nodeName !== 'FONT') Object.assign(el.style, styles(n));
    if (el) { inline(n, el); if (el.hasChildNodes()) to.append(el); } else inline(n, to);
  }
}
/** 허용한 태그·속성만 새로 만들어 담는다(화이트리스트 방식 XSS 방지). */
function cleanLines(root, out = document.createDocumentFragment()) {
  let loose = null;
  const endLoose = () => { if (loose) { const d = document.createElement('div'); inline(loose, d); pushLine(d, out); loose = null; } };
  for (const n of root.childNodes) {
    if (n.nodeType === 1 && isBlock(n)) {
      endLoose();
      if ([...n.children].some(isBlock)) cleanLines(n, out);
      else { const d = document.createElement('div'); attrs(n, d); inline(n, d); pushLine(d, out); }
    } else if (n.nodeName === 'BR') { if (loose) endLoose(); else pushLine(document.createElement('div'), out); }
    else { loose ||= document.createElement('div'); loose.append(n.cloneNode(true)); }
  }
  endLoose();
  return out;
}
function pushLine(d, out) { if (d.dataset.t === 'l') d.replaceChildren(); else if (!d.hasChildNodes()) d.append(document.createElement('br')); out.append(d); }
const parse = (html) => cleanLines(new DOMParser().parseFromString(String(html || ''), 'text/html').body);

function describe(frag) {
  const text = [], marks = [];
  [...frag.children].forEach((l, i) => {
    const t = l.textContent;
    text.push(t);
    if (l.dataset.m && t.trim()) marks.push({ m: l.dataset.m, t: t.trim().slice(0, 300), i });
  });
  const box = document.createElement('div');
  box.append(frag);
  return { html: box.innerHTML, text: text.join('\n').trim(), marks };
}
export const cleanHtml = (html) => describe(parse(html));
export function toText(html) {
  const pre = { h: '■ ', b: '• ' };
  return [...parse(html).children].map((l) => {
    const d = l.dataset;
    if (d.t === 'l') return '────────────────';
    return '  '.repeat(d.i || 0) + (d.t === 'c' ? (d.done ? '☑ ' : '☐ ') : pre[d.t] || '') + (d.m ? `[${MARKS[d.m]}] ` : '') + (l.querySelector('img') ? '[이미지] ' : '') + l.textContent;
  }).join('\n');
}
export const line = (text = '', t = '', m = '') => `<div${t ? ` data-t="${t}"` : ''}${m ? ` data-m="${m}"` : ''}>${esc(text) || '<br>'}</div>`;
export function clipHtml(c) {
  let s = String(c.text || '').split(/\r?\n/).filter((x) => x.trim()).map((x) => line(x.trim(), 'b')).join('');
  if (c.url) s += `<div>출처: <a href="${esc(c.url)}">${esc(c.title || c.url)}</a></div>`;
  else if (c.title) s += line(`출처: ${c.title}`);
  return s;
}

const MAX_IMG = 15 * 1024 * 1024;
async function shrink(file) {
  if (file.size > MAX_IMG) throw new Error('이미지가 너무 큽니다(최대 15MB).');
  const bmp = await createImageBitmap(file);
  try {
    const k = Math.min(1, 1920 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/webp', 0.82);
  } finally { bmp.close(); }
}

export function createEditor(root, { onChange, onError, onState, onImage, onLayout, onRule }) {
  let last = null, inner = null; // 마지막 커서 위치, 편집기 안에서 끌고 있는 대상
  const cmd = (c, v) => document.execCommand(c, false, v);
  cmd('defaultParagraphSeparator', 'div');
  const sel = () => getSelection();
  const inside = () => { const s = sel(); return s.rangeCount && root.contains(s.anchorNode) ? s.getRangeAt(0) : null; };
  const lineOf = (n) => { while (n && n.parentNode !== root) n = n.parentNode; return n; };
  const changed = () => {
    root.classList.toggle('empty', root.childElementCount === 1 && !root.textContent && !root.firstElementChild.dataset.t && !root.querySelector('img'));
    onChange(); report(); onLayout?.();
  };
  const caret = (el, end) => { const r = document.createRange(); r.selectNodeContents(el); r.collapse(!end); sel().removeAllRanges(); sel().addRange(r); };

  function normalize() {
    let bad = !root.firstChild;
    for (const n of root.childNodes) if (n.nodeName !== 'DIV' || n.querySelector('div,p,ul')) { bad = true; break; }
    if (!bad) return;
    const s = sel(), keep = s.rangeCount && root.contains(s.anchorNode) && s.anchorNode !== root ? [s.anchorNode, s.anchorOffset] : null;
    const out = [];
    const walk = (p) => {
      let cur = null;
      for (const n of [...p.childNodes]) {
        if (isBlock(n)) { cur = null; if ([...n.children].some(isBlock)) walk(n); else if (n.nodeName === 'DIV') out.push(n); else { const d = document.createElement('div'); d.append(...n.childNodes); out.push(d); } }
        else { if (!cur) { cur = document.createElement('div'); out.push(cur); } cur.append(n); }
      }
    };
    walk(root);
    if (!out.length) { const d = document.createElement('div'); d.append(document.createElement('br')); out.push(d); }
    root.replaceChildren(...out);
    if (keep && root.contains(keep[0])) s.collapse(keep[0], Math.min(keep[1], keep[0].nodeType === 3 ? keep[0].length : keep[0].childNodes.length));
    else if (document.activeElement === root) caret(out[0]);
  }
  // 줄을 합칠 때 브라우저가 끼워 넣는 글꼴 스타일 제거
  function tidy(l) {
    l?.querySelectorAll?.('[style]').forEach((e) => {
      const keep = styles(e);
      if (Object.keys(keep).length === e.style.length) return;
      e.removeAttribute('style'); Object.assign(e.style, keep);
    });
  }
  function selected() {
    const r = inside();
    if (!r) return [];
    const all = [...root.children], a = lineOf(r.startContainer), b = lineOf(r.endContainer);
    if (!a || !b) return all.filter((l) => r.intersectsNode(l));
    return all.slice(all.indexOf(a), all.indexOf(b) + 1);
  }
  function ensureFocus() { if (inside()) return;
    root.focus();
    if (last && root.contains(last.startContainer) && root.contains(last.endContainer)) { sel().removeAllRanges(); sel().addRange(last); } else caret(root.lastElementChild, true);
  }
  const before = (l, r) => { const q = document.createRange(); q.selectNodeContents(l); q.setEnd(r.startContainer, r.startOffset); return q; };

  function report() {
    const l = selected()[0];
    onState?.({ t: l?.dataset.t || '', m: l?.dataset.m || '', u: document.queryCommandState('underline'), b: document.queryCommandState('bold') });
  }
  function toggle(key, val) {
    if (root.contentEditable === 'false') return;
    ensureFocus();
    const ls = selected(), off = ls.filter((l) => l.dataset.t !== 'l').every((l) => l.dataset[key] === val);
    for (const l of ls) { if (l.dataset.t === 'l') continue; if (off) delete l.dataset[key]; else l.dataset[key] = val; if (key === 't') delete l.dataset.done; }
    changed();
  }
  let ulColor = '';
  function style(kind, color, force) {
    if (root.contentEditable === 'false') return;
    ensureFocus();
    if (kind === 'b') { cmd('styleWithCSS', false); cmd('bold'); return; }
    if (kind === 'u') {
      cmd('styleWithCSS', false);
      const on = document.queryCommandState('underline');
      if (on) cmd('underline');
      if (color && !(on && !force)) { // 색을 바꿀 때는 풀었다가 다시 그어 선택한 글자만 바뀌게 한다
        cmd('underline'); ulColor = color;
        const r = inside();
        if (r && !r.collapsed) root.querySelectorAll('u').forEach((u) => { if (!u.style.textDecorationColor && r.intersectsNode(u)) u.style.textDecorationColor = color; });
      }
    } else {
      const name = kind === 'hl' ? 'hiliteColor' : 'foreColor', none = kind === 'hl' ? 'transparent' : getComputedStyle(root).color;
      const same = document.queryCommandValue(kind === 'hl' ? 'backColor' : 'foreColor') === color;
      cmd('styleWithCSS', true); cmd(name, !color || (same && !force) ? none : color); cmd('styleWithCSS', false);
    }
    if (sel().isCollapsed) { report(); return; } // 이제부터 쓰는 글자에 적용
    selected().forEach(tidy); changed();
  }

  root.addEventListener('beforeinput', (e) => {
    if (/^format(?!Bold|Underline)/.test(e.inputType)) { e.preventDefault(); return; }
    if (e.isComposing) return;
    const r = inside();
    if (!r || !r.collapsed) return;
    const l = lineOf(r.startContainer);
    if (!l) return;
    if (e.inputType === 'insertParagraph' && l.dataset.t && !l.textContent && !l.querySelector('img')) {
      e.preventDefault(); delete l.dataset.t; delete l.dataset.i; delete l.dataset.done; changed();
    } else if (e.inputType === 'deleteContentBackward' && l.previousElementSibling?.dataset.t === 'l' && !l.dataset.t && !l.dataset.m && !l.dataset.i && !before(l, r).toString() && !before(l, r).cloneContents().querySelector('img')) {
      e.preventDefault(); l.previousElementSibling.remove(); changed();
    } else if (e.inputType === 'deleteContentBackward' && (l.dataset.t || l.dataset.m || l.dataset.i)) {
      const q = before(l, r);
      if (q.toString() || q.cloneContents().querySelector('img')) return;
      e.preventDefault();
      if (l.dataset.t) { delete l.dataset.t; delete l.dataset.done; } else if (l.dataset.i) delete l.dataset.i; else delete l.dataset.m;
      changed();
    }
  });
  const SHORT = [[/^[-*]$/, 't', 'b'], [/^\[\]$/, 't', 'c'], [/^#$/, 't', 'h'], [/^!!$/, 'm', 'imp'], [/^\?\?$/, 'm', 'ask']];
  root.addEventListener('input', (e) => {
    normalize();
    const r = inside(), l = r && lineOf(r.startContainer);
    if (ulColor && /^insert/.test(e.inputType)) { const u = r?.startContainer.parentElement?.closest('u'); if (u && root.contains(u) && !u.style.textDecorationColor) u.style.textDecorationColor = ulColor; }
    if (e.inputType === 'insertFromDrop') [...root.children].forEach(tidy);
    if (e.inputType === 'insertParagraph' && l) {
      const p = l.previousElementSibling;
      if (p) {
        // 표시는 글이 남아 있는 줄에만 유지
        const from = !p.textContent && l.textContent ? p : l;
        delete from.dataset.m; delete from.dataset.done; if (from.dataset.t === 'h') delete from.dataset.t;
        tidy(p);
      }
      tidy(l);
    } else if (/^delete/.test(e.inputType)) tidy(l);
    else if (e.inputType === 'insertText' && e.data === ' ' && l) {
      const q = before(l, r), head = q.toString().replace(/[ \u00a0]$/, '');
      if (head === '---') { sel().removeAllRanges(); sel().addRange(q); cmd('delete'); api.rule(); return; }
      const hit = head.length < 3 && SHORT.find(([re, k, v]) => re.test(head) && l.dataset[k] !== v);
      if (hit) { sel().removeAllRanges(); sel().addRange(q); cmd('delete'); const now = inside(); ((now && lineOf(now.startContainer)) || root.firstElementChild).dataset[hit[1]] = hit[2]; }
    }
    changed();
  });
  root.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Tab' && !ctrl && !e.altKey) {
      const ls = selected();
      if (!e.shiftKey || ls.some((l) => l.dataset.i)) {
        e.preventDefault();
        for (const l of ls) { if (l.dataset.t === 'l') continue; const n = Math.min(3, Math.max(0, Number(l.dataset.i || 0) + (e.shiftKey ? -1 : 1))); if (n) l.dataset.i = n; else delete l.dataset.i; }
        changed();
      }
    } else if (e.altKey && !ctrl && /^Digit[1-4]$/.test(e.code)) { e.preventDefault(); toggle('m', Object.keys(MARKS)[e.code[5] - 1]); }
    else if (e.altKey && !ctrl && e.code === 'KeyT') { e.preventDefault(); api.stamp(); }
    else if (ctrl && e.shiftKey && e.code === 'KeyH') { e.preventDefault(); api.key('hl'); }
    else if (ctrl && !e.shiftKey && e.code === 'KeyU') { e.preventDefault(); api.key('u'); }
    else if (ctrl && e.key === 'Enter') {
      const l = selected()[0];
      if (l?.dataset.t === 'c') { e.preventDefault(); check(l); }
    }
  });
  function check(l) { if (l.dataset.done) delete l.dataset.done; else l.dataset.done = '1'; changed(); }
  root.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a) { e.preventDefault(); window.open(a.href, '_blank', 'noopener,noreferrer'); return; }
    if (e.target.nodeName === 'IMG') { onImage?.(e.target); return; }
    if (e.target.dataset?.t === 'l' && root.contentEditable !== 'false') { onRule?.(e.target); return; }
    if (root.classList.contains('review')) { const s = e.target.closest('[style*="background-color"]'); s?.classList.toggle('shown'); return; }
    const l = lineOf(e.target);
    if (l?.dataset?.t === 'c' && e.target === l && e.clientX < l.getBoundingClientRect().left + parseFloat(getComputedStyle(l).paddingLeft)) check(l);
  });
  async function insertImage(file) {
    const r = inside()?.cloneRange();
    try {
      const url = await shrink(file);
      if (r && root.contains(r.startContainer)) { sel().removeAllRanges(); sel().addRange(r); } else ensureFocus();
      const im = document.createElement('img'); im.src = url; im.alt = '붙여넣은 이미지';
      cmd('insertHTML', im.outerHTML);
      normalize(); changed();
    } catch (err) { console.error('[수업 메모장] 이미지 처리 실패', err); onError(err.message?.startsWith('이미지') ? err.message : '이미지를 넣지 못했습니다.'); }
  }
  function insertPlain(text) {
    const ls = text.slice(0, 200000).replace(/\r\n?/g, '\n').split('\n');
    if (ls.length === 1) cmd('insertText', ls[0]);
    else { cmd('insertHTML', ls.map((x) => line(x)).join('')); normalize(); [...root.children].forEach(tidy); changed(); }
  }
  // 붙여넣기·끌어놓기는 글자와 이미지만 받아 서식·스크립트 유입을 차단
  const take = (dt) => {
    const f = [...(dt?.files || [])].find((x) => /^image\/(png|jpeg|webp|gif|bmp)$/.test(x.type)), t = dt?.getData('text/plain');
    if (t) insertPlain(t); else if (f) insertImage(f);
  };
  const imagesIn = (dt) => [...(dt?.files || [])].filter((x) => /^image\/(png|jpeg|webp|gif|bmp)$/.test(x.type));
  root.addEventListener('dragstart', (e) => { if (e.target.nodeName !== 'IMG') inner = root; });
  root.addEventListener('dragend', () => { inner = null; });
  root.addEventListener('paste', (e) => { e.preventDefault(); take(e.clipboardData); });
  root.addEventListener('drop', async (e) => {
    if (inner === root) return; // 편집기 안에서 글자를 옮길 때는 브라우저 기본 동작
    e.preventDefault(); e.stopPropagation();
    if (root.contentEditable === 'false') return;
    const r = document.caretRangeFromPoint(e.clientX, e.clientY), at = r && root.contains(r.startContainer);
    if (inner) { // 넣어 둔 이미지 위치 옮기기
      if (at && !inner.contains(r.startContainer)) {
        const from = lineOf(inner), to = lineOf(r.startContainer), d = document.createElement('div');
        if (!to) { inner = null; return; }
        d.append(inner); to.after(d);
        if (from && !from.textContent && !from.querySelector('img')) from.remove();
        normalize(); changed();
      }
      inner = null; return;
    }
    if (at) { root.focus(); sel().removeAllRanges(); sel().addRange(r); }
    const dt = e.dataTransfer, files = imagesIn(dt);
    if (files.length) await api.images(files, at && lineOf(r.startContainer));
    else if (dt.files.length) onError('PNG, JPG, WEBP, GIF, BMP 이미지만 넣을 수 있습니다.');
    else if (/<img/i.test(dt.getData('text/html')) && /^\s*(https?|data):/.test(dt.getData('text/plain') || 'https:')) onError('이 이미지는 끌어올 수 없습니다. 이미지를 복사해 Ctrl+V로 붙여넣어 주세요.');
    else take(dt);
  });
  document.addEventListener('selectionchange', () => { const r = inside(); if (r) { last = r.cloneRange(); report(); } });
  new ResizeObserver(() => onLayout?.()).observe(root);

  const api = {
    toggle, style, normalize, imagesIn, changed,
    /** 커서가 있는 줄 아래에 구분선을 넣고 다음 줄로 이동 */
    rule(kind = api.ruleKind, color = api.ruleColor) {
      if (root.contentEditable === 'false') return;
      ensureFocus();
      const l = selected().at(-1) || root.lastElementChild, d = document.createElement('div');
      d.dataset.t = 'l'; d.dataset.l = kind; d.contentEditable = 'false'; if (color) d.style.color = color;
      const blank = !l.textContent && !l.querySelector('img') && !l.dataset.t && !l.dataset.m;
      if (blank) l.before(d); else l.after(d);
      let next = d.nextElementSibling;
      if (!next || next.dataset.t === 'l') { next = document.createElement('div'); next.append(document.createElement('br')); d.after(next); }
      caret(next); changed();
    },
    ruleKind: 'solid', ruleColor: '',
    key() {}, // 단축키로 누른 서식은 app.js가 현재 색을 넣어 실행한다
    insert(text) { if (root.contentEditable === 'false') return; ensureFocus(); cmd('insertText', text); },
    async images(files, at) { // 문장이 끊기지 않도록 놓은 줄 바로 아래에 한 장씩 넣는다
      let prev = at && at.parentNode === root ? at : root.lastElementChild;
      for (const f of files) {
        try {
          const url = await shrink(f);
          if (prev.parentNode !== root) { onError('다른 노트로 옮겨서 이미지를 넣지 않았습니다.'); return; }
          const im = document.createElement('img'), d = document.createElement('div'); im.src = url; im.alt = '붙여넣은 이미지'; d.append(im);
          if (!prev.textContent && !prev.querySelector('img') && !prev.dataset.t && !prev.dataset.m) prev.replaceWith(d); else prev.after(d);
          prev = d; changed();
        } catch (err) { console.error('[수업 메모장] 이미지 처리 실패', err); onError(err.message?.startsWith('이미지') ? err.message : '이미지를 넣지 못했습니다.'); }
      }
      if (!prev.nextElementSibling) { const d = document.createElement('div'); d.append(document.createElement('br')); root.append(d); }
    },
    /** 요약에 쓸 줄: 세 줄 요약 칸 자체는 뺀다 */
    source() {
      const out = []; let skip = false;
      for (const l of root.children) {
        if (l.dataset.t === 'h') skip = SUMMARY.test(l.textContent);
        if (!skip && l.textContent.trim()) {
          let raw = '';
          const w = document.createTreeWalker(l, NodeFilter.SHOW_TEXT);
          while (w.nextNode()) raw += w.currentNode.parentElement.closest('u') ? U1 + w.currentNode.data + U2 : w.currentNode.data;
          out.push({ t: l.dataset.t || '', m: l.dataset.m || '', text: l.textContent.trim(), raw: raw.replaceAll(U2 + U1, '').trim() });
        }
      }
      return out;
    },
    summaryHead: () => [...root.children].find((l) => l.dataset.t === 'h' && SUMMARY.test(l.textContent)),
    setSummary(lines) {
      let head = api.summaryHead();
      if (!head) { head = parse(line('세 줄 요약', 'h')).firstElementChild; if (root.classList.contains('empty')) root.replaceChildren(head); else root.append(head); }
      while (head.nextElementSibling && head.nextElementSibling.dataset.t !== 'h') head.nextElementSibling.remove();
      head.after(parse(lines.map((x) => line(x, 'b')).join('')));
      changed(); head.scrollIntoView({ block: 'center' });
    },
    stamp() { if (root.contentEditable === 'false') return; ensureFocus(); const d = new Date(); cmd('insertText', `[${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}] `); },
    load(html) { last = null; root.replaceChildren(parse(html)); normalize(); root.classList.toggle('empty', root.childElementCount === 1 && !root.textContent && !root.querySelector('img')); onLayout?.(); },
    data: () => describe(cleanLines(root)),
    append(html) { if (root.classList.contains('empty')) root.replaceChildren(); root.append(parse(html)); changed(); root.lastElementChild.scrollIntoView({ block: 'nearest' }); },
    review(on) {
      if (on && !root.querySelector('[style*="background-color"]')) { onError('형광펜으로 칠한 글자가 있어야 가리기 복습을 할 수 있습니다.'); return false; }
      root.classList.toggle('review', on); root.contentEditable = on ? 'false' : 'true';
      if (!on) root.querySelectorAll('.shown').forEach((s) => s.removeAttribute('class'));
      return on;
    },
    goto(i) {
      const l = root.children[i]; if (!l) return;
      l.scrollIntoView({ block: 'center' }); l.classList.add('flash');
      setTimeout(() => l.removeAttribute('class'), 1600);
    },
    focusEnd() {
      root.focus();
      const l = [...root.children].find((x) => !x.textContent && x.dataset.t !== 'h' && x.dataset.t !== 'l' && !x.querySelector('img')) || root.lastElementChild; caret(l, true);
    }
  };
  return api;
}
