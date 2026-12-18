import { db, COLORS, uid, ymd, dayDiff, load, set, putNote, removeNote, saveSubjects, saveTodos, savePrefs, watch, subjectOf, currentSubject, cleanNote, cleanSubjects, cleanTodos, REPEAT, MINT, cleanMarks, cleanRoutines, dueOn, streak, saveRoutines, saveDaily } from './store.js';
import * as AI from './ai.js';
import { GROUPS, MAX_FAV, emojisIn } from './emoji.js';
import { createEditor, MARKS, MARK_DEFAULT, line, clipHtml, cleanHtml, toText, TEXT_COLORS, HL_COLORS, RULES } from './editor.js';
import * as GC from './gcal.js';
import { bindMedia } from './media.js';

const $ = (id) => document.getElementById(id);
const DAYS = '일월화수목금토';
const S = { view: 'notes', filter: '', mark: '', q: '', open: null, dirty: false, fresh: null };
let saveTimer = 0, saving = Promise.resolve(), toastTimer = 0, editing = null;

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in props) {
    if (k === 'class') e.className = props[k];
    else if (k === 'color') e.style.setProperty('--c', props[k]);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), props[k]);
    else if (k.includes('-')) e.setAttribute(k, props[k]);
    else e[k] = props[k];
  }
  e.append(...kids.filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
const icon = (n) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', `#i-${n}`); s.append(u); return s; };

function toast(msg, label, fn) {
  const t = $('toast'), b = t.lastElementChild;
  t.firstElementChild.textContent = msg;
  b.hidden = !label; b.textContent = label || ''; b.onclick = () => { t.hidden = true; fn?.(); };
  t.hidden = false; clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; b.onclick = null; }, label ? 8000 : 3500);
}
function fail(what, err) { console.error(`[수업 메모장] ${what}`, err); toast(`${what} 다시 시도해 주세요.`); }
const guard = (what, fn) => async (...a) => { try { return await fn(...a); } catch (err) { fail(what, err); } };

