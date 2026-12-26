// 관리자 패널 (⚙️)
//  알림  : 욕설이 들어간 편지 알림 → 보낸 브라우저 차단 / 편지 지우기 / 넘기기
//  사용자: 사용자별 받은 편지 수 · 친구 수
//  공지  : 올리기 · 숨기기 · 삭제
//  설정  : 욕설 목록 · 차단 목록 · 비밀번호
// 편지 본문과 색은 DB 함수가 내보내지 않아서 여기서도 볼 수 없음
import { sb } from './supabase.js';
import { h, setMeta } from './dom.js';
import { render, loading, toast, friendlyError } from './main.js';

const KEY = 'dear-iz:admin';
export const getAdminToken = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
const setToken = (t) => { try { t ? sessionStorage.setItem(KEY, t) : sessionStorage.removeItem(KEY); } catch { /* 저장 불가 */ } };

const fmt = (iso) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const isAuthError = (error) => /unauthorized/.test(error?.message || '');

/** 헤더 ⚙️ 옆 빨간 점: 이 탭에서 관리자로 로그인했고, 확인 안 한 욕설 알림이 있을 때 */
export async function adminBadgeCount() {
  const token = getAdminToken();
  if (!token) return 0;
  const { data, error } = await sb.rpc('admin_open_flag_count', { p_token: token });
  if (error) { if (isAuthError(error)) setToken(null); return 0; }
  return Number(data) || 0;
}

let currentTab = 'alerts';

export async function viewAdmin(tab = currentTab) {
  currentTab = tab;
  setMeta('관리자');
  const token = getAdminToken();
  if (!token) return viewLogin();
  loading();

  const calls = {
    stats: sb.rpc('admin_stats', { p_token: token }),
    site: sb.rpc('site_status'),
    flags: tab === 'alerts' ? sb.rpc('admin_flags', { p_token: token }) : null,
    users: tab === 'users' ? sb.rpc('admin_users', { p_token: token }) : null,
    notices: tab === 'notices' ? sb.rpc('admin_notices', { p_token: token }) : null,
    words: tab === 'settings' ? sb.rpc('admin_bad_words', { p_token: token }) : null,
    blocked: tab === 'settings' ? sb.rpc('admin_blocked', { p_token: token }) : null,
  };
  const keys = Object.keys(calls).filter((k) => calls[k]);
  const results = Object.fromEntries((await Promise.all(keys.map((k) => calls[k]))).map((r, i) => [keys[i], r]));
  const err = keys.map((k) => results[k].error).find(Boolean);
  if (err) {
    if (isAuthError(err)) { setToken(null); toast('다시 로그인해 주세요'); return viewLogin(); }
    return render(h('section', { class: 'card center' }, h('p', { class: 'muted' }, friendlyError(err)), h('button', { class: 'btn', onclick: () => viewAdmin(tab) }, '다시 시도')));
  }
  const s = results.stats.data?.[0] || {};
  const site = results.site.data?.[0] || {};
  const open = Number(s.open_flags) || 0;

  const panes = {
    alerts: () => alertsPane(token, results.flags.data),
    users: () => usersPane(results.users.data),
    notices: () => noticeEditor(token, results.notices.data),
    settings: () => [wordsPane(token, results.words.data), blockedPane(token, results.blocked.data), passwordForm(token)],
  };

  render(
    h('section', { class: 'card' },
      h('div', { class: 'me-row' },
        h('div', null, h('p', { class: 'eyebrow' }, 'ADMIN'), h('h1', { class: 'owner' }, '관리자 패널'),
          site.close_at && h('p', { class: 'muted small' }, `공개 ${fmt(site.reveal_at)} · 닫힘 ${fmt(site.close_at)}`)),
        h('button', { class: 'btn small ghost', onclick: logout }, '로그아웃')),
      h('div', { class: 'stats four' },
        stat('우체통', s.mailboxes, false, site.mailbox_limit), stat('FRIENDS', s.profiles), stat('편지', s.letters, false, site.letter_limit),
        stat('욕설 알림', open, open > 0))),
    h('nav', { class: 'tabs four', role: 'tablist' },
      tabBtn('alerts', `알림${open ? ` ${open}` : ''}`, open > 0),
      tabBtn('users', '사용자'),
      tabBtn('notices', '공지'),
      tabBtn('settings', '설정')),
    panes[tab](),
  );

  function tabBtn(key, label, alert = false) {
    return h('button', { class: `tab ${tab === key ? 'on' : ''} ${alert ? 'alert' : ''}`, role: 'tab', 'aria-selected': String(tab === key), onclick: () => viewAdmin(key) }, label);
  }

  async function logout() {
    await sb.rpc('admin_logout', { p_token: token });
    setToken(null);
    toast('로그아웃했어요');
    viewLogin();
  }
}

