// 구글 캘린더: 비공개 iCal 주소로 일정을 읽고(읽기 전용), 등록은 구글의 일정 만들기 화면을 연다
import ICAL from '../vendor/ical.min.js';
import { ymd, hm, dueOn } from './store.js';

export class CalError extends Error {}
export const isCalUrl = (s) => /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^\s/?#]+\/(private-[\w]+|public)\/basic\.ics$/.test(s);
const MAX = 30 * 1024 * 1024, DAY = 864e5, HORIZON = 8;

export async function fetchEvents(url) {
  let r;
  try { r = await fetch(url, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(25000) }); }
  catch (err) { throw new CalError(err.name === 'TimeoutError' ? '구글 캘린더 응답이 늦습니다. 잠시 뒤 다시 시도해 주세요.' : '구글 캘린더에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.'); }
  if ([403, 404, 410].includes(r.status)) throw new CalError('캘린더 주소가 맞지 않거나 바뀌었습니다. 주소를 다시 복사해 주세요.');
  if (!r.ok) throw new CalError('구글 캘린더가 응답하지 않습니다. 잠시 뒤 다시 시도해 주세요.');
  const text = await r.text();
  if (text.length > MAX) throw new CalError('캘린더가 너무 커서 읽을 수 없습니다.');
  if (!/^\s*BEGIN:VCALENDAR/.test(text)) throw new CalError('캘린더 내용을 읽지 못했습니다. 주소를 다시 확인해 주세요.');
  return expand(text);
}
/** 오래된 단발 일정은 해석 전에 걸러 몇 년 치 캘린더도 빠르게 처리한다. */
export function expand(text, now = new Date()) {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate()), to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + HORIZON);
  const lo = ymd(new Date(+from - 45 * DAY)).replaceAll('-', ''), hi = ymd(new Date(+to + DAY)).replaceAll('-', '');
  const slim = text.replace(/BEGIN:VEVENT\r?\n[\s\S]*?END:VEVENT\r?\n?/g, (b) => {
    if (/^(RRULE|RDATE|RECURRENCE-ID)/m.test(b)) return b;
    const d = /^DTSTART[^:\r\n]*:(\d{8})/m.exec(b)?.[1];
    return d && d >= lo && d <= hi ? b : '';
  });
  let root;
  try { root = new ICAL.Component(ICAL.parse(slim)); } catch (err) { console.error('[수업 메모장] 캘린더 해석 실패', err); throw new CalError('캘린더 내용을 해석하지 못했습니다.'); }
  root.getAllSubcomponents('vtimezone').forEach((z) => ICAL.TimezoneService.register(z));
  const main = [], moved = new Map(), out = [];
  for (const c of root.getAllSubcomponents('vevent')) {
    const uid = c.getFirstPropertyValue('uid');
    if (c.hasProperty('recurrence-id')) moved.set(uid, [...(moved.get(uid) || []), c]); else main.push(c);
  }
  const add = (item, s, e, key) => {
    if (item.component.getFirstPropertyValue('status') === 'CANCELLED') return;
    const a = s.toJSDate(), b = e ? e.toJSDate() : a;
    if (a >= to || (b > a ? b <= from : b < from)) return;
    out.push({ id: `${item.uid}|${key}`.slice(0, 300), title: String(item.summary || '제목 없는 일정').slice(0, 200), start: +a, end: +b, all: s.isDate });
  };
  for (const c of main) {
    try {
      const ev = new ICAL.Event(c, { exceptions: moved.get(c.getFirstPropertyValue('uid')) || [] });
      moved.delete(ev.uid);
      if (!ev.isRecurring()) { add(ev, ev.startDate, ev.endDate, ev.startDate.toString()); continue; }
      const it = ev.iterator();
      for (let t, i = 0; i < 30000 && (t = it.next()); i++) { // 한 해 이상 매일 반복도 안전하게 끝난다
        const js = t.toJSDate(); if (+js > +to + 31 * DAY) break;
        if (+js < +from - 45 * DAY) continue;
        const d = ev.getOccurrenceDetails(t); add(d.item, d.startDate, d.endDate, t.toString());
      }
    } catch (err) { console.warn('[수업 메모장] 해석하지 못한 일정을 건너뜀', err); }
  }
  for (const l of moved.values()) for (const c of l) { try { const ev = new ICAL.Event(c); add(ev, ev.startDate, ev.endDate, String(ev.recurrenceId)); } catch (err) { console.warn('[수업 메모장] 일정을 건너뜀', err); } }
  return out.sort((a, b) => b.all - a.all || a.start - b.start).slice(0, 500);
}
export const cleanEvents = (a) => (Array.isArray(a) ? a : []).filter((e) => e && typeof e.id === 'string' && typeof e.title === 'string' && Number.isFinite(e.start) && Number.isFinite(e.end));
/** 오늘부터 days일 동안의 일정을 날짜별로 나눈다. 여러 날 일정은 날마다 나온다. */
export function byDay(events, days) {
  const out = [], n = new Date();
  for (let i = 0; i < days; i++) {
    const a = new Date(n.getFullYear(), n.getMonth(), n.getDate() + i), b = new Date(n.getFullYear(), n.getMonth(), n.getDate() + i + 1);
    const list = events.filter((e) => e.start < +b && (e.end > e.start ? e.end > +a : e.start >= +a));
    if (list.length || !i) out.push({ date: ymd(a), list });
  }
  return out;
}
export const timeOf = (e, date) => (e.all ? '종일' : ymd(new Date(e.start)) < date ? '계속' : hm(new Date(e.start)));
/** 루틴을 구글 일정 만들기 화면으로 넘긴다(저장은 사용자가 구글에서 직접). */
export function addUrl(text, rep) {
  const d = new Date(); for (let i = 0; i < 7 && !dueOn(rep, d); i++) d.setDate(d.getDate() + 1);
  const next = new Date(d); next.setDate(d.getDate() + 1);
  const f = (x) => ymd(x).replaceAll('-', ''), rule = { day: 'FREQ=DAILY', week: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', end: 'FREQ=WEEKLY;BYDAY=SA,SU' }[rep];
  const q = new URLSearchParams({ action: 'TEMPLATE', text, dates: `${f(d)}/${f(next)}` }); if (rule) q.set('recur', `RRULE:${rule}`);
  return `https://calendar.google.com/calendar/render?${q}`;
}
export const dayUrl = (date) => `https://calendar.google.com/calendar/r/day/${date.split('-').map(Number).join('/')}`;