/* ---------- 저장 ---------- */
const ed = createEditor($('editor'), {
  onChange: touch, onError: toast, onImage: view, onLayout: placeAi, onRule: pickRule,
  onState: ({ t, m, u, b }) => {
    document.querySelector('[data-s=u]').setAttribute('aria-pressed', u); document.querySelector('[data-s=b]').setAttribute('aria-pressed', b);
    document.querySelectorAll('.tools [data-t]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.t === t));
    document.querySelectorAll('.marks button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.m === m));
  }
});
function status(s, bad) { $('status').textContent = s; $('status').classList.toggle('bad', !!bad); }
function touch() {
  if (!S.open) return;
  S.dirty = true; S.fresh = null; status('저장 중');
  clearTimeout(saveTimer); saveTimer = setTimeout(flush, 400);
}
function flush() {
  clearTimeout(saveTimer);
  const old = S.open && db.notes.get(S.open);
  if (!old || !S.dirty) return saving;
  S.dirty = false;
  const n = { ...old, title: $('title').value.trim(), subjectId: $('noteSubject').value, date: $('noteDate').value || old.date, updated: Date.now(), ...ed.data() };
  const id = n.id;
  saving = putNote(n).then(() => { if (S.open === id && !S.dirty) status('저장됨'); }, (err) => {
    console.error('[수업 메모장] 저장 실패', err);
    if (S.open === id) { S.dirty = true; status('저장 안 됨', true); clearTimeout(saveTimer); saveTimer = setTimeout(flush, 5000); }
  });
  render();
  return saving;
}
addEventListener('pagehide', () => { flush(); flushDaily(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { flush(); flushDaily(); } });

/* ---------- 노트 ---------- */
const TEMPLATES = [
  ['강의 필기', '학습 목표, 핵심 내용, 질문, 세 줄 요약', line('오늘의 학습 목표', 'h') + line('', 'b') + line('핵심 내용', 'h') + line() + line('이해가 안 된 점', 'h') + line('', '', 'ask') + line('세 줄 요약', 'h') + line('', 'b') + line('', 'b') + line('', 'b')],
  ['실험·실습', '목적, 준비물, 과정, 결과', line('목적', 'h') + line() + line('준비물', 'h') + line('', 'c') + line('과정', 'h') + line('', 'c') + line('결과와 관찰', 'h') + line() + line('주의할 점', 'h') + line('', '', 'imp')],
  ['토론·조별 활동', '주제, 의견, 결정, 역할 분담', line('주제', 'h') + line() + line('나온 의견', 'h') + line('', 'b') + line('결정한 것', 'h') + line('', 'b') + line('역할과 할 일', 'h') + line('', 'c')],
  ['시험 대비', '범위, 외울 것, 헷갈리는 것', line('시험 범위', 'h') + line('', 'b') + line('꼭 외울 것', 'h') + line('', '', 'exam') + line('헷갈리는 것', 'h') + line('', '', 'ask') + line('공부 계획', 'h') + line('', 'c')],
  ['빈 노트', '형식 없이 바로 쓰기', line()]
];
async function create(html, title = '', subjectId) {
  const now = Date.now();
  const n = { id: uid(), title, subjectId: subjectId ?? (S.filter || currentSubject()?.id || ''), date: ymd(), created: now, updated: now, pinned: false, ...cleanHtml(html) };
  await putNote(n);
  return n;
}
function paint(n) {
  $('title').value = n.title; $('noteDate').value = n.date;
  fillSubjects($('noteSubject'), n.subjectId, '과목 없음');
  ed.load(n.html); status('');
  $('noteMenu').querySelector('[data-act=pin]').textContent = n.pinned ? '고정 해제' : '맨 위에 고정';
}
function stopReview() { ed.review(false); $('review').setAttribute('aria-pressed', 'false'); }
async function openNote(id, at) {
  const n = db.notes.get(id); if (!n) return;
  if (S.open !== id) {
    await closeNote(true);
    S.open = id; S.dirty = false;
    stopReview(); paint(db.notes.get(id)); $('scroll').scrollTop = 0;
  }
  $('sheet').hidden = false; document.body.classList.add('editing');
  set({ last: { id, day: ymd() } }).catch(() => {});
  render();
  if (at !== undefined) ed.goto(at);
}
async function closeNote(keepPane) {
  const id = S.open; if (!id) return;
  const drop = S.fresh === id;
  await flush(); S.open = null; S.dirty = false; S.fresh = null;
  if (drop) await removeNote(id); // 아무것도 적지 않은 새 노트는 남기지 않는다
  if (!keepPane) { $('sheet').hidden = true; document.body.classList.remove('editing'); set({ last: null }).catch(() => {}); render(); }
}
async function deleteNote() {
  await flush();
  const n = db.notes.get(S.open); if (!n) return;
  S.fresh = null; S.open = null; S.dirty = false;
  await removeNote(n.id);
  $('sheet').hidden = true; document.body.classList.remove('editing'); render();
  toast('노트를 삭제했습니다.', '되돌리기', guard('되돌리지 못했습니다.', async () => { await putNote(n); render(); }));
}

/* ---------- 목록 ---------- */
let queued = false;
function render() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } }
const nameOf = (n) => n.title || n.text.split('\n').find((x) => x.trim())?.trim().slice(0, 60) || '제목 없는 노트';
const subTag = (id) => { const s = subjectOf(id); return s ? h('span', { class: 'sub', color: s.color }, s.name) : null; };
const dateText = (s) => { const d = new Date(`${s}T00:00`); return `${d.getFullYear() === new Date().getFullYear() ? '' : `${d.getFullYear()}년 `}${d.getMonth() + 1}월 ${d.getDate()}일 (${DAYS[d.getDay()]})`; };
const blank = (t, d) => h('div', { class: 'blank' }, h('b', {}, t), d);
function notesNow(search) {
  const q = search ? S.q.toLowerCase() : '';
  return [...db.notes.values()].filter((n) => (!S.filter || n.subjectId === S.filter) && (!q || n.title.toLowerCase().includes(q) || n.text.toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
}
function drawNotes(out) {
  const groups = new Map();
  for (const n of notesNow(true)) {
    const d = dayDiff(n.date);
    const g = n.pinned ? '고정한 노트' : d > 0 ? '예정' : d === 0 ? '오늘' : d >= -7 ? '지난 7일' : `${n.date.slice(0, 4)}년 ${Number(n.date.slice(5, 7))}월`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(n);
  }
  if (!groups.size) { out.append(S.q || S.filter ? blank('찾는 노트가 없습니다', '검색어나 과목을 바꿔 보세요.') : blank('아직 노트가 없습니다', '아래 새 노트를 눌러 첫 필기를 시작하세요.')); return; }
  const q = S.q.toLowerCase();
  const keys = [...groups.keys()].sort((a, b) => (b === '고정한 노트') - (a === '고정한 노트'));
  for (const g of keys) {
    out.append(h('h2', {}, g));
    for (const n of groups.get(g)) {
      const cnt = {}; n.marks.forEach((m) => { cnt[m.m] = (cnt[m.m] || 0) + 1; });
      const at = q ? n.text.toLowerCase().indexOf(q) : -1, name = nameOf(n);
      let pv = at > 0 ? n.text.slice(Math.max(0, at - 12), at + 90) : n.text.slice(0, 140);
      if (!n.title && at <= 0) pv = pv.replace(name, '');
      out.append(h('button', { class: 'item', 'aria-current': String(S.open === n.id), onclick: () => openNote(n.id) },
        h('span', { class: 't' }, name), pv.trim() ? h('span', { class: 'p' }, pv.replace(/\s+/g, ' ').trim()) : null,
        h('span', { class: 'm' }, subTag(n.subjectId), dateText(n.date), ...Object.keys(MARKS).filter((k) => cnt[k]).map((k) => h('span', { class: `k k-${k}` }, `${MARKS[k]} ${cnt[k]}`)))));
    }
  }
}
function drawMarks(out) {
  const q = S.q.toLowerCase(); let c = 0;
  for (const n of notesNow(false)) for (const m of n.marks) {
    if (!MARKS[m.m] || (S.mark && m.m !== S.mark) || (q && !m.t.toLowerCase().includes(q))) continue;
    c++;
    out.append(h('div', { class: 'mk' }, h('span', { class: `k k-${m.m}` }, MARKS[m.m]),
      h('button', { onclick: () => openNote(n.id, m.i) }, h('span', { class: 'x' }, m.t), h('span', { class: 'm' }, subTag(n.subjectId), `${nameOf(n)}, ${dateText(n.date)}`)),
      m.m === 'hw' ? h('button', { class: 'send', onclick: guard('할 일에 넣지 못했습니다.', async () => {
        if (db.todos.some((t) => !t.done && t.text === m.t && t.subjectId === n.subjectId)) { toast('이미 할 일에 있습니다.'); return; }
        db.todos.push({ id: uid(), text: m.t, subjectId: n.subjectId, due: '', done: false, created: Date.now() });
        await saveTodos(); render(); toast('할 일에 넣었습니다. 마감일은 할 일에서 정하세요.');
      }) }, '할 일로') : null));
  }
  if (!c) out.append(blank('모아 볼 내용이 없습니다', `필기하면서 줄에 ${Object.values(MARKS).join('·')} 표시를 하면 여기에 모입니다.`));
}
function dueTag(due) {
  if (!due) return null;
  const d = dayDiff(due);
  return h('span', { class: `due${d <= 1 ? ' hot' : ''}` }, d === 0 ? '오늘 마감' : d < 0 ? `${-d}일 지남` : `D-${d}`);
}
function todoRow(t) {
  return h('div', { class: `todo${t.done ? ' done' : ''}` },
    h('input', { type: 'checkbox', checked: t.done, 'aria-label': `${t.text} 완료`, onchange: guard('저장하지 못했습니다.', async () => { t.done = !t.done; render(); await saveTodos(); }) }),
    h('div', {}, h('span', { class: 'x' }, t.text), h('div', { class: 'm' }, subTag(t.subjectId), t.done ? null : dueTag(t.due), t.due ? dateText(t.due) : null,
      !t.due && !t.done ? h('label', {}, '마감일 ', h('input', { type: 'date', class: 'late', 'aria-label': '마감일 정하기', onchange: guard('저장하지 못했습니다.', async (e) => { t.due = e.target.value; render(); await saveTodos(); }) })) : null)),
    h('button', { class: 'icon', 'aria-label': `${t.text} 삭제`, title: '삭제', onclick: guard('삭제하지 못했습니다.', async () => {
      db.todos = db.todos.filter((x) => x.id !== t.id); render(); await saveTodos();
      toast('할 일을 삭제했습니다.', '되돌리기', guard('되돌리지 못했습니다.', async () => { db.todos.push(t); render(); await saveTodos(); }));
    }) }, icon('x')));
}
function drawTodos(out) {
  const q = S.q.toLowerCase();
  const all = db.todos.filter((t) => (!S.filter || t.subjectId === S.filter) && (!q || t.text.toLowerCase().includes(q)));
  const live = all.filter((t) => !t.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.created - b.created), done = all.filter((t) => t.done);
  if (live.length) out.append(...live.map(todoRow)); else out.append(blank(done.length ? '모두 끝냈습니다' : '할 일이 없습니다', '과제나 준비물을 마감일과 함께 적어 두세요.'));
  if (done.length) out.append(h('details', { class: 'done-box', open: S.doneOpen === true, ontoggle: (e) => { S.doneOpen = e.target.open; } }, h('summary', {}, `끝낸 일 ${done.length}개`), ...done.map(todoRow)));
}
function draw() {
  const out = document.createDocumentFragment(), list = $('list'), top = list.scrollTop;
  ({ notes: drawNotes, marks: drawMarks, todos: drawTodos })[S.view](out);
  list.replaceChildren(out); list.scrollTop = top;
  const left = db.todos.filter((t) => !t.done).length;
  $('todoCount').hidden = !left; $('todoCount').textContent = left;
  const cur = !S.filter && currentSubject();
  $('newLabel').textContent = cur ? `${cur.name} 새 노트` : '새 노트';
}
function setView(v) {
  S.view = v; S.q = ''; $('search').value = '';
  document.querySelectorAll('nav [data-view]').forEach((b) => b.setAttribute('aria-selected', b.dataset.view === v));
  $('search').placeholder = { notes: '노트 검색', marks: '표시한 내용 검색', todos: '할 일 검색' }[v];
  $('markFilter').hidden = v !== 'marks'; $('todoForm').hidden = v !== 'todos'; $('newBar').hidden = v !== 'notes';
  $('list').scrollTop = 0; render();
}
function fillSubjects(sel, value, first) {
  sel.replaceChildren(h('option', { value: '' }, first), ...db.subjects.map((s) => h('option', { value: s.id }, s.name)));
  sel.value = subjectOf(value) ? value : '';
}
function refresh() {
  fillSubjects($('filter'), S.filter, '모든 과목'); S.filter = $('filter').value;
  fillSubjects($('todoSubject'), $('todoSubject').value, '과목 없음');
  if (S.open) fillSubjects($('noteSubject'), $('noteSubject').value, '과목 없음');
  const dark = matchMedia('(prefers-color-scheme:dark)').matches, r = document.documentElement;
  r.dataset.theme = db.prefs.theme === 'auto' ? (dark ? 'dark' : 'light') : db.prefs.theme; r.dataset.size = db.prefs.size;
  applyPrefs(); drawDaily();
  $('theme').value = db.prefs.theme; $('size').value = db.prefs.size;
  $('subjects').replaceChildren(...db.subjects.map((s) => h('button', { class: 'srow', onclick: () => editSubject(s) }, h('span', { class: 'sub', color: s.color }, s.name),
    h('small', {}, s.slots.map((x) => `${DAYS[x.d]} ${x.s}~${x.e}`).join(', ') || '시간표 없음'))));
  render();
}

/* ---------- 내보내기 ---------- */
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().slice(0, 80) || '노트' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const header = (n) => [nameOf(n), [subjectOf(n.subjectId)?.name, dateText(n.date)].filter(Boolean).join(', ')];
const plain = (n) => `${header(n).join('\n')}\n\n${toText(n.html)}\n`;
function printNow() {
  const n = db.notes.get(S.open), [t, d] = header(n);
  $('printHead').replaceChildren(h('h1', {}, t), h('p', {}, d)); document.title = t;
  print(); document.title = '수업 메모장';
}
const ACT = {
  async pin() { await flush(); const n = { ...db.notes.get(S.open) }; n.pinned = !n.pinned; S.fresh = null; await putNote(n); $('noteMenu').querySelector('[data-act=pin]').textContent = n.pinned ? '고정 해제' : '맨 위에 고정'; render(); },
  async copy() { await flush(); await navigator.clipboard.writeText(plain(db.notes.get(S.open))); toast('노트를 복사했습니다.'); },
  async txt() { await flush(); const n = db.notes.get(S.open); download(`${n.date} ${nameOf(n)}.txt`, `\ufeff${plain(n).replace(/\n/g, '\r\n')}`, 'text/plain;charset=utf-8'); },
  async print() { // 사이드 패널은 폭이 좁아 전체 화면 탭에서 인쇄한다
    S.fresh = null; await flush();
    if (isTab) printNow(); else await chrome.tabs.create({ url: chrome.runtime.getURL(`app.html?tab=1&print=1&note=${encodeURIComponent(S.open)}`) });
  },
  delete: deleteNote
};
async function restore(file) {
  if (file.size > 300 * 1024 * 1024) throw new Error('too large');
  const d = JSON.parse(await file.text());
  if (d?.app !== 'class-notepad' || !Array.isArray(d.notes)) { toast('수업 메모장 백업 파일이 아닙니다.'); return; }
  await flush();
  let c = 0; const put = {};
  for (const raw of d.notes) {
    const n = cleanNote(raw), old = n && db.notes.get(n.id);
    if (!n || (old && old.updated >= n.updated)) continue;
    Object.assign(n, cleanHtml(n.html)); db.notes.set(n.id, n); put[`note:${n.id}`] = n; c++;
  }
  const merge = (a, b) => [...a, ...b.filter((x) => !a.some((y) => y.id === x.id))];
  db.subjects = merge(db.subjects, cleanSubjects(d.subjects)); db.todos = merge(db.todos, cleanTodos(d.todos)); db.routines = merge(db.routines, cleanRoutines(d.routines));
  const memo = typeof d.daily === 'string' ? d.daily.slice(0, 50000) : '';
  flushDaily(); if (memo && !db.daily.includes(memo)) db.daily = db.daily ? `${db.daily}\n${memo}` : memo;
  if (!Object.keys(db.prefs.marks).length) { db.prefs.marks = cleanMarks(d.marks); await savePrefs(); }
  await set({ ...put, subjects: db.subjects, todos: db.todos, routines: db.routines }); await saveDaily(); $('dailyMemo').value = db.daily;
  if (S.open && put[`note:${S.open}`]) paint(db.notes.get(S.open));
  refresh(); toast(`노트 ${c}개를 불러왔습니다.`);
}

/* ---------- 과목 편집 ---------- */
function slotRow(x = { d: new Date().getDay(), s: '09:00', e: '10:00' }) {
  const r = h('div', { class: 'slot' }, h('select', { 'aria-label': '요일' }, ...[1, 2, 3, 4, 5, 6, 0].map((d) => h('option', { value: String(d) }, DAYS[d]))),
    h('input', { type: 'time', value: x.s, required: true, 'aria-label': '시작' }), '~', h('input', { type: 'time', value: x.e, required: true, 'aria-label': '끝' }),
    h('button', { type: 'button', class: 'icon', 'aria-label': '시간 삭제', onclick: () => r.remove() }, icon('x')));
  r.firstChild.value = String(x.d); return r;
}
function editSubject(s) {
  editing = s || null;
  $('subTitle').textContent = s ? '과목 수정' : '과목 추가'; $('subName').value = s?.name || ''; $('subError').textContent = ''; $('delSubject').hidden = !s;
  const color = s?.color || COLORS[db.subjects.length % COLORS.length];
  $('subColors').replaceChildren(...COLORS.map((c, i) => h('button', { type: 'button', color: c, value: c, 'aria-label': `색 ${i + 1}`, 'aria-pressed': String(c === color),
    onclick: (e) => [...$('subColors').children].forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))) })));
  $('subSlots').replaceChildren(...(s?.slots || []).map(slotRow));
  $('subjectDlg').showModal();
}
async function submitSubject(e) {
  e.preventDefault();
  const name = $('subName').value.trim();
  const slots = [...$('subSlots').children].map((r) => { const [d, a, b] = r.querySelectorAll('select,input'); return { d: Number(d.value), s: a.value, e: b.value }; });
  const bad = !name ? '과목 이름을 입력하세요.' : db.subjects.some((x) => x !== editing && x.id !== editing?.id && x.name === name) ? '같은 이름의 과목이 있습니다.' : slots.some((x) => x.s >= x.e) ? '끝나는 시간을 시작 시간보다 늦게 정하세요.' : '';
  if (bad) { $('subError').textContent = bad; return; }
  const v = { id: editing?.id || uid(), name, slots, color: $('subColors').querySelector('[aria-pressed=true]').value };
  db.subjects = editing ? db.subjects.map((x) => (x.id === v.id ? v : x)) : [...db.subjects, v];
  await saveSubjects(); $('subjectDlg').close(); refresh();
}

