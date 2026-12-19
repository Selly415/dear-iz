// 관리자 패널 (⚙️) — 누가 우체통을 만들었는지 · 공지 · 비밀번호 변경
// 편지 본문과 색은 DB 함수가 아예 내보내지 않아서 여기서도 볼 수 없음
import { sb } from './supabase.js';
import { h, setMeta } from './dom.js';
import { render, loading, toast, friendlyError } from './main.js';

const KEY = 'dear-iz:admin';
const getToken = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
const setToken = (t) => { try { t ? sessionStorage.setItem(KEY, t) : sessionStorage.removeItem(KEY); } catch { /* 저장 불가 */ } };

const fmt = (iso) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function isAuthError(error) { return /unauthorized/.test(error?.message || ''); }

export async function viewAdmin() {
  setMeta('관리자');
  const token = getToken();
  if (!token) return viewLogin();
  loading();
  const [stats, boxes, notices] = await Promise.all([
    sb.rpc('admin_stats', { p_token: token }),
    sb.rpc('admin_mailboxes', { p_token: token }),
    sb.rpc('admin_notices', { p_token: token }),
  ]);
  const err = stats.error || boxes.error || notices.error;
  if (err) {
    if (isAuthError(err)) { setToken(null); toast('다시 로그인해 주세요'); return viewLogin(); }
    return render(h('section', { class: 'card center' }, h('p', { class: 'muted' }, friendlyError(err)), h('button', { class: 'btn', onclick: viewAdmin }, '다시 시도')));
  }
  const s = stats.data?.[0] || {};

  render(
    h('section', { class: 'card' },
      h('div', { class: 'me-row' },
        h('div', null, h('p', { class: 'eyebrow' }, 'ADMIN'), h('h1', { class: 'owner' }, '관리자 패널')),
        h('button', { class: 'btn small ghost', onclick: logout }, '로그아웃')),
      h('div', { class: 'stats' },
        stat('우체통', s.mailboxes), stat('IZ FRIENDS', s.profiles), stat('그룹', s.groups))),
    noticeEditor(token, notices.data),
    h('section', { class: 'card' },
      h('p', { class: 'label' }, `우체통을 만든 사람 ${boxes.data.length}`),
      h('p', { class: 'muted small' }, '이름과 만든 시각만 보여요. 편지와 색은 볼 수 없어요.'),
      boxes.data.length === 0 && h('p', { class: 'muted' }, '아직 없어요.'),
      h('ol', { class: 'admin-list' }, boxes.data.map((b) =>
        h('li', null, h('span', null, b.title), h('span', { class: 'muted small' }, fmt(b.created_at)))))),
    passwordForm(token),
  );

  async function logout() {
    await sb.rpc('admin_logout', { p_token: token });
    setToken(null);
    toast('로그아웃했어요');
    viewLogin();
  }
}

const stat = (label, n) => h('div', { class: 'stat' }, h('b', null, n ?? 0), h('span', null, label));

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
        viewAdmin();
      },
    },
      h('p', { class: 'eyebrow' }, 'ADMIN'),
      h('h1', { class: 'owner' }, '⚙️ 관리자'),
      h('label', { for: 'admin-pw', class: 'label', style: { marginTop: '14px' } }, '관리자 비밀번호'),
      pw, btn),
  );
  setTimeout(() => pw.focus(), 50);
}

function noticeEditor(token, list) {
  const title = h('input', { maxlength: '40', placeholder: '제목 (예: 🎄 크리스마스 이벤트)' });
  const body = h('textarea', { maxlength: '1000', rows: '4', placeholder: '내용 (예: 12월 25일에 친구에게 선물을 보내면…)' });
  const post = async (e) => {
    e.preventDefault();
    if (!title.value.trim() || !body.value.trim()) return toast('제목과 내용을 써 주세요');
    const { error } = await sb.rpc('admin_post_notice', { p_token: token, p_title: title.value, p_body: body.value });
    if (error) return toast(friendlyError(error));
    toast('공지를 올렸어요');
    viewAdmin();
  };
  const act = (fn, args, msg) => async () => {
    const { error } = await sb.rpc(fn, { p_token: token, ...args });
    if (error) return toast(friendlyError(error));
    toast(msg);
    viewAdmin();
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
          h('button', { class: 'btn small', onclick: act('admin_set_notice_active', { p_id: n.id, p_active: !n.active }, n.active ? '숨겼어요' : '다시 보이게 했어요') }, n.active ? '숨기기' : '보이기'),
          h('button', { class: 'btn small ghost danger', onclick: () => { if (confirm('이 공지를 지울까요?')) act('admin_delete_notice', { p_id: n.id }, '지웠어요')(); } }, '삭제'))))));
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
