import './style.css';
import { sb } from './supabase.js';
import { h, setMeta } from './dom.js';
import { IZ_PALETTE, HEX, FALLBACK_REVEAL_AT, FALLBACK_CLOSE_AT } from './config.js';
import { saveResultImage } from './share-image.js';
import { startRolling } from './rolling.js';
import { openDrawer, getSkin, applySkin } from './drawer.js';
import { viewAdmin, adminBadgeCount } from './admin.js';
import { viewFriends, noticeBlock } from './friends.js';

const app = document.getElementById('app');
const timers = new Set();
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ */
/* 라우팅                                                              */
/* ------------------------------------------------------------------ */
// /             홈 (우체통 만들기 · 내 우체통)
// /to/:slug     DEAR LETTER (친구가 편지 + IZ PALETTE 보내기)
// /moments      IZ MOMENTS (1월 1일부터, 만든 사람만)
// /friends      IZ FRIENDS (친구·그룹·선물)
// /add/:code    친구 신청 링크
// /admin        관리자 패널 (⚙️)
export function route() {
  for (const t of timers) clearInterval(t);
  timers.clear();
  const path = location.pathname.replace(/\/+$/, '') || '/';
  let m;
  if (path === '/') return viewHome();
  if ((m = path.match(/^\/to\/([A-Za-z0-9]{4,32})$/))) return viewLetter(m[1]);
  if (path === '/moments') return viewMoments();
  if (path === '/friends') return viewFriends();
  if ((m = path.match(/^\/add\/([A-Za-z0-9]{4,12})$/))) return viewFriends({ addCode: m[1] });
  // 그룹 기능은 없어짐 → 예전 그룹 링크는 친구 화면으로
  if (/^\/(join|g)\//.test(path)) return nav('/friends', { replace: true });
  if (path === '/admin') return viewAdmin();
  return viewNotFound();
}

export function nav(url, { replace = false } = {}) {
  history[replace ? 'replaceState' : 'pushState'](null, '', url);
  route();
  window.scrollTo(0, 0);
}

addEventListener('popstate', route);
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  nav(a.getAttribute('href'));
});

/* ------------------------------------------------------------------ */
/* 공통 UI                                                             */
/* ------------------------------------------------------------------ */
export function render(...content) {
  const path = location.pathname;
  const adminBtn = h('a', { href: '/admin', 'data-link': true, class: `icon-btn ${path === '/admin' ? 'on' : ''}`, 'aria-label': '관리자 설정' }, '⚙️');
  // 관리자로 로그인한 탭이면 확인 안 한 욕설 알림이 있을 때 빨간 점
  adminBadgeCount().then((n) => { if (n > 0) { adminBtn.append(h('span', { class: 'badge' }, n > 99 ? '99+' : String(n))); adminBtn.setAttribute('aria-label', `관리자 설정, 욕설 알림 ${n}개`); } });
  app.replaceChildren(
    h('header', { class: 'top' },
      h('button', { type: 'button', class: 'icon-btn menu-btn', 'aria-label': '메뉴 열기 (스킨·이름 바꾸기)', onclick: openDrawer }, h('span', { 'aria-hidden': 'true' }, '☰')),
      h('a', { href: '/', 'data-link': true, class: 'logo', 'aria-label': 'DEAR IZ 홈' },
        h('span', { class: 'gift', 'aria-hidden': 'true' }, '🎁'), ' DEAR IZ'),
      adminBtn),
    h('main', { class: 'page' }, ...content),
    h('footer', { class: 'foot' }, 'DEAR IZ · 12월의 마지막 편지'),
  );
}

export const loading = () => render(h('div', { class: 'loading', role: 'status' }, h('span', { class: 'gift bounce' }, '🎁'), '불러오는 중…'));

export function errorView(err, retry) {
  console.error(err);
  render(
    h('section', { class: 'card center' },
      h('p', { class: 'big-emoji' }, '🥲'),
      h('h2', null, '잠깐 문제가 생겼어요'),
      h('p', { class: 'muted' }, friendlyError(err)),
      retry && h('button', { class: 'btn', onclick: retry }, '다시 시도'),
    ),
  );
}