/* ---------- 웹에서 담은 내용 ---------- */
const takeClips = guard('담은 내용을 가져오지 못했습니다.', () => navigator.locks.request('class-notepad-clip', async () => {
  const all = await chrome.storage.local.get(null), keys = Object.keys(all).filter((k) => k.startsWith('clip:')).sort();
  if (!keys.length) return;
  const html = keys.map((k) => clipHtml(all[k] || {})).join('');
  if (S.open) { if (!$('review').matches('[aria-pressed=false]')) stopReview(); ed.append(html); S.dirty = true; await flush(); if (S.dirty) return; }
  else { const n = await create(html, '웹에서 담은 내용'); await openNote(n.id); }
  await chrome.storage.local.remove(keys); toast('노트에 담았습니다.');
}));

/* ---------- 글자 도구·이모티콘 ---------- */
const PREF = { color: 'color', hl: 'hl', u: 'ul' };
const storePrefs = guard('설정을 저장하지 못했습니다.', savePrefs);
function format(kind, color, force) { ed.style(kind, kind === 'b' ? undefined : color === undefined ? db.prefs[PREF[kind]] : color, force); }
ed.key = (kind) => format(kind);
function choose(kind, color) { db.prefs[PREF[kind]] = color; applyPrefs(); storePrefs(); format(kind, color, true); }
function insertEmoji(x) {
  const a = document.activeElement;
  if (a === $('title') || a === $('dailyMemo') || a === $('routineText')) document.execCommand('insertText', false, x); else ed.insert(x);
}
function applyPrefs() {
  const p = db.prefs;
  for (const k in PREF) {
    document.querySelector(`[data-s=${k}] .cap`).style.setProperty('--cap', p[PREF[k]]);
    document.querySelectorAll(`[data-kind=${k}] [data-v]`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === p[PREF[k]])));
  }
  $('favs').replaceChildren(...p.emoji.map((x) => h('button', { type: 'button', title: `${x} 넣기, 끌면 순서가 바뀝니다`, onpointerdown: dragFav, onclick: () => { if (favMoved) return; if (S.favPick) S.favPick(x); else insertEmoji(x); } }, x)));
  ed.ruleKind = p.rule; ed.ruleColor = p.ruleColor; $('rule').firstElementChild.style.setProperty('--cap', p.ruleColor || 'transparent'); tint();
  document.querySelectorAll('#emojiGrid button').forEach((b) => b.classList.toggle('on', p.emoji.includes(b.textContent)));
  applyMarks(); $('leftOnly').setAttribute('aria-pressed', String(p.left));
  $('work').dataset.dock = p.dock === 'right' && innerWidth < 820 ? 'bottom' : p.dock;
  $('daily').style.setProperty('--dh', `${p.dh}px`); $('daily').style.setProperty('--dw', `${p.dw}px`);
  $('daily').classList.toggle('shut', !p.open); $('dailyToggle').setAttribute('aria-expanded', String(p.open)); $('dailyToggle').setAttribute('aria-label', p.open ? '일상 메모 접기' : '일상 메모 펼치기');
}
/* ---------- 표시 버튼 이름 ---------- */
const markWidth = document.createElement('canvas').getContext('2d');
function applyMarks() {
  Object.assign(MARKS, MARK_DEFAULT, db.prefs.marks);
  markWidth.font = '700 10.5px Pretendard, "Malgun Gothic", sans-serif';
  let w = 28;
  Object.entries(MARKS).forEach(([k, v], i) => {
    const b = document.querySelector(`#markTools [data-m=${k}]`), f = document.querySelector(`#markFilter [data-k=${k}]`);
    if (b) { b.textContent = v; b.title = `이 줄을 '${v}' 표시  (Alt+${i + 1}), 오른쪽 클릭하면 이름 바꾸기`; } if (f) f.textContent = v;
    document.documentElement.style.setProperty(`--n-${k}`, `"${v.replace(/["\\]/g, '\\$&')}"`); // 여백 표시는 CSS 문자열로 넣는다
    w = Math.max(w, Math.ceil(markWidth.measureText(v).width) + 8);
  });
  document.documentElement.style.setProperty('--mw', `${Math.min(w, 60)}px`);
}
function fillMarks() { $('markErr').textContent = ''; document.querySelectorAll('#markNames input').forEach((x) => { x.value = MARKS[x.name]; }); }
function bindMarks() {
  $('markNames').append(...Object.entries(MARK_DEFAULT).map(([k, v]) => h('input', { name: k, class: `k-${k}`, placeholder: v, maxLength: 12, 'aria-label': `${v} 버튼 이름` })));
  $('openSettings').addEventListener('click', fillMarks);
  const save = async (m, msg) => { db.prefs.marks = m; applyPrefs(); await savePrefs(); fillMarks(); render(); placeAi(); toast(msg); };
  $('markForm').addEventListener('submit', guard('이름을 저장하지 못했습니다.', async (e) => {
    e.preventDefault(); const raw = Object.fromEntries([...document.querySelectorAll('#markNames input')].map((x) => [x.name, x.value.trim()]));
    const m = cleanMarks(raw), all = Object.values({ ...MARK_DEFAULT, ...m });
    const cut = Object.keys(m).some((k) => m[k] !== raw[k]);
    $('markErr').textContent = cut ? '네 글자까지만 쓸 수 있고 대괄호는 쓸 수 없습니다.' : new Set(all).size < 4 ? '서로 다른 이름을 써 주세요.' : '';
    if ($('markErr').textContent) return;
    for (const k in m) if (m[k] === MARK_DEFAULT[k]) delete m[k];
    await save(m, '버튼 이름을 바꿨습니다.');
  }));
  $('markReset').addEventListener('click', guard('이름을 저장하지 못했습니다.', () => save({}, '처음 이름으로 되돌렸습니다.')));
  $('markTools').addEventListener('contextmenu', (e) => {
    const k = e.target.closest('button')?.dataset.m; if (!k) return;
    e.preventDefault(); $('openSettings').click(); const x = document.querySelector(`#markNames [name=${k}]`); x.scrollIntoView({ block: 'center' }); x.select();
  });
}