const stat = (label, n, alert = false, limit = null) => {
  const full = limit != null && Number(n) >= Number(limit);
  return h('div', { class: `stat ${alert || full ? 'alert' : ''}` },
    h('b', null, n ?? 0),
    limit != null && h('small', { class: 'stat-limit' }, `/ ${limit}`),
    h('span', null, full ? `${label} 가득` : label));
};

function act(token, fn, args, msg) {
  return async () => {
    const { error } = await sb.rpc(fn, { p_token: token, ...args });
    if (error) return toast(friendlyError(error));
    toast(msg);
    viewAdmin();
  };
}

/* ---------------- 알림 ---------------- */
function alertsPane(token, flags) {
  if (!flags.length) {
    return h('section', { class: 'card center' }, h('p', { class: 'big-emoji' }, '✅'), h('p', { class: 'muted' }, '욕설이 들어간 편지가 없어요.'));
  }
  return h('section', { class: 'stack' },
    h('p', { class: 'muted small' }, '욕설 목록에 있는 단어가 들어간 편지예요. 편지 내용은 보이지 않고, 걸린 단어와 보낸 이름만 보여요.'),
    flags.map((f) => h('article', { class: `flag card ${f.status}` },
      h('div', { class: 'flag-head' },
        h('span', { class: `flag-status ${f.status}` }, { open: '🚨 확인 필요', blocked: '⛔ 차단함', dismissed: '넘김' }[f.status]),
        h('span', { class: 'muted small' }, fmt(f.created_at))),
      h('p', null, h('span', { class: 'muted' }, '보낸 이름 '), f.sender_name || '-'),
      h('p', null, h('span', { class: 'muted' }, '받는 우체통 '), f.mailbox_title || '(지워진 우체통)'),
      h('p', { class: 'flag-words' }, f.words.map((w) => h('span', { class: 'word-chip' }, w))),
      !f.letter_exists && h('p', { class: 'muted small' }, '이 편지는 지워졌어요.'),
      f.status === 'open' && h('div', { class: 'flag-actions' },
        f.device_id
          ? [
              h('button', { class: 'btn small danger-fill', onclick: () => { if (confirm('보낸 브라우저를 차단하고 이 편지도 지울까요?\n받는 사람의 IZ MOMENTS에서도 사라져요.')) act(token, 'admin_block_flag', { p_flag_id: f.id, p_delete_letter: true }, '차단하고 편지를 지웠어요')(); } }, '차단 + 편지 지우기'),
              h('button', { class: 'btn small', onclick: () => { if (confirm('보낸 브라우저를 차단할까요? 편지는 남아요.')) act(token, 'admin_block_flag', { p_flag_id: f.id, p_delete_letter: false }, '차단했어요')(); } }, '차단만'),
            ]
          : h('p', { class: 'muted small' }, '예전 방식으로 보낸 편지라 차단할 수 없어요.'),
        h('button', { class: 'btn small ghost', onclick: act(token, 'admin_dismiss_flag', { p_flag_id: f.id }, '넘겼어요') }, '괜찮아요(넘기기)')))));
}