export function friendlyError(err) {
  const msg = String(err?.message || err || '');
  if (/anonymous/i.test(msg)) return 'Supabase에서 익명 로그인(Anonymous sign-ins)이 꺼져 있어요. 관리자에게 알려주세요.';
  if (/fetch|network/i.test(msg)) return '인터넷 연결을 확인하고 다시 시도해 주세요.';
  return '잠시 후 다시 시도해 주세요.';
}

export function toast(text) {
  const t = h('div', { class: 'toast', role: 'status' }, text);
  document.body.append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2200);
}

export function every(ms, fn) {
  const id = setInterval(fn, ms);
  timers.add(id);
  return id;
}

/** D-day 카운트다운. 0이 되면 onDone 한 번 호출 */
function countdown(revealAt, onDone) {
  const target = new Date(revealAt).getTime();
  const cells = ['일', '시간', '분', '초'].map((label) => {
    const num = h('b', null, '00');
    return { num, el: h('div', { class: 'cd-cell' }, num, h('span', null, label)) };
  });
  const el = h('div', { class: 'countdown', role: 'timer', 'aria-label': '공개까지 남은 시간' }, cells.map((c) => c.el));
  let done = false;
  const tick = () => {
    const left = Math.max(0, target - Date.now());
    const s = Math.floor(left / 1000);
    const parts = [Math.floor(s / 86400), Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60];
    parts.forEach((v, i) => { cells[i].num.textContent = String(v).padStart(2, '0'); });
    if (left === 0 && !done) { done = true; onDone?.(); }
  };
  tick();
  every(1000, tick);
  return el;
}

function isRevealed(revealAt) {
  return Date.now() >= new Date(revealAt).getTime();
}