/* ---------- 구글 캘린더 ---------- */
let gcal = { url: '', events: [], at: 0, err: '' }, gdone = [], gBusy = false, gTry = 0;
const evKey = (e, date) => `${date}|${e.id}`;
function takeGcal(v) { gcal = { url: typeof v?.url === 'string' && GC.isCalUrl(v.url) ? v.url : '', events: GC.cleanEvents(v?.events), at: Number(v?.at) || 0, err: '' }; }
async function syncGcal(force) {
  if (!gcal.url || gBusy || (!force && Date.now() - Math.max(gcal.at, gTry) < 6e5)) return;
  gBusy = true; gTry = Date.now(); const url = gcal.url;
  try {
    const events = await GC.fetchEvents(url); if (gcal.url !== url) return;
    gcal = { url, events, at: Date.now(), err: '' }; await set({ gcal: { url, events, at: gcal.at } });
    if (force) toast('구글 일정을 새로 읽었습니다.');
  } catch (err) {
    console.error('[수업 메모장] 캘린더 읽기 실패', err); gcal.err = err instanceof GC.CalError ? err.message : '구글 일정을 읽지 못했습니다.';
    if (force) toast(gcal.err);
  } finally { gBusy = false; drawDaily(); gcalView(); }
}
function gcalView() {
  const on = !!gcal.url; $('gcalOff').hidden = on; $('gcalOn').hidden = !on; $('gcalOpen').classList.toggle('on', on); $('gcalDays').value = String(db.prefs.gdays);
  $('gcalState').textContent = gcal.err || (gcal.at ? `연결되어 있습니다. 마지막으로 읽은 시각은 ${new Date(gcal.at).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}입니다.` : '일정을 읽는 중입니다.');
}
function drawGcal(now) {
  const box = $('gcalList'), today = ymd(now); if (!gcal.url) { box.replaceChildren(); return 0; }
  const names = new Set(db.routines.filter((r) => dueOn(r.rep, now)).map((r) => r.text)), out = []; let left = 0; // 구글에 넣은 루틴이 두 번 보이지 않게 한다
  for (const { date, list } of GC.byDay(gcal.events, db.prefs.gdays)) {
    const all = list.filter((e) => !(date === today && names.has(e.title))), rest = all.filter((e) => !gdone.includes(evKey(e, date))), show = db.prefs.left ? rest : all;
    left += rest.length; if (!show.length && date !== today) continue;
    out.push(h('div', { class: 'gday' }, date === today ? '오늘 구글 일정' : dateText(date), h('button', { type: 'button', onclick: () => openUrl(GC.dayUrl(date)) }, '구글에서 보기')));
    if (!show.length) out.push(h('p', { class: 'gnote' }, gcal.err || (!gcal.at ? '일정을 읽는 중입니다.' : all.length ? '남은 일정이 없습니다.' : '일정이 없습니다.')));
    for (const e of show) {
      const key = evKey(e, date), on = gdone.includes(key), id = `g-${out.length}`;
      out.push(h('div', { class: `r ev${on ? ' on' : ''}` }, h('input', { type: 'checkbox', id, checked: on, onchange: guard('저장하지 못했습니다.', async () => {
        const put = async (done) => { gdone = gdone.filter((k) => k !== key && k.slice(0, 10) >= ymd()); if (done) gdone.push(key); drawDaily(); await set({ gdone }); };
        await put(!on); if (!on && db.prefs.left) toast('완료했습니다.', '되돌리기', guard('되돌리지 못했습니다.', () => put(false)));
      }) }), h('time', {}, GC.timeOf(e, date)), h('label', { htmlFor: id }, e.title)));
    }
  }
  box.replaceChildren(...out); return left;
}
const openUrl = guard('구글 캘린더를 열지 못했습니다.', (url) => chrome.tabs.create({ url }));
function bindGcal() {
  $('gcalOpen').addEventListener('click', () => { $('gcalErr').textContent = ''; $('gcalUrl').value = ''; gcalView(); $('gcalDlg').showModal(); });
  $('gcalSite').addEventListener('click', () => openUrl('https://calendar.google.com/calendar/r/settings'));
  $('gcalForm').addEventListener('submit', guard('연결하지 못했습니다.', async (e) => {
    e.preventDefault(); const url = $('gcalUrl').value.trim(), b = $('gcalSave');
    if (!GC.isCalUrl(url)) { $('gcalErr').textContent = "주소가 맞지 않습니다. 'iCal 형식의 비공개 주소'를 복사했는지 확인해 주세요."; return; }
    b.disabled = true; b.textContent = '연결하는 중'; $('gcalErr').textContent = '';
    try {
      const events = await GC.fetchEvents(url); gcal = { url, events, at: Date.now(), err: '' }; await set({ gcal: { url, events, at: gcal.at } });
      $('gcalUrl').value = ''; $('gcalDlg').close(); drawDaily(); gcalView(); toast('구글 캘린더를 연결했습니다.');
    } catch (err) { console.error('[수업 메모장] 캘린더 연결 실패', err); $('gcalErr').textContent = err instanceof GC.CalError ? err.message : '연결하지 못했습니다. 다시 시도해 주세요.'; }
    finally { b.disabled = false; b.textContent = '연결'; }
  }));
  $('gcalNow').addEventListener('click', () => syncGcal(true));
  $('gcalDays').addEventListener('change', (e) => { db.prefs.gdays = Number(e.target.value); drawDaily(); storePrefs(); });
  $('gcalCut').addEventListener('click', guard('연결을 해제하지 못했습니다.', async () => { await chrome.storage.local.remove(['gcal', 'gdone']); takeGcal(); gdone = []; gTry = 0; $('gcalDlg').close(); drawDaily(); gcalView(); toast('연결을 해제하고 주소와 일정을 지웠습니다.'); }));
  chrome.storage.onChanged.addListener((c, a) => { if (a !== 'local' || (!c.gcal && !c.gdone)) return; if (c.gcal) takeGcal(c.gcal.newValue); if (c.gdone) gdone = Array.isArray(c.gdone.newValue) ? c.gdone.newValue : []; drawDaily(); gcalView(); });
  gcalView(); syncGcal();
}
let favMoved = false;
function dragFav(e) {
  if (e.button) return;
  const b = e.currentTarget, box = $('favs'), x0 = e.clientX; favMoved = false;
  const move = (m) => {
    if (!favMoved && Math.abs(m.clientX - x0) < 5) return;
    favMoved = true; b.classList.add('moving');
    const o = [...box.children].find((y) => { const q = y.getBoundingClientRect(); return y !== b && m.clientX >= q.left && m.clientX <= q.right; });
    if (o) { const q = o.getBoundingClientRect(); o[m.clientX < q.left + q.width / 2 ? 'before' : 'after'](b); }
  };
  const end = () => {
    for (const [t, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) removeEventListener(t, f);
    if (!favMoved) return;
    db.prefs.emoji = [...box.children].map((y) => y.textContent); storePrefs();
    setTimeout(() => { favMoved = false; applyPrefs(); }, 0); // 끌어 놓은 직후의 클릭은 입력으로 보지 않는다
  };
  for (const [t, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) addEventListener(t, f);
}

/* ---------- 배경색 ---------- */
const BGS = [['민트', MINT], ['하늘', 'rgb(217, 235, 250)'], ['라벤더', 'rgb(231, 225, 248)'], ['분홍', 'rgb(250, 226, 234)'], ['살구', 'rgb(252, 231, 214)'], ['연노랑', 'rgb(250, 243, 207)'], ['회색', 'rgb(232, 235, 236)']];
/** 고른 색의 색상만 따와 글자가 항상 잘 읽히는 밝기로 화면 전체 색을 만든다. */
function tint() {
  const [r, g, b] = db.prefs.bg.match(/\d+/g).map((x) => Math.min(255, x) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  const hue = Math.round(!d ? 160 : 60 * (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4));
  const sat = d ? Math.round((d / (1 - Math.abs(2 * l - 1) || 1)) * 100) : 0, k = Math.min(1, sat / 30), L = Math.round(Math.min(97, Math.max(87, l * 100)));
  const c = (s, li) => `hsl(${hue} ${Math.round(s * k)}% ${li}%)`, root = document.documentElement, dark = root.dataset.theme === 'dark';
  const v = dark ? { bg: c(16, 9), paper: c(16, 12), hover: c(15, 17), line: c(14, 25), board: c(45, 12), 'board-2': c(38, 19), accent: c(45, 68), 'accent-ink': c(45, 10), 'accent-soft': c(28, 19) }
    : { bg: `hsl(${hue} ${Math.min(sat, 75)}% ${L}%)`, paper: c(50, 97), hover: c(42, 94), line: c(28, 80), board: c(52, 19), 'board-2': c(46, 26), accent: c(58, 25), 'accent-ink': '#fff', 'accent-soft': c(48, 88) };
  for (const x in v) root.style.setProperty(`--${x}`, v[x]);
  document.querySelectorAll('#bgColors button').forEach((x) => x.setAttribute('aria-pressed', String(x.value === db.prefs.bg)));
}
const toRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };
function bindBg() {
  const pickBg = (c) => { db.prefs.bg = c; tint(); storePrefs(); };
  $('bgColors').append(...BGS.map(([n, c]) => h('button', { type: 'button', value: c, color: c, title: n, 'aria-label': n, onclick: () => pickBg(c) })),
    h('label', { class: 'any', title: '다른 색 고르기' }, h('input', { type: 'color', value: '#d6f1e8', 'aria-label': '다른 배경색 고르기', oninput: (e) => { db.prefs.bg = toRgb(e.target.value); tint(); }, onchange: (e) => pickBg(toRgb(e.target.value)) })));
  $('ver').textContent = chrome.runtime.getManifest().version;
}

/* ---------- 구분선 ---------- */
let ruleEl = null; // 노트에서 누른 구분선(있으면 이 선을 바꾼다)
function pickRule(el) { $('ruleMenu').open = false; ruleEl = el; el.classList.add('sel'); $('ruleMenu').open = true; }
function bindRule() {
  const apply = (k, v) => {
    if (ruleEl) { if (k === 'rule') ruleEl.dataset.l = v; else ruleEl.style.color = v; if (!ruleEl.getAttribute('style')) ruleEl.removeAttribute('style'); ed.changed(); }
    db.prefs[k] = v; applyPrefs(); storePrefs(); show();
  };
  const kinds = Object.entries(RULES).map(([k, n]) => { const b = h('button', { type: 'button', class: 'rk', title: n, 'aria-label': n, onclick: () => apply('rule', k) }, h('span', {})); b.firstChild.dataset.l = k; b.value = k; return b; });
  const cols = [['기본', ''], ...TEXT_COLORS].map(([n, c]) => h('button', { type: 'button', class: 'rc', value: c, title: n, 'aria-label': n, color: c || 'var(--ink-2)', onclick: () => apply('ruleColor', c) }));
  const go = h('button', { type: 'button', class: 'ghost', onclick: () => {
    const el = ruleEl; $('ruleMenu').open = false; if (el) { el.remove(); ed.normalize(); ed.changed(); } else ed.rule();
  } });
  $('rulePop').append(h('div', { class: 'rks' }, ...kinds), h('div', { class: 'rcs' }, ...cols), go);
  const show = () => {
    const k = ruleEl ? ruleEl.dataset.l : db.prefs.rule, c = ruleEl ? ruleEl.style.color : db.prefs.ruleColor;
    kinds.forEach((b) => b.setAttribute('aria-pressed', String(b.value === k))); cols.forEach((b) => b.setAttribute('aria-pressed', String(b.value === c)));
    go.textContent = ruleEl ? '이 구분선 지우기' : '구분선 넣기'; go.classList.toggle('danger', !!ruleEl);
  };
  $('ruleMenu').addEventListener('toggle', () => { if ($('ruleMenu').open) show(); else { document.querySelectorAll('#editor .sel').forEach((x) => x.removeAttribute('class')); ruleEl = null; } });
  $('rule').addEventListener('click', () => ed.rule());
}
function bindTools() {
  document.querySelectorAll('.swatches').forEach((box) => {
    const k = box.dataset.kind, shut = () => { box.closest('details').open = false; };
    const list = k === 'hl' ? HL_COLORS : TEXT_COLORS;
    box.append(...list.map(([n, c]) => { const b = h('button', { type: 'button', title: n, 'aria-label': n, onclick: () => { shut(); choose(k, c); } }, h('span', { class: 'sw', color: c }, k === 'hl' ? '가' : '')); b.dataset.v = c; return b; }),
      h('button', { type: 'button', class: 'wide', onclick: () => { shut(); format(k, null, true); } }, { hl: '형광펜 지우기', color: '기본 글자색으로', u: '밑줄 지우기' }[k]));
    if (k !== 'hl') box.append(h('label', {}, '다른 색', h('input', { type: 'color', value: '#1b6650', onchange: (e) => { const n = parseInt(e.target.value.slice(1), 16); shut(); choose(k, `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`); } })));
  });
  let fav = false;
  const setFav = (x) => { const p = db.prefs; if (p.emoji.includes(x)) p.emoji = p.emoji.filter((y) => y !== x); else if (p.emoji.length >= MAX_FAV) { toast(`상단에는 ${MAX_FAV}개까지 둘 수 있습니다. '상단에 둘 이모티콘 고르기'를 켜고 상단의 하나를 눌러 뺀 뒤 추가하세요.`); return; } else p.emoji = [...p.emoji, x]; applyPrefs(); storePrefs(); };
  const show = (i) => {
    [...$('emojiTabs').children].forEach((b, j) => b.setAttribute('aria-selected', String(i === j)));
    $('emojiGrid').replaceChildren(...GROUPS[i][1].map((x) => h('button', { type: 'button', class: fav && db.prefs.emoji.includes(x) ? 'on' : '', onclick: () => { if (fav) setFav(x); else { $('emojiMenu').open = false; insertEmoji(x); } } }, x)));
    $('emojiGrid').classList.toggle('picking', fav); if (!fav) $('emojiGrid').scrollTop = 0;
  };
  let tab = 0;
  $('emojiTabs').append(...GROUPS.map(([n], i) => h('button', { type: 'button', role: 'tab', onclick: () => { tab = i; show(i); } }, n)));
  const mode = (on) => { fav = on; S.favPick = on ? (x) => { setFav(x); show(tab); } : null; $('favs').classList.toggle('edit', on); $('favMode').setAttribute('aria-pressed', String(fav)); $('favMode').textContent = fav ? '고르기 끝내기' : '상단에 둘 이모티콘 고르기'; show(tab); };
  $('favMode').addEventListener('click', () => mode(!fav));
  $('emojiMenu').addEventListener('toggle', () => { if (!$('emojiMenu').open && fav) mode(false); });
  $('favForm').addEventListener('submit', (e) => {
    e.preventDefault(); const a = emojisIn($('favInput').value);
    if (!a.length) { toast('이모티콘을 넣어 주세요.'); return; }
    a.filter((x) => !db.prefs.emoji.includes(x)).forEach(setFav); $('favInput').value = ''; show(tab);
  });
  // 도구 메뉴는 좁은 화면에서도 잘리지 않게 위치를 맞춘다
  document.querySelectorAll('details.fly').forEach((m) => m.addEventListener('toggle', () => {
    if (!m.open) return;
    document.querySelectorAll('details.menu[open]').forEach((x) => { if (x !== m) x.open = false; });
    if (m.id === 'emojiMenu') show(tab);
    const p = m.querySelector('.pop'), r = (m.id === 'ruleMenu' && ruleEl ? ruleEl : m).getBoundingClientRect(), w = p.offsetWidth, t = p.offsetHeight;
    p.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    p.style.top = `${r.bottom + 4 + t > innerHeight - 8 ? Math.max(8, r.top - t - 4) : r.bottom + 4}px`;
  }));
  addEventListener('resize', () => { document.querySelectorAll('details.fly[open]').forEach((m) => { m.open = false; }); applyPrefs(); });
}

/* ---------- 일상 메모·루틴 ---------- */
let dailyTimer = 0, dailyDirty = false;
function flushDaily() {
  clearTimeout(dailyTimer); if (!dailyDirty) return;
  dailyDirty = false; db.daily = $('dailyMemo').value;
  saveDaily().catch((err) => { dailyDirty = true; fail('일상 메모를 저장하지 못했습니다.', err); });
}
function drawDaily() {
  if (moving) return;
  const now = new Date(), today = ymd(now), due = db.routines.filter((r) => dueOn(r.rep, now)), n = due.filter((r) => r.done.includes(today)).length;
  $('routineCount').textContent = due.length ? `루틴 ${n}/${due.length}` : '';
  if (!dailyDirty && document.activeElement !== $('dailyMemo')) $('dailyMemo').value = db.daily;
  const left = db.prefs.left, gLeft = drawGcal(now), seen = left ? due.filter((r) => !r.done.includes(today)) : db.routines;
  $('leftNote').hidden = !left || seen.length > 0; $('leftNote').textContent = gLeft && gcal.url ? '남은 루틴이 없습니다.' : db.routines.length || gcal.url ? '오늘 할 일을 모두 끝냈습니다.' : '추가한 루틴이 없습니다.';
  $('routines').replaceChildren(...seen.map((r) => {
    const can = dueOn(r.rep, now), on = r.done.includes(today), s = streak(r);
    const row = h('div', { class: `r${on ? ' on' : ''}${can ? '' : ' off'}` },
      h('button', { type: 'button', class: 'grip', 'aria-label': `${r.text} 순서 바꾸기, 위아래 화살표 키`, title: '끌어서 순서 바꾸기', onpointerdown: (e) => dragRow(e, row), onkeydown: guard('저장하지 못했습니다.', (e) => moveKey(e, r.id)) }, icon('grip')),
      h('input', { type: 'checkbox', id: `r-${r.id}`, checked: on, disabled: !can, onchange: guard('저장하지 못했습니다.', async () => { r.done = on ? r.done.filter((d) => d !== today) : [...r.done, today]; drawDaily(); await saveRoutines();
        if (!on && db.prefs.left) toast('완료했습니다.', '되돌리기', guard('되돌리지 못했습니다.', async () => { const q = db.routines.find((x) => x.id === r.id); if (q) { q.done = q.done.filter((d) => d !== today); drawDaily(); await saveRoutines(); } })); }) }),
      h('label', { htmlFor: `r-${r.id}` }, r.text), h('small', {}, s > 1 ? `${s}일 연속` : REPEAT[r.rep]),
      h('button', { type: 'button', class: 'cal', 'aria-label': `${r.text} 구글 캘린더에 넣기`, title: '구글 캘린더에 넣기', onclick: () => openUrl(GC.addUrl(r.text, r.rep)) }, icon('calplus')),
      h('button', { type: 'button', class: 'icon', 'aria-label': `${r.text} 삭제`, title: '삭제', onclick: guard('삭제하지 못했습니다.', async () => {
        const i = db.routines.findIndex((x) => x.id === r.id); db.routines = db.routines.filter((x) => x.id !== r.id); drawDaily(); await saveRoutines();
        toast('루틴을 삭제했습니다.', '되돌리기', guard('되돌리지 못했습니다.', async () => { db.routines.splice(i, 0, r); drawDaily(); await saveRoutines(); }));
      }) }, icon('x')));
    row.dataset.id = r.id; return row;
  }));
}
let moving = false;
function dragRow(e, row) {
  if (e.button) return;
  e.preventDefault(); const g = window, box = $('routines'); // 줄이 DOM에서 옮겨져도 끊기지 않게 창에서 받는다
  moving = true; row.classList.add('moving');
  const move = (m) => {
    const other = [...box.children].find((x) => { const q = x.getBoundingClientRect(); return x !== row && m.clientY >= q.top && m.clientY <= q.bottom; });
    if (other) { const q = other.getBoundingClientRect(); other[m.clientY < q.top + q.height / 2 ? 'before' : 'after'](row); }
  };
  const end = guard('순서를 저장하지 못했습니다.', async () => {
    g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', end); g.removeEventListener('pointercancel', end);
    const ids = [...box.children].map((x) => x.dataset.id); moving = false;
    const shownRows = ids.map((id) => db.routines.find((r) => r.id === id)).filter(Boolean); let n = 0; // 숨긴 루틴은 제자리에 둔다
    db.routines = db.routines.map((r) => (ids.includes(r.id) ? shownRows[n++] : r)); drawDaily(); await saveRoutines();
  });
  g.addEventListener('pointermove', move); g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
}
async function moveKey(e, id) {
  const d = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!d) return;
  e.preventDefault(); const a = db.routines, ids = [...$('routines').children].map((x) => x.dataset.id), to = ids.indexOf(id) + d; if (to < 0 || to >= ids.length) return;
  const i = a.findIndex((x) => x.id === id), j = a.findIndex((x) => x.id === ids[to]); [a[i], a[j]] = [a[j], a[i]]; drawDaily(); $('routines').children[to].querySelector('.grip').focus(); await saveRoutines();
}
function bindDaily() {
  $('dailyMemo').value = db.daily;
  $('dailyMemo').addEventListener('input', () => { dailyDirty = true; clearTimeout(dailyTimer); dailyTimer = setTimeout(flushDaily, 500); });
  $('dailyMemo').addEventListener('blur', flushDaily);
  $('routineRep').append(...Object.entries(REPEAT).map(([k, v]) => h('option', { value: k }, v)));
  $('routineForm').addEventListener('submit', guard('저장하지 못했습니다.', async (e) => {
    e.preventDefault(); const text = $('routineText').value.trim(); if (!text) return;
    db.routines.push({ id: uid(), text, rep: $('routineRep').value, done: [] }); $('routineText').value = ''; drawDaily(); await saveRoutines(); $('routineText').scrollIntoView({ block: 'nearest' });
  }));
  $('leftOnly').addEventListener('click', () => { db.prefs.left = !db.prefs.left; applyPrefs(); drawDaily(); storePrefs(); });
  $('dailyToggle').addEventListener('click', () => { db.prefs.open = !db.prefs.open; applyPrefs(); storePrefs(); });
  const dock = (d) => { db.prefs.dock = d; applyPrefs(); storePrefs(); };
  document.querySelectorAll('[data-dock]:is(button)').forEach((b) => b.addEventListener('click', () => { $('dockMenu').open = false; dock(b.dataset.dock); }));
  const bar = $('dailyBar'), hint = $('dockHint'), sizer = $('dailySizer');
  bar.addEventListener('pointerdown', (e) => {
    if (e.button || e.target.closest('button,details')) return;
    bar.setPointerCapture(e.pointerId); let to = null; const x0 = e.clientX, y0 = e.clientY;
    const move = (m) => {
      if (!to && Math.hypot(m.clientX - x0, m.clientY - y0) < 8) return;
      const q = $('work').getBoundingClientRect();
      to = innerWidth >= 820 && m.clientX > q.left + q.width * 0.72 ? 'right' : m.clientY < q.top + q.height / 2 ? 'top' : 'bottom';
      const hh = Math.min(db.prefs.dh, q.height * 0.5), s = hint.style; hint.hidden = false;
      s.left = `${to === 'right' ? q.right - db.prefs.dw : q.left}px`; s.width = `${to === 'right' ? db.prefs.dw : q.width}px`;
      s.top = `${to === 'bottom' ? q.bottom - hh : q.top}px`; s.height = `${to === 'right' ? q.height : hh}px`;
    };
    const end = (m) => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', end); bar.removeEventListener('pointercancel', end); hint.hidden = true; if (to && m.type === 'pointerup') dock(to); };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  });
  const resize = (px) => { const side = $('work').dataset.dock === 'right'; db.prefs[side ? 'dw' : 'dh'] = Math.round(Math.max(side ? 290 : 110, Math.min(px, side ? innerWidth * 0.45 : innerHeight * 0.55))); applyPrefs(); };
  sizer.addEventListener('pointerdown', (e) => {
    e.preventDefault(); sizer.setPointerCapture(e.pointerId);
    const move = (m) => { const q = $('daily').getBoundingClientRect(), d = $('work').dataset.dock; resize(d === 'right' ? q.right - m.clientX : d === 'top' ? m.clientY - q.top : q.bottom - m.clientY); };
    const end = () => { sizer.removeEventListener('pointermove', move); sizer.removeEventListener('pointerup', end); sizer.removeEventListener('pointercancel', end); storePrefs(); };
    sizer.addEventListener('pointermove', move); sizer.addEventListener('pointerup', end); sizer.addEventListener('pointercancel', end);
  });
  sizer.addEventListener('keydown', (e) => {
    const d = { ArrowUp: 1, ArrowLeft: 1, ArrowDown: -1, ArrowRight: -1 }[e.key]; if (!d) return;
    e.preventDefault(); const k = $('work').dataset.dock; resize(db.prefs[k === 'right' ? 'dw' : 'dh'] + (k === 'top' ? -d : d) * 20); storePrefs();
  });
}

/* ---------- 이미지 끌어놓기·확대 ---------- */
function bindDrop() {
  const hasFile = (e) => e.dataTransfer?.types.includes('Files');
  let off = 0;
  document.addEventListener('dragover', (e) => { if (!hasFile(e)) return; e.preventDefault(); $('sheet').classList.add('dropping'); clearTimeout(off); off = setTimeout(() => $('sheet').classList.remove('dropping'), 250); });
  document.addEventListener('drop', guard('이미지를 넣지 못했습니다.', async (e) => { // 편집기 밖에 놓아도 파일이 새로 열리지 않게 하고 노트에 넣는다
    if (!hasFile(e)) return; e.preventDefault();
    const files = ed.imagesIn(e.dataTransfer);
    if (!files.length) { toast('PNG, JPG, WEBP, GIF, BMP 이미지만 넣을 수 있습니다.'); return; }
    if (!S.open) await openNote((await create(line(), '이미지 메모')).id);
    await ed.images(files);
  }));
}
let zoom = 1, shown = null;
function setZoom(z, cx, cy) {
  const st = $('stage'), im = $('big'), q = st.getBoundingClientRect(), old = zoom;
  zoom = Math.max(0.1, Math.min(8, z));
  const x = (cx ?? q.left + q.width / 2) - q.left, y = (cy ?? q.top + q.height / 2) - q.top, sx = st.scrollLeft + x, sy = st.scrollTop + y;
  im.style.width = `${im.naturalWidth * zoom}px`; st.scrollLeft = sx * (zoom / old) - x; st.scrollTop = sy * (zoom / old) - y;
  $('zoomPct').textContent = `${Math.round(zoom * 100)}%`;
}
const fit = () => { const q = $('stage').getBoundingClientRect(), im = $('big'); setZoom(Math.min(q.width / im.naturalWidth, q.height / im.naturalHeight, 2)); };
async function view(img) {
  shown = img; media?.hide(); $('imgSize').value = ''; $('imgSize').hidden = $('review').getAttribute('aria-pressed') === 'true'; const b = $('big'); b.src = img.src; $('imgDel').hidden = $('review').getAttribute('aria-pressed') === 'true';
  try { await b.decode(); } catch (err) { fail('이미지를 열지 못했습니다.', err); return; }
  $('viewer').showModal(); fit();
}
function bindViewer() {
  const st = $('stage');
  $('zoomIn').addEventListener('click', () => setZoom(zoom * 1.3)); $('zoomOut').addEventListener('click', () => setZoom(zoom / 1.3)); $('zoomFit').addEventListener('click', fit);
  st.addEventListener('wheel', (e) => { e.preventDefault(); setZoom(zoom * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
  st.addEventListener('dblclick', (e) => { if (zoom < 0.99) setZoom(1, e.clientX, e.clientY); else if (zoom < 1.9) setZoom(2, e.clientX, e.clientY); else fit(); });
  st.addEventListener('pointerdown', (e) => {
    st.setPointerCapture(e.pointerId); st.classList.add('pan'); let x = e.clientX, y = e.clientY;
    const move = (m) => { st.scrollLeft -= m.clientX - x; st.scrollTop -= m.clientY - y; x = m.clientX; y = m.clientY; };
    const end = () => { st.classList.remove('pan'); st.removeEventListener('pointermove', move); st.removeEventListener('pointerup', end); st.removeEventListener('pointercancel', end); };
    st.addEventListener('pointermove', move); st.addEventListener('pointerup', end); st.addEventListener('pointercancel', end);
  });
  $('viewer').addEventListener('keydown', (e) => { if (e.key === '+' || e.key === '=') setZoom(zoom * 1.3); else if (e.key === '-') setZoom(zoom / 1.3); else if (e.key === '0') fit(); });
  $('viewer').addEventListener('close', () => { $('big').removeAttribute('src'); shown = null; });
  $('imgSize').addEventListener('change', (e) => { if (shown && e.target.value) { shown.style.width = e.target.value; ed.changed(); toast(`노트에서 ${e.target.value} 크기로 보입니다.`); $('viewer').close(); } });
  $('imgDel').addEventListener('click', () => {
    const before = ed.data().html, id = S.open, l = shown?.parentElement; if (!l) return;
    shown.remove(); if (!l.hasChildNodes()) l.append(document.createElement('br')); $('viewer').close(); ed.normalize(); touch();
    toast('이미지를 삭제했습니다.', '되돌리기', () => { if (S.open === id) { ed.load(before); touch(); } });
  });
  addEventListener('resize', () => { if ($('viewer').open) fit(); });
}

/* ---------- AI 세 줄 요약 ---------- */
let aiKey = '', aiBusy = false, media = null;
function placeAi() { // '세 줄 요약' 소제목 옆에 버튼을 붙인다
  const b = $('sumBar'), root = $('editor'), l = ed?.summaryHead(), end = root.lastElementChild;
  b.hidden = !S.open || root.classList.contains('empty') || !end; if (b.hidden) return;
  $('sumName').hidden = !!l; b.classList.toggle('foot', !l);
  if (!l) { b.style.left = ''; b.style.top = `${end.offsetTop + end.offsetHeight + 28}px`; return; } // 요약 칸이 없는 노트는 맨 아래에 둔다
  const r = document.createRange(); r.selectNodeContents(l);
  const q = r.getBoundingClientRect(), s = $('scroll').getBoundingClientRect();
  b.style.left = `${q.right - s.left + 8}px`; b.style.top = `${l.offsetTop + (l.offsetHeight - 24) / 2}px`;
}
function busy(on) { aiBusy = on; $('ai').disabled = $('sumUl').disabled = on; $('ai').textContent = on ? '정리 중' : 'AI 추천'; }
function putSummary(lines, msg) {
  const before = ed.data().html, id = S.open; stopReview(); ed.setSummary(lines);
  toast(msg, '되돌리기', () => { if (S.open === id) { ed.load(before); touch(); } });
}
async function summarize(only) {
  if (aiBusy || !S.open) return;
  const src = ed.source();
  if (!(only === 'pick' && AI.underlined(src).length) && src.filter((l) => l.t !== 'h').reduce((a, l) => a + l.text.length, 0) < 40) { toast('요약할 필기가 너무 짧습니다. 조금 더 적은 뒤 눌러 주세요.'); return; }
  if (only === 'pick') {
    const n = AI.countUnderlined(src), id = S.open;
    const go = (max) => putSummary(AI.pick(src, max), n ? (n > 3 ? `밑줄 친 문장 ${max ? Math.min(max, n) : n}개를 정리했습니다.` : '밑줄 친 문장을 먼저 골라 정리했습니다.') : '밑줄 친 글이 없어 표시한 줄과 핵심 문장으로 정리했습니다.');
    if (n <= 3) { go(3); return; }
    $('ulMsg').textContent = `밑줄 친 문장이 ${n}개 있습니다. 일부만 넣을 때는 ${MARKS.imp}·${MARKS.exam} 표시와 자주 나온 낱말을 기준으로 고릅니다.`; $('ulAll').textContent = `밑줄 친 내용 모두 (${n}개)`;
    document.querySelectorAll('#ulDlg [data-n]').forEach((b) => { b.onclick = () => { $('ulDlg').close(); if (S.open === id) go(Number(b.dataset.n)); }; });
    $('ulDlg').showModal(); return;
  }
  const text = src.map((l) => (l.m ? `[${MARKS[l.m]}] ` : '') + (aiKey ? AI.marked(l.raw) : l.text)).join('\n'), id = S.open;
  busy(true);
  try {
    if (!aiKey) { const st = await AI.builtinState(); if (st !== 'available') { askAi(st); return; } }
    const out = await (aiKey ? AI.gemini(text, aiKey, MARKS) : AI.builtin(text, AI.underlined(src)));
    if (S.open !== id) { toast('다른 노트로 옮겨서 요약을 넣지 않았습니다.'); return; }
    putSummary(out, 'AI 요약을 넣었습니다. 틀릴 수 있으니 필기와 비교하세요.');
  } catch (err) { console.error('[수업 메모장] 요약 실패', err); toast(err instanceof AI.AiError ? err.message : 'AI 요약에 실패했습니다. 다시 시도해 주세요.', '밑줄 우선 정리', () => summarize('pick')); }
  finally { busy(false); }
}
const NEED = '크롬 138 이상, 저장 공간 22GB 이상, 메모리 16GB 또는 그래픽 메모리 4GB 초과';
function askAi(state) {
  const no = state === 'unavailable';
  $('aiMsg').textContent = no ? `이 컴퓨터에서는 크롬 내장 AI를 쓸 수 없습니다. 필요한 사양은 ${NEED}입니다. 아래 방법으로 요약할 수 있습니다.`
    : '크롬 내장 AI를 처음 쓰려면 AI 파일을 한 번 내려받아야 합니다. 용량이 커서 와이파이에서 받는 것이 좋습니다. 필기는 밖으로 나가지 않고 이 컴퓨터에서 요약됩니다.';
  $('aiPrepare').hidden = no; $('aiErr').textContent = ''; $('aiProg').hidden = true; $('aiPrepare').disabled = false; $('aiPrepare').textContent = '내장 AI 준비하기';
  $('aiDlg').showModal();
}
async function aiStatus() {
  if (aiKey) { $('aiState').textContent = 'Gemini에 연결되어 있습니다. 요약할 때 노트의 글이 Google로 전송됩니다.'; return; }
  const s = await AI.builtinState();
  $('aiState').textContent = { available: '크롬 내장 AI를 쓸 수 있습니다. 필기는 이 컴퓨터에서만 처리됩니다.', unavailable: `이 컴퓨터에서는 크롬 내장 AI를 쓸 수 없습니다. 필요한 사양: ${NEED}.` }[s] || '크롬 내장 AI를 쓸 수 있습니다. 처음 요약할 때 AI 파일을 내려받습니다.';
}
function bindAi() {
  $('ai').addEventListener('click', () => summarize()); $('sumUl').addEventListener('click', () => summarize('pick'));
  $('aiPick').addEventListener('click', () => { $('aiDlg').close(); summarize('pick'); });
  const setup = () => { $('aiClear').hidden = !aiKey; $('aiAgree').checked = !!aiKey; $('aiKey').value = ''; aiStatus(); };
  $('openSettings').addEventListener('click', setup);
  $('aiSetup').addEventListener('click', () => { $('aiDlg').close(); setup(); $('settings').showModal(); const m = document.querySelector('.more'); m.open = true; m.scrollIntoView({ block: 'center' }); });
  $('aiPrepare').addEventListener('click', async () => {
    const b = $('aiPrepare'), p = $('aiProg'); b.disabled = true; b.textContent = '내려받는 중'; $('aiErr').textContent = ''; p.hidden = false; p.removeAttribute('value');
    try { await AI.prepare((n) => { p.value = n; }); if ($('aiDlg').open) { $('aiDlg').close(); summarize(); } else toast('AI 준비가 끝났습니다.'); }
    catch (err) { console.error('[수업 메모장] AI 준비 실패', err); $('aiErr').textContent = err instanceof AI.AiError ? err.message : '내려받지 못했습니다. 저장 공간과 인터넷을 확인해 주세요.'; b.disabled = false; b.textContent = '계속 준비하기'; p.hidden = true; }
  });
  $('aiSave').addEventListener('click', guard('키를 저장하지 못했습니다.', async () => {
    const k = $('aiKey').value.trim();
    if (!$('aiAgree').checked) { toast('안내 내용을 확인하고 체크해 주세요.'); return; }
    if (!/^[\w.-]{20,200}$/.test(k)) { toast('API 키를 다시 확인해 주세요.'); return; }
    await set({ aiKey: k }); aiKey = k; setup(); $('settings').close(); toast('Gemini를 연결했습니다.');
  }));
  $('aiClear').addEventListener('click', guard('연결을 해제하지 못했습니다.', async () => { await chrome.storage.local.remove('aiKey'); aiKey = ''; setup(); $('settings').close(); toast('Gemini 연결을 해제하고 키를 지웠습니다.'); }));
  chrome.storage.onChanged.addListener((c, a) => { if (a === 'local' && c.aiKey) aiKey = typeof c.aiKey.newValue === 'string' ? c.aiKey.newValue : ''; });
}

/* ---------- 시작 ---------- */
const params = new URLSearchParams(location.search), isTab = params.has('tab');
function bind() {
  $('openTab').hidden = isTab;
  document.querySelectorAll('nav [data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  let st = 0;
  $('search').addEventListener('input', (e) => { clearTimeout(st); st = setTimeout(() => { S.q = e.target.value.trim(); render(); }, 120); });
  $('filter').addEventListener('change', (e) => { S.filter = e.target.value; $('todoSubject').value = S.filter; render(); });
  const mf = [['', '전체'], ...Object.entries(MARKS)].map(([k, v]) => h('button', { type: 'button', 'aria-pressed': String(!k), onclick: (e) => { S.mark = k; mf.forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); render(); } }, v));
  mf.forEach((b, i) => { b.dataset.k = ['', ...Object.keys(MARKS)][i]; }); $('markFilter').append(...mf);
  Object.entries(MARKS).forEach(([k, v], i) => { const b = h('button', { class: `k-${k}`, title: `이 줄을 ${v}(으)로 표시  (Alt+${i + 1})`, 'aria-pressed': 'false', onclick: () => ed.toggle('m', k) }, v); b.dataset.m = k; $('markTools').append(b); });
  document.querySelector('.tools').addEventListener('mousedown', (e) => { if (!e.target.closest('input,label')) e.preventDefault(); });
  document.querySelectorAll('.tools [data-t]').forEach((b) => b.addEventListener('click', () => ed.toggle('t', b.dataset.t)));
  document.querySelectorAll('.tools [data-s]').forEach((b) => b.addEventListener('click', () => (b.dataset.s === 'time' ? ed.stamp() : format(b.dataset.s))));
  $('review').addEventListener('click', async () => {
    await flush(); const on = $('review').getAttribute('aria-pressed') !== 'true', ok = ed.review(on);
    $('review').setAttribute('aria-pressed', String(ok)); if (ok) toast('가려진 칸을 누르면 답이 보입니다.');
  });
  $('templates').append(...TEMPLATES.map(([t, d, html]) => h('button', { onclick: guard('노트를 만들지 못했습니다.', async () => {
    $('newMenu').open = false; const n = await create(html, t === '빈 노트' ? '' : t); await openNote(n.id); S.fresh = n.id; ed.focusEnd();
  }) }, h('b', {}, t), h('small', {}, d))));
  document.addEventListener('click', (e) => document.querySelectorAll('details.menu[open]').forEach((m) => { if (!m.contains(e.target) && !(m.id === 'emojiMenu' && S.favPick && e.composedPath().includes($('favs'))) && !(m.id === 'ruleMenu' && e.target === ruleEl)) m.open = false; }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('details.menu[open]').forEach((m) => { m.open = false; m.firstElementChild.focus(); }); });
  for (const b of document.querySelectorAll('[data-act]')) b.addEventListener('click', guard('처리하지 못했습니다.', async () => { $('noteMenu').open = false; await ACT[b.dataset.act](); }));
  $('back').addEventListener('click', guard('저장하지 못했습니다.', () => closeNote()));
  $('title').addEventListener('input', touch); $('noteSubject').addEventListener('change', touch); $('noteDate').addEventListener('change', touch);
  $('title').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ed.focusEnd(); } });
  $('openTab').addEventListener('click', guard('열지 못했습니다.', async () => { await flush(); await chrome.tabs.create({ url: chrome.runtime.getURL(`app.html?tab=1${S.open ? `&note=${encodeURIComponent(S.open)}` : ''}`) }); }));
  $('openSettings').addEventListener('click', () => $('settings').showModal());
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
  document.querySelectorAll('dialog').forEach((d) => d.addEventListener('mousedown', (e) => { if (e.target === d && d.id === 'settings') d.close(); }));
  $('addSubject').addEventListener('click', () => editSubject()); $('addSlot').addEventListener('click', () => $('subSlots').append(slotRow()));
  $('subjectForm').addEventListener('submit', guard('과목을 저장하지 못했습니다.', submitSubject));
  $('delSubject').addEventListener('click', guard('과목을 삭제하지 못했습니다.', async () => {
    const i = db.subjects.findIndex((x) => x.id === editing.id), s = db.subjects[i];
    db.subjects = db.subjects.filter((x) => x.id !== s.id); await saveSubjects(); $('subjectDlg').close(); $('settings').close(); refresh();
    toast('과목을 삭제했습니다. 노트는 남아 있습니다.', '되돌리기', guard('되돌리지 못했습니다.', async () => { db.subjects.splice(i, 0, s); await saveSubjects(); refresh(); if (S.open) fillSubjects($('noteSubject'), db.notes.get(S.open)?.subjectId, '과목 없음'); }));
  }));
  for (const k of ['theme', 'size']) $(k).addEventListener('change', guard('설정을 저장하지 못했습니다.', async (e) => { db.prefs[k] = e.target.value; refresh(); await savePrefs(); }));
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', refresh);
  $('backup').addEventListener('click', guard('백업하지 못했습니다.', async () => { await flush(); download(`수업메모장 백업 ${ymd()}.json`, JSON.stringify({ app: 'class-notepad', version: 1, notes: [...db.notes.values()], subjects: db.subjects, todos: db.todos, routines: db.routines, daily: db.daily, marks: db.prefs.marks }), 'application/json'); }));
  $('restore').addEventListener('click', () => $('restoreFile').click());
  $('restoreFile').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) { try { await restore(f); } catch (err) { console.error('[수업 메모장] 복원 실패', err); toast('파일을 읽지 못했습니다. 백업 파일이 맞는지 확인하세요.'); } } e.target.value = ''; });
  $('todoForm').addEventListener('submit', guard('저장하지 못했습니다.', async (e) => {
    e.preventDefault(); const text = $('todoText').value.trim(); if (!text) return;
    db.todos.push({ id: uid(), text, subjectId: $('todoSubject').value, due: $('todoDue').value, done: false, created: Date.now() });
    $('todoText').value = ''; $('todoDue').value = ''; render(); await saveTodos(); $('todoText').focus();
  }));
  bindTools(); bindRule(); bindBg(); media = bindMedia($('editor'), $('scroll'), { changed: () => { ed.normalize(); ed.changed(); } }); bindDaily(); bindGcal(); bindMarks(); bindViewer(); bindAi(); bindDrop();
  watch(({ ids, clip, touched }) => {
    if (S.open && ids.includes(S.open)) {
      const n = db.notes.get(S.open);
      if (!n) { S.open = null; S.dirty = false; $('sheet').hidden = true; document.body.classList.remove('editing'); }
      else if (!S.dirty) { S.fresh = null; stopReview(); paint(n); }
    }
    if (touched) refresh();
    if (clip && !document.hidden) takeClips();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); takeClips(); syncGcal(); } });
  setInterval(() => { if (document.hidden) return; drawDaily(); syncGcal(); if (S.view === 'notes') render(); }, 60000); // 시간표·날짜 갱신
}
async function start() {
  try {
    const all = await load();
    aiKey = typeof all.aiKey === 'string' ? all.aiKey : '';
    takeGcal(all.gcal); gdone = Array.isArray(all.gdone) ? all.gdone.filter((x) => typeof x === 'string') : [];
    bind(); refresh(); document.fonts.ready.then(() => { applyMarks(); placeAi(); });
    if (!all.seeded) {
      const n = await create(line('한 줄씩 표시하기', 'h') + line('시험에 나온다고 한 줄은 이렇게 시험으로 표시합니다.', '', 'exam') + line('이해가 안 되면 질문으로 표시했다가 수업 뒤에 물어보세요.', '', 'ask') + line('표시한 줄은 모아보기에서 한꺼번에 볼 수 있습니다.', '', 'imp')
        + line('외우기', 'h') + `<div>외울 낱말을 <span style="background-color: rgb(255, 233, 138)">형광펜</span>으로 칠하고 <span style="background-color: rgb(255, 233, 138)">가리기 복습</span>을 눌러 보세요.</div>`
        + line('빠르게 쓰기', 'h') + line('- 를 쓰고 띄어 쓰면 목록', 'b') + line('[] 를 쓰고 띄어 쓰면 체크리스트', 'c') + line('# 을 쓰고 띄어 쓰면 소제목', 'b') + line('화면을 캡처해서 Ctrl+V로 붙여넣기', 'b') + line('웹에서 글을 드래그하고 오른쪽 클릭하면 노트에 담기', 'b'), '사용 방법', '');
      await set({ seeded: true }); db.notes.set(n.id, n); render();
    }
    const want = params.get('note') || (!isTab && all.last?.day === ymd() && all.last.id);
    if (want && db.notes.has(want)) await openNote(want);
    if (params.has('print') && S.open) { history.replaceState(null, '', 'app.html?tab=1'); await document.fonts.ready; setTimeout(printNow, 150); }
    await takeClips();
  } catch (err) {
    console.error('[수업 메모장] 시작 실패', err);
    $('list').replaceChildren(blank('노트를 불러오지 못했습니다', '메모장을 닫았다가 다시 열어 주세요.'));
  }
}
start();