/* ---------------- 사용자 ---------------- */
// 받은 편지 많은 순 · 이름 검색 (편지 수가 같으면 친구 많은 순 → 먼저 만든 순)
function usersPane(users) {
  const name = (u) => u.mailbox_title || u.nickname || '(이름 없음)';
  const sorted = users.slice().sort((a, b) =>
    Number(b.letters) - Number(a.letters) ||
    Number(b.friends) - Number(a.friends) ||
    new Date(a.created_at) - new Date(b.created_at));
  const totalLetters = users.reduce((a, u) => a + Number(u.letters), 0);

  const count = h('p', { class: 'label' }, `사용자 ${users.length}명`);
  const empty = h('p', { class: 'muted', style: { display: 'none', marginTop: '10px' } }, '검색 결과가 없어요.');
  const rows = sorted.map((u, i) => {
    const tr = h('tr', null,
      h('td', { class: 'rank' }, i + 1),
      h('td', null,
        h('span', { class: 'u-name' }, name(u)),
        h('span', { class: 'u-meta' }, `${u.mailbox_title ? '📮 우체통' : '👥 친구만'} · ${fmt(u.created_at)}`)),
      h('td', { class: 'num' }, u.mailbox_title ? u.letters : '-'),
      h('td', { class: 'num' }, u.friends));
    // 우체통 이름과 친구용 이름 둘 다로 찾을 수 있게 (화면에는 하나만)
    tr.dataset.q = `${u.mailbox_title || ''} ${u.nickname || ''}`.toLowerCase();
    return tr;
  });

  const search = h('input', {
    type: 'search', placeholder: '이름으로 검색', 'aria-label': '사용자 이름 검색', enterkeyhint: 'search',
    oninput: () => {
      const q = search.value.trim().toLowerCase();
      let shown = 0;
      for (const tr of rows) {
        const hit = !q || tr.dataset.q.includes(q);
        tr.style.display = hit ? '' : 'none';
        if (hit) shown++;
      }
      count.textContent = q ? `검색 결과 ${shown}명 / 전체 ${users.length}명` : `사용자 ${users.length}명`;
      empty.style.display = shown ? 'none' : '';
    },
  });

  return h('section', { class: 'card' },
    count,
    h('p', { class: 'muted small' }, `받은 편지 합계 ${totalLetters}통 · 편지 많은 순 · 편지 내용과 색은 볼 수 없어요.`),
    users.length === 0
      ? h('p', { class: 'muted' }, '아직 없어요.')
      : [
          h('div', { class: 'search-row' }, search),
          h('table', { class: 'user-table' },
            h('thead', null, h('tr', null, h('th', { class: 'rank' }, '#'), h('th', null, '이름'), h('th', { class: 'num' }, '편지'), h('th', { class: 'num' }, '친구'))),
            h('tbody', null, rows)),
          empty,
        ]);
}

/* ---------------- 공지 ---------------- */
function noticeEditor(token, list) {
  const title = h('input', { maxlength: '40', placeholder: '제목 (예: 🎄 크리스마스 이벤트)' });
  const body = h('textarea', { maxlength: '1000', rows: '4', placeholder: '내용 (예: 12월 25일에 친구 우체통에 편지를 쓰면…)' });
  const post = async (e) => {
    e.preventDefault();
    if (!title.value.trim() || !body.value.trim()) return toast('제목과 내용을 써 주세요');
    const { error } = await sb.rpc('admin_post_notice', { p_token: token, p_title: title.value, p_body: body.value });
    if (error) return toast(friendlyError(error));
    toast('공지를 올렸어요');
    viewAdmin('notices');
  };
  return h('section', { class: 'card' },
    h('form', { onsubmit: post, class: 'stack-sm' },
      h('p', { class: 'label' }, '공지 올리기'),
      h('p', { class: 'muted small' }, '홈과 IZ FRIENDS 맨 위에 보여요. 보이는 공지는 최신 3개까지예요.'),
      title, body,
      h('button', { class: 'btn primary', type: 'submit' }, '공지 올리기')),
    list.length > 0 && h('div', { class: 'admin-notices' },
      list.map((n) => h('div', { class: `admin-notice ${n.active ? '' : 'off'}` },
        h('p', { class: 'notice-title' }, n.active ? '📢 ' : '🙈 ', n.title),
        h('p', { class: 'notice-body' }, n.body),
        h('p', { class: 'muted small' }, fmt(n.created_at), n.active ? ' · 보이는 중' : ' · 숨김'),
        h('div', { class: 'row' },
          h('button', { class: 'btn small', onclick: act(token, 'admin_set_notice_active', { p_id: n.id, p_active: !n.active }, n.active ? '숨겼어요' : '다시 보이게 했어요') }, n.active ? '숨기기' : '보이기'),
          h('button', { class: 'btn small ghost danger', onclick: () => { if (confirm('이 공지를 지울까요?')) act(token, 'admin_delete_notice', { p_id: n.id }, '지웠어요')(); } }, '삭제'))))));
}

