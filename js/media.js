// 노트 안 이미지: 끌어서 위치 옮기기, 모서리를 끌어 크기 바꾸기
export function bindMedia(root, scroll, { changed }) {
  const box = document.getElementById('imgBox'), mark = document.getElementById('dropLine'), tag = box.querySelector('span');
  let cur = null, busy = false, skipClick = false;
  const editable = () => root.contentEditable !== 'false';
  const isPic = (l) => l && !l.textContent && l.querySelector('img');
  const lineOf = (n) => { while (n && n.parentNode !== root) n = n.parentNode; return n; };
  const put = (el, x, y, w, h) => { const s = scroll.getBoundingClientRect(); Object.assign(el.style, { left: `${x - s.left}px`, top: `${y - s.top + scroll.scrollTop}px`, width: `${w}px`, height: `${h}px` }); };
  const hide = () => { if (!busy) { box.hidden = true; cur = null; } };
  function place() {
    if (!cur || !root.contains(cur) || !editable()) { hide(); return; }
    const q = cur.getBoundingClientRect(); put(box, q.left, q.top, q.width, q.height); box.hidden = false;
  }
  scroll.addEventListener('pointerover', (e) => {
    if (busy || box.contains(e.target)) return;
    if (e.target.nodeName === 'IMG' && root.contains(e.target) && editable()) { cur = e.target; tag.textContent = ''; place(); } else hide();
  });
  scroll.addEventListener('pointerleave', hide);
  // 공통: 끌기 시작부터 끝까지 창에서 이벤트를 받고, 끝나면 모두 해제한다
  function track(e, move, done) {
    const end = (m) => {
      if (m.type === 'keydown' && m.key !== 'Escape') return;
      removeEventListener('pointermove', move); for (const t of ['pointerup', 'pointercancel', 'keydown', 'blur']) removeEventListener(t, end);
      done(m.type === 'pointerup');
    };
    addEventListener('pointermove', move); for (const t of ['pointerup', 'pointercancel', 'keydown', 'blur']) addEventListener(t, end);
  }

  box.querySelectorAll('i').forEach((g) => {
    g.addEventListener('pointerdown', (e) => {
      if (e.button || !cur) return;
      e.preventDefault(); busy = true;
      const im = cur, l = lineOf(im), old = im.style.width, full = l.clientWidth - parseFloat(getComputedStyle(l).paddingLeft), w0 = im.getBoundingClientRect().width, x0 = e.clientX;
      const dir = (g.className === 'l' ? -1 : 1) * (l.dataset.a === 'c' ? 2 : 1);
      track(e, (m) => {
        const pct = Math.round(Math.max(10, Math.min(100, ((w0 + (m.clientX - x0) * dir) / full) * 100)));
        im.style.width = `${pct}%`; tag.textContent = `${pct}%`; place();
      }, (ok) => { busy = false; if (!ok) im.style.width = old; tag.textContent = ''; place(); if (ok && im.style.width !== old) changed(); });
    });
    g.addEventListener('dblclick', () => { if (cur) { cur.style.width = ''; place(); changed(); } });
  });

  root.addEventListener('dragstart', (e) => { if (e.target.nodeName === 'IMG') e.preventDefault(); });
  root.addEventListener('click', (e) => { if (skipClick) { skipClick = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  root.addEventListener('pointerdown', (e) => {
    if (e.button || e.target.nodeName !== 'IMG' || !editable()) return;
    skipClick = false;
    const im = e.target, from = lineOf(im), x0 = e.clientX, y0 = e.clientY;
    let ghost = null, to = null, px = x0, py = y0, raf = 0;
    const aim = () => {
      const r = root.getBoundingClientRect(), ls = [...root.children], cs = getComputedStyle(root), L = r.left + parseFloat(cs.paddingLeft), W = r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      let l = ls.find((x) => py < x.getBoundingClientRect().bottom) || ls.at(-1);
      const q = l.getBoundingClientRect(), pics = isPic(l) ? [...l.querySelectorAll('img')].filter((x) => x !== im) : [];
      const near = pics.find((x) => { const b = x.getBoundingClientRect(); return px >= b.left && px <= b.right && py >= b.top && py <= b.bottom; });
      if (near) { // 다른 이미지 위: 왼쪽이나 오른쪽에 나란히
        const b = near.getBoundingClientRect(), right = px > b.left + b.width / 2;
        to = { near, right }; put(mark, right ? b.right - 2 : b.left - 2, b.top, 4, b.height);
      } else {
        const after = py > q.top + q.height / 2, a = px < L + W / 3 ? '' : px > L + (W * 2) / 3 ? 'r' : 'c';
        to = { l, after, a }; put(mark, L + (a === 'r' ? (W * 2) / 3 : a === 'c' ? W / 3 : 0), (after ? q.bottom : q.top) - 2, W / 3, 4);
      }
      mark.hidden = false;
    };
    const auto = () => { // 위아래 끝으로 끌면 자동으로 스크롤
      const s = scroll.getBoundingClientRect(), d = py < s.top + 36 ? -9 : py > s.bottom - 36 ? 9 : 0;
      if (d) { scroll.scrollTop += d; aim(); }
      raf = requestAnimationFrame(auto);
    };
    track(e, (m) => {
      px = m.clientX; py = m.clientY;
      if (!ghost) {
        if (Math.hypot(px - x0, py - y0) < 7) return;
        busy = true; box.hidden = true; getSelection().removeAllRanges();
        ghost = im.cloneNode(); ghost.className = 'ghost'; ghost.removeAttribute('style'); document.body.append(ghost); im.classList.add('lifting'); root.classList.add('dragging'); raf = requestAnimationFrame(auto);
      }
      ghost.style.transform = `translate(${px + 10}px,${py + 10}px)`; aim();
    }, (ok) => {
      if (!ghost) return;
      cancelAnimationFrame(raf); ghost.remove(); im.removeAttribute('class'); root.classList.remove('dragging'); mark.hidden = true; busy = false; cur = null;
      skipClick = true; setTimeout(() => { skipClick = false; }, 50);
      if (!ok || !to || !root.contains(im)) return;
      if (to.near) {
        to.near[to.right ? 'after' : 'before'](im);
        const all = [...to.near.parentElement.querySelectorAll('img')], w = Math.floor(98 / all.length); // 나란히 들어가도록 폭을 맞춘다
        all.forEach((x) => { if (!(parseFloat(x.style.width) <= w)) x.style.width = `${w}%`; });
      } else if (to.l === from && isPic(from) && from.querySelectorAll('img').length === 1) { if (to.a) from.dataset.a = to.a; else delete from.dataset.a; }
      else { const d = document.createElement('div'); if (to.a) d.dataset.a = to.a; d.append(im); to.l[to.after ? 'after' : 'before'](d); }
      if (from.isConnected && !from.textContent && !from.querySelector('img')) from.remove();
      changed();
    });
  });
  return { hide };
}