// 사이트 상태: 우체통·편지 수와 한도, 공개(1/1 0시)·닫힘(1/7 0시) 시각
async function getStatus() {
  const { data, error } = await sb.rpc('site_status');
  const s = !error && data?.[0];
  return s || { mailbox_count: 0, mailbox_limit: 200, letter_count: 0, letter_limit: 1000, reveal_at: FALLBACK_REVEAL_AT, close_at: FALLBACK_CLOSE_AT };
}
const isClosed = (closeAt) => !!closeAt && Date.now() >= new Date(closeAt).getTime();
const mailboxFull = (s) => Number(s.mailbox_count) >= Number(s.mailbox_limit);
const lettersFull = (s) => Number(s.letter_count) >= Number(s.letter_limit);
// 한국 시간으로 "1월 7일 0시"
const kst = (iso) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.month}월 ${p.day}일 ${Number(p.hour)}시`;
};

/** 1월 7일 0시가 지난 뒤 */
function viewClosed() {
  setMeta('올해의 DEAR IZ가 끝났어요');
  render(
    h('section', { class: 'hero' },
      h('div', { class: 'hero-gift', 'aria-hidden': 'true' }, '🎁'),
      h('h1', { class: 'brand' }, 'DEAR IZ'),
      h('p', { class: 'lead' }, '올해의 DEAR IZ가 끝났어요.', h('br'), '함께해 줘서 고마워요. 내년 12월에 다시 만나요.')),
    noticeBlock(),
  );
}

/** 편지가 1000통이 차서 더 못 쓸 때 */
function viewLettersFull(box, limit) {
  setMeta('편지함이 가득 찼어요');
  render(
    h('section', { class: 'card center' },
      h('p', { class: 'big-emoji' }, '📮'),
      h('h1', { class: 'owner' }, '편지함이 가득 찼어요'),
      h('p', { class: 'muted' }, `올해 DEAR IZ에 편지가 ${limit}통 모여서 더 이상 보낼 수 없어요.`, h('br'), `${box.title}의 우체통은 1월 1일 0시에 열려요.`),
      countdown(box.reveal_at),
      h('a', { class: 'btn primary', href: '/', 'data-link': true, style: { marginTop: '16px' } }, 'DEAR IZ 홈으로')),
  );
}

async function getMailbox(slug) {
  const { data, error } = await sb.rpc('get_mailbox', { p_slug: slug });
  if (error) throw error;
  return data?.[0] || null;
}

export async function getMyBox() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  const { data, error } = await sb.from('mailboxes').select('id,slug,title').maybeSingle();
  if (error) throw error;
  return data;
}

const shareUrl = (slug) => `${location.origin}/to/${slug}`;

/* 한 브라우저당 우체통 하나에 편지 한 통 ------------------------------ */
// 브라우저마다 무작위 기기 ID를 하나 만들어 편지와 함께 보냄.
// DB에 (mailbox_id, device_id) 유일 제약이 있어서 같은 브라우저로는 두 번 못 보냄.
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 저장 불가 브라우저 */ } },
};
function deviceId() {
  let id = store.get('dear-iz:device');
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID()
      : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
    store.set('dear-iz:device', id);
  }
  return id;
}
const sentKey = (slug) => `dear-iz:sent:${slug}`;
function getSent(slug) { try { return JSON.parse(store.get(sentKey(slug))); } catch { return null; } }
function markSent(slug, color) { store.set(sentKey(slug), JSON.stringify({ color, at: Date.now() })); }

function isInAppBrowser() {
  return /KAKAOTALK|Instagram|FBAN|FBAV|NAVER|Line\//i.test(navigator.userAgent);
}

function openExternal() {
  const url = location.href;
  if (/KAKAOTALK/i.test(navigator.userAgent)) {
    location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(url);
  } else {
    navigator.clipboard?.writeText(url);
    toast('주소를 복사했어요. Safari나 Chrome에 붙여 넣어 주세요.');
  }
}

function friendsCta() {
  return h('a', { class: 'cta card', href: '/friends', 'data-link': true },
    h('span', { class: 'cta-emoji', 'aria-hidden': 'true' }, '👥'),
    h('span', null, h('b', null, 'IZ FRIENDS'), h('span', null, '친구 신청하고 친구 우체통에 바로 편지 쓰기')),
    h('span', { class: 'cta-arrow', 'aria-hidden': 'true' }, '→'));
}

/* ------------------------------------------------------------------ */
/* 홈: 우체통 만들기 / 내 우체통                                        */
/* ------------------------------------------------------------------ */
async function viewHome() {
  setMeta();
  loading();
  try {
    const box = await getMyBox();
    if (box) return viewMyBox(box);
    viewCreate(await getStatus());
  } catch (err) {
    errorView(err, viewHome);
  }
}

function viewCreate(status) {
  const revealAt = status.reveal_at;
  const notices = noticeBlock();
  if (isClosed(status.close_at)) return viewClosed();
  if (mailboxFull(status)) {
    return render(
      h('section', { class: 'hero' },
        h('div', { class: 'hero-gift', 'aria-hidden': 'true' }, '🎁'),
        h('h1', { class: 'brand' }, 'DEAR IZ'),
        h('p', { class: 'lead' }, `우체통 ${status.mailbox_limit}개가 모두 만들어졌어요.`, h('br'), '새 우체통은 더 만들 수 없어요.')),
      notices,
      h('section', { class: 'card center' },
        h('p', { class: 'muted' }, '친구에게 받은 우체통 링크로는 지금도 편지를 보낼 수 있어요.')),
      friendsCta(),
    );
  }
  if (isRevealed(revealAt)) {
    return render(
      h('section', { class: 'hero' },
        h('div', { class: 'hero-gift' }, '🎁'),
        h('h1', { class: 'brand' }, 'DEAR IZ'),
        h('p', { class: 'lead' }, '올해의 우체통은 모두 열렸어요.', h('br'), '이 브라우저로 우체통을 만들었다면 새로고침해 주세요.')),
    );
  }

  const input = h('input', {
    id: 'owner-name', name: 'name', maxlength: '30', required: true, autocomplete: 'nickname',
    placeholder: '예: 민지', enterkeyhint: 'done',
  });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, '내 우체통 만들기');
  const form = h('form', { class: 'card', onsubmit: onCreate },
    h('label', { for: 'owner-name', class: 'label' }, '친구들이 부를 내 이름'),
    input,
    btn,
    h('p', { class: 'note' },
      '🔒 로그인 없이 만들어요. 대신 ', h('b', null, '지금 이 브라우저에서만'),
      ' 내 우체통과 IZ MOMENTS를 열 수 있어요. 시크릿 창, 다른 기기에서는 열 수 없어요.'),
  );

  async function onCreate(e) {
    e.preventDefault();
    const title = input.value.trim();
    if (!title) return input.focus();
    btn.disabled = true;
    btn.textContent = '우체통 만드는 중…';
    try {
      let { data: { session } } = await sb.auth.getSession();
      if (!session) {
        const { error } = await sb.auth.signInAnonymously();
        if (error) throw error;
      }
      const { data, error } = await sb.from('mailboxes').insert({ title }).select('id,slug,title').single();
      if (error) {
        if (error.code === '23505') return viewHome(); // 이미 이 브라우저에 우체통이 있음
        if (/mailbox_limit/.test(error.message)) { toast('우체통이 모두 만들어져서 더 만들 수 없어요'); return viewHome(); }
        throw error;
      }
      viewMyBox(data, { fresh: true });
    } catch (err) {
      btn.disabled = false;
      btn.textContent = '내 우체통 만들기';
      toast(friendlyError(err));
      console.error(err);
    }
  }

  render(
    h('section', { class: 'hero' },
      h('div', { class: 'hero-gift', 'aria-hidden': 'true' }, '🎁'),
      h('h1', { class: 'brand' }, 'DEAR IZ'),
      h('p', { class: 'lead' }, '친구들이 보낸 편지와 색이 모여', h('br'), h('b', null, '12월 31일 자정'), ', 나만의 색이 돼요.'),
      h('div', { class: 'swatch-row', 'aria-hidden': 'true' }, IZ_PALETTE.map((c, i) => h('i', { style: { background: c.hex, animationDelay: `${i * 60}ms` } }))),
    ),
    isInAppBrowser() && h('div', { class: 'warn' },
      h('p', null, '앱 안의 브라우저에서는 나중에 우체통을 못 열 수도 있어요. Safari나 Chrome에서 만들어 주세요.'),
      h('button', { class: 'btn small', type: 'button', onclick: openExternal }, '다른 브라우저로 열기')),
    notices,
    form,
    friendsCta(),
    h('ol', { class: 'steps' },
      h('li', null, h('b', null, '우체통 만들기'), h('span', null, '이름만 쓰면 끝')),
      h('li', null, h('b', null, 'DEAR LETTER'), h('span', null, '친구들이 편지와 색을 보내요')),
      h('li', null, h('b', null, 'IZ PALETTE'), h('span', null, '12가지 색 중 하나를 골라요')),
      h('li', null, h('b', null, 'IZ MOMENTS'), h('span', null, '1월 1일 0시, 편지와 나의 색이 열려요')),
    ),
  );
}

async function viewMyBox(box, { fresh = false } = {}) {
  setMeta('내 우체통');
  let info;
  try {
    info = await getMailbox(box.slug);
  } catch (err) {
    return errorView(err, () => viewMyBox(box));
  }
  const revealAt = info?.reveal_at || FALLBACK_REVEAL_AT;
  if (isClosed(info?.close_at)) return viewClosed();
  if (isRevealed(revealAt)) return nav('/moments', { replace: true });

  const url = shareUrl(box.slug);
  const count = h('b', null, String(info?.letter_count ?? 0));

  const refresh = async () => {
    try {
      const i = await getMailbox(box.slug);
      if (i) count.textContent = String(i.letter_count);
    } catch { /* 다음 주기에 다시 */ }
  };
  every(30000, refresh);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refresh(), { once: true });

  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast('링크를 복사했어요'); }
    catch { linkInput.select(); toast('링크를 길게 눌러 복사해 주세요'); }
  };
  const share = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: `Dear ${box.title} · DEAR IZ`, text: `${box.title}에게 편지와 색을 보내주세요 🎁`, url }); }
      catch { /* 사용자가 닫음 */ }
    } else copy();
  };
  const linkInput = h('input', { class: 'link', value: url, readonly: true, 'aria-label': '내 우체통 링크', onfocus: (e) => e.target.select() });

  render(
    fresh && h('p', { class: 'pill center-block' }, '🎉 우체통이 만들어졌어요'),
    noticeBlock(),
    h('section', { class: 'mailbox card center' },
      h('p', { class: 'eyebrow' }, 'TO.'),
      h('h1', { class: 'owner' }, box.title),
      h('div', { class: 'box-art', 'aria-hidden': 'true' }, h('span', { class: 'gift big' }, '🎁')),
      h('p', { class: 'count' }, count, '통의 편지가 도착했어요'),
      h('p', { class: 'muted small' }, '어떤 색이 왔는지는 1월 1일 0시까지 비밀이에요'),
      countdown(revealAt, () => nav('/moments', { replace: true })),
    ),
    h('section', { class: 'card' },
      h('p', { class: 'label' }, '친구에게 이 링크를 보내주세요'),
      linkInput,
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: copy }, '링크 복사'),
        h('button', { class: 'btn primary', onclick: share }, '공유하기')),
    ),
    friendsCta(),
    h('div', { class: 'warn' },
      h('p', null, h('b', null, '꼭 기억해 주세요. '),
        '1월 1일에 ', h('b', null, '지금 이 브라우저'), '로 DEAR IZ에 다시 들어와야 IZ MOMENTS를 열 수 있어요. 방문 기록이나 사이트 데이터를 지우면 열 수 없어요.')),
  );
}

/* ------------------------------------------------------------------ */
/* DEAR LETTER                                                         */
/* ------------------------------------------------------------------ */
async function viewLetter(slug) {
  loading();
  let box, status;
  try {
    [box, status] = await Promise.all([getMailbox(slug), getStatus()]);
  } catch (err) {
    return errorView(err, () => viewLetter(slug));
  }
  if (!box) return viewNotFound('우체통을 찾을 수 없어요', '링크가 정확한지 확인해 주세요.');
  setMeta(`Dear ${box.title}`);

  if (isClosed(box.close_at)) return viewClosed();
  if (isRevealed(box.reveal_at)) {
    return render(
      h('section', { class: 'card center' },
        h('p', { class: 'big-emoji' }, '📬'),
        h('h1', { class: 'owner' }, `${box.title}의 우체통이 열렸어요`),
        h('p', { class: 'muted' }, '올해의 DEAR LETTER는 마감됐어요. 내년 12월에 다시 만나요.'),
        h('a', { class: 'btn primary', href: '/', 'data-link': true }, 'DEAR IZ 홈으로')),
    );
  }

  const already = getSent(slug);
  if (already) return viewSent(box, slug, already.color, { already: true });
  if (lettersFull(status)) return viewLettersFull(box, status.letter_limit);

  let chosen = null;
  const body = h('textarea', { id: 'body', maxlength: '1000', rows: '8', required: true, placeholder: '올해 고마웠던 순간, 하고 싶었던 말을 적어주세요' });
  const counter = h('span', { class: 'counter' }, '0 / 1000');
  const from = h('input', { id: 'from', maxlength: '20', required: true, autocomplete: 'nickname', placeholder: '내 이름' });
  const send = h('button', { class: 'btn primary', type: 'submit', disabled: true }, '편지 보내기');
  const paper = h('div', { class: 'paper' });

  const swatches = IZ_PALETTE.map((c, i) =>
    h('label', { class: 'swatch', style: { '--c': c.hex } },
      h('input', {
        type: 'radio', name: 'color', value: c.key, 'aria-label': `색 ${i + 1}`,
        onchange: () => { chosen = c.key; paper.style.setProperty('--c', c.hex); validate(); },
      }),
      h('span', { 'aria-hidden': 'true' })));

  function validate() {
    counter.textContent = `${body.value.length} / 1000`;
    send.disabled = !(body.value.trim() && from.value.trim() && chosen);
  }
  body.addEventListener('input', validate);
  from.addEventListener('input', validate);

  async function onSend(e) {
    e.preventDefault();
    if (send.disabled) return;
    send.disabled = true;
    send.textContent = '우체통에 넣는 중…';
    const payload = { mailbox_id: box.id, sender_name: from.value.trim(), body: body.value.trim(), color_key: chosen, device_id: deviceId() };
    // .select()를 붙이지 않음: 보내는 사람은 편지를 읽을 권한이 없음
    const { error } = await sb.from('letters').insert(payload);
    if (error) {
      console.error(error);
      send.textContent = '편지 보내기';
      validate();
      if (error.code === '23505') { markSent(slug, chosen); return viewSent(box, slug, chosen, { already: true }); } // 이미 보냄
      if (/letter_limit/.test(error.message)) return viewLettersFull(box, status.letter_limit); // 1000통 다 참
      if (error.code === '42501') {
        // 마감이 아니라면 관리자가 차단한 브라우저
        if (!isRevealed(box.reveal_at)) return viewBlocked();
        return viewLetter(slug);
      }
      return toast(friendlyError(error));
    }
    markSent(slug, chosen);
    viewSent(box, slug, chosen);
  }

  render(
    h('form', { class: 'letter', onsubmit: onSend },
      h('p', { class: 'eyebrow' }, 'DEAR LETTER'),
      h('div', { class: 'paper-wrap' },
        paper,
        h('label', { for: 'body', class: 'dear' }, `Dear ${box.title},`),
        body,
        counter,
        h('div', { class: 'from' }, h('label', { for: 'from' }, 'From.'), from)),
      h('fieldset', { class: 'palette card' },
        h('legend', null, h('span', { class: 'eyebrow' }, 'IZ PALETTE'), h('br'), `${box.title}에게 어울리는 색 하나를 골라주세요`),
        h('div', { class: 'swatches' }, swatches)),
      send,
      h('p', { class: 'note center' }, '보낸 편지는 고칠 수 없어요. 1월 1일 0시에 ', h('b', null, box.title), '만 열어볼 수 있어요.'),
    ),
    h('section', { class: 'card center soft' },
      h('p', { class: 'muted small' }, '편지가 열리기까지'),
      countdown(box.reveal_at, () => viewLetter(slug))),
  );
}

function viewSent(box, slug, colorKey, { already = false } = {}) {
  setMeta('편지를 보냈어요');
  render(
    h('section', { class: `card center sent ${already ? 'sent-already' : ''}` },
      h('div', { class: 'envelope', style: { '--c': HEX[colorKey] || '#D4AF37' }, 'aria-hidden': 'true' }, h('i')),
      h('h1', { class: 'owner' }, already ? '이미 편지를 보냈어요' : '편지가 우체통에 들어갔어요'),
      h('p', { class: 'muted' },
        already ? `DEAR LETTER는 한 사람당 한 통만 보낼 수 있어요.` : '내가 고른 색이 섞여 들어갔어요.',
        h('br'), `${box.title}의 우체통은 1월 1일 0시에 열려요.`),
      countdown(box.reveal_at),
      h('a', { class: 'btn primary', href: '/', 'data-link': true, style: { marginTop: '16px' } }, '나도 우체통 만들기')),
  );
  window.scrollTo(0, 0);
}

/* ------------------------------------------------------------------ */
/* IZ MOMENTS                                                          */
/* ------------------------------------------------------------------ */
async function viewMoments(attempt = 0) {
  setMeta('IZ MOMENTS');
  loading();
  let box, info, letters, palette;
  try {
    box = await getMyBox();
    if (!box) {
      return render(
        h('section', { class: 'card center' },
          h('p', { class: 'big-emoji' }, '🔐'),
          h('h1', { class: 'owner' }, '이 브라우저에는 우체통이 없어요'),
          h('p', { class: 'muted' }, 'IZ MOMENTS는 우체통을 만든 브라우저에서만 열려요. 그 브라우저로 다시 들어와 주세요.'),
          h('a', { class: 'btn primary', href: '/', 'data-link': true }, 'DEAR IZ 홈으로')),
      );
    }
    info = await getMailbox(box.slug);
    if (isClosed(info.close_at)) return viewClosed();
    if (!isRevealed(info.reveal_at)) return nav('/', { replace: true });

    const [l, p] = await Promise.all([
      sb.from('letters').select('id,sender_name,body,color_key,created_at').order('created_at'),
      sb.rpc('get_my_palette'),
    ]);
    if (l.error) throw l.error;
    if (p.error) throw p.error;
    letters = l.data;
    palette = p.data;
  } catch (err) {
    return errorView(err, () => viewMoments());
  }

  // 내 시계가 서버보다 조금 빠르면 아직 잠겨 있을 수 있음 → 잠깐 기다렸다 다시
  if (letters.length === 0 && info.letter_count > 0 && attempt < 10) {
    render(h('div', { class: 'loading' }, h('span', { class: 'gift bounce' }, '🎁'), '우체통을 여는 중…'));
    return setTimeout(() => viewMoments(attempt + 1), 3000);
  }

  const top = palette.find((r) => r.rank === 1 && r.votes > 0);
  const total = letters.length;

  const stage = h('div', { class: 'stage', 'aria-hidden': 'true' });
  const orb = h('div', { class: 'orb' });
  stage.append(orb);
  const result = h('div', { class: 'result' });

  function play() {
    stage.querySelectorAll('.drop').forEach((d) => d.remove());
    orb.style.background = '';
    orb.classList.remove('filled');
    result.classList.remove('show');
    if (!top) { result.classList.add('show'); return; }

    const sample = letters.length > 36 ? letters.filter((_, i) => i % Math.ceil(letters.length / 36) === 0) : letters;
    const gap = reduceMotion ? 0 : Math.min(260, 2400 / sample.length);
    sample.forEach((lt, i) => {
      const d = h('i', { class: 'drop', style: { background: HEX[lt.color_key], left: `${20 + Math.random() * 60}%`, animationDelay: `${i * gap}ms` } });
      stage.append(d);
    });
    const fillAt = reduceMotion ? 0 : sample.length * gap + 900;
    setTimeout(() => {
      orb.style.background = top.hex;
      orb.classList.add('filled');
      setTimeout(() => result.classList.add('show'), reduceMotion ? 0 : 700);
    }, fillAt);
  }

  result.append(
    ...(top
      ? [
          h('p', { class: 'mine' }, '이게 나의 IZ 색이에요'),
          h('p', { class: 'muted' }, `${total}통 중 ${top.votes}통이 이 색을 골랐어요`),
        ]
      : [h('p', { class: 'muted' }, '올해는 도착한 편지가 없어요.', h('br'), '내년 12월에 다시 우체통을 열어봐요 🎁')]),
  );

  const used = palette.filter((r) => r.votes > 0);
  const bar = h('div', { class: 'bar', role: 'img', 'aria-label': 'IZ PALETTE 분포' },
    used.map((r) => h('i', { style: { background: r.hex, flexGrow: r.votes }, title: `${r.votes}통` })));
  const grid = h('div', { class: 'palette-grid' },
    palette
      .slice()
      .sort((a, b) => IZ_PALETTE.findIndex((c) => c.key === a.color_key) - IZ_PALETTE.findIndex((c) => c.key === b.color_key))
      .map((r) => h('div', { class: `pg ${r.votes ? '' : 'zero'} ${top && r.color_key === top.color_key ? 'win' : ''}` },
        h('i', { style: { background: r.hex } }), h('span', null, r.votes))));

  render(
    h('section', { class: 'moments-head center' },
      h('p', { class: 'eyebrow' }, 'IZ MOMENTS'),
      h('h1', { class: 'owner' }, `${box.title}의 12월`),
      stage,
      result,
      top && h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: play }, '다시 보기'),
        h('button', { class: 'btn primary', onclick: () => saveResultImage({ title: box.title, top, palette: used, total }) }, '결과 이미지 저장')),
    ),
    h('section', { class: 'card center close-note' },
      h('p', { class: 'muted small' }, `IZ MOMENTS는 ${kst(info.close_at)}에 닫혀요. 그 전에 결과 이미지를 저장해 두세요.`),
      countdown(info.close_at, () => viewClosed())),
    used.length > 0 && h('section', { class: 'card' },
      h('p', { class: 'eyebrow' }, 'IZ PALETTE'),
      bar,
      grid),
    total > 0 && h('section', { class: 'moments' },
      h('p', { class: 'eyebrow center' }, `${total}통의 편지`),
      letters.map((lt) =>
        h('article', { class: 'moment', style: { '--c': HEX[lt.color_key] } },
          h('p', { class: 'dear' }, `Dear ${box.title},`),
          h('p', { class: 'text' }, lt.body),
          h('p', { class: 'sign' }, 'From. ', lt.sender_name)))),
  );
  // 인트로가 떠 있으면 끝난 뒤에 색 섞기 시작
  const start = () => (document.body.classList.contains('intro-on') ? setTimeout(start, 300) : play());
  requestAnimationFrame(start);
}

function viewBlocked() {
  setMeta('편지를 보낼 수 없어요');
  render(
    h('section', { class: 'card center' },
      h('p', { class: 'big-emoji' }, '🚫'),
      h('h1', { class: 'owner' }, '편지를 보낼 수 없어요'),
      h('p', { class: 'muted' }, '이 브라우저는 운영 규칙에 따라 편지 보내기가 막혀 있어요.'),
      h('a', { class: 'btn primary', href: '/', 'data-link': true }, 'DEAR IZ 홈으로')),
  );
}

export function viewNotFound(title = '페이지를 찾을 수 없어요', desc = '주소를 다시 확인해 주세요.') {
  setMeta(title);
  render(
    h('section', { class: 'card center' },
      h('p', { class: 'big-emoji' }, '📭'),
      h('h1', { class: 'owner' }, title),
      h('p', { class: 'muted' }, desc),
      h('a', { class: 'btn primary', href: '/', 'data-link': true }, 'DEAR IZ 홈으로')),
  );
}

/* 첫 화면 인트로 (탭/세션마다 한 번) ------------------------------- */
function playIntro() {
  let seen = false;
  try { seen = sessionStorage.getItem('dear-iz:intro') === '1'; sessionStorage.setItem('dear-iz:intro', '1'); } catch { /* 저장 불가 */ }
  if (seen) return;
  document.body.classList.add('intro-on');
  const el = h('div', { class: 'intro', role: 'dialog', 'aria-label': '인트로' },
    h('div', null,
      h('p', null, '이번 2026년,'),
      h('p', null, '고생했어.'),
      h('p', { class: 'sign' }, '- IZ가'),
      h('p', { class: 'tap' }, '화면을 누르면 넘어가요')));
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    el.classList.add('out');
    document.body.classList.remove('intro-on');
    setTimeout(() => el.remove(), 900);
  };
  el.addEventListener('click', close);
  document.body.append(el);
  setTimeout(close, reduceMotion ? 1800 : 4200);
}

applySkin(getSkin(), { animate: false });
startRolling(getSkin());
playIntro();
route();