/* ---------------- 설정: 욕설 목록 ---------------- */
function wordsPane(token, words) {
  const input = h('input', { maxlength: '20', placeholder: '추가할 단어' });
  return h('section', { class: 'card stack-sm' },
    h('p', { class: 'label' }, `욕설 목록 ${words.length}개`),
    h('p', { class: 'muted small' }, '띄어쓰기·숫자·기호는 빼고 비교해요. "시 1 발"도 "시발"로 잡혀요. 새로 오는 편지부터 적용돼요.'),
    h('form', {
      class: 'inline',
      onsubmit: async (e) => {
        e.preventDefault();
        if (!input.value.trim()) return input.focus();
        const { error } = await sb.rpc('admin_add_bad_word', { p_token: token, p_word: input.value });
        if (error) return toast(/empty_word/.test(error.message) ? '글자가 들어간 단어를 써 주세요' : friendlyError(error));
        toast('추가했어요');
        viewAdmin('settings');
      },
    }, input, h('button', { class: 'btn primary', type: 'submit' }, '추가')),
    h('div', { class: 'word-list' }, words.map((w) =>
      h('span', { class: 'word-chip removable' }, w.word,
        h('button', { type: 'button', 'aria-label': `${w.word} 빼기`, onclick: act(token, 'admin_remove_bad_word', { p_word: w.word }, `"${w.word}"를 뺐어요`) }, '×')))));
}

/* ---------------- 설정: 차단 목록 ---------------- */
function blockedPane(token, list) {
  return h('section', { class: 'card' },
    h('p', { class: 'label' }, `차단한 브라우저 ${list.length}`),
    h('p', { class: 'muted small' }, '차단된 브라우저는 어느 우체통에도 편지를 보낼 수 없어요. 시크릿 창이나 다른 기기는 따로 차단해야 해요.'),
    list.length === 0 && h('p', { class: 'muted small' }, '없어요.'),
    list.map((b) => h('div', { class: 'person' },
      h('span', null,
        h('span', null, b.last_sender || '이름 없음'),
        h('span', { class: 'u-meta' }, `${fmt(b.created_at)} · ${b.reason || ''}`)),
      h('button', { class: 'btn small ghost', onclick: () => { if (confirm('차단을 풀까요?')) act(token, 'admin_unblock', { p_device_id: b.device_id }, '차단을 풀었어요')(); } }, '차단 풀기'))));
}

/* ---------------- 로그인 · 비밀번호 ---------------- */
function viewLogin() {
  const pw = h('input', { type: 'password', id: 'admin-pw', autocomplete: 'current-password', required: true, placeholder: '비밀번호' });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, '들어가기');
  render(
    h('form', {
      class: 'card',
      onsubmit: async (e) => {
        e.preventDefault();
        btn.disabled = true;
        const { data, error } = await sb.rpc('admin_login', { p_password: pw.value });
        btn.disabled = false;
        if (error) return toast(/too_many/.test(error.message) ? '너무 많이 틀렸어요. 10분 뒤에 다시 해 주세요' : friendlyError(error));
        if (!data) { pw.value = ''; pw.focus(); return toast('비밀번호가 달라요'); }
        setToken(data);
        viewAdmin('alerts');
      },
    },
      h('p', { class: 'eyebrow' }, 'ADMIN'),
      h('h1', { class: 'owner' }, '⚙️ 관리자'),
      h('label', { for: 'admin-pw', class: 'label', style: { marginTop: '14px' } }, '관리자 비밀번호'),
      pw, btn),
  );
  setTimeout(() => pw.focus(), 50);
}

function passwordForm(token) {
  const oldPw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: '지금 비밀번호' });
  const newPw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: '새 비밀번호 (8자 이상)', minlength: '8' });
  const again = h('input', { type: 'password', autocomplete: 'new-password', placeholder: '새 비밀번호 한 번 더' });
  return h('form', {
    class: 'card stack-sm',
    onsubmit: async (e) => {
      e.preventDefault();
      if (newPw.value.length < 8) return toast('새 비밀번호는 8자 이상이어야 해요');
      if (newPw.value !== again.value) return toast('새 비밀번호가 서로 달라요');
      const { error } = await sb.rpc('admin_change_password', { p_token: token, p_old: oldPw.value, p_new: newPw.value });
      if (error) return toast(/wrong_password/.test(error.message) ? '지금 비밀번호가 달라요' : friendlyError(error));
      oldPw.value = newPw.value = again.value = '';
      toast('비밀번호를 바꿨어요');
    },
  },
    h('p', { class: 'label' }, '비밀번호 바꾸기'),
    h('p', { class: 'muted small' }, '바꾸면 다른 기기에서 로그인한 관리자는 로그아웃돼요.'),
    oldPw, newPw, again,
    h('button', { class: 'btn', type: 'submit' }, '비밀번호 바꾸기'));
}
