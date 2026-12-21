// IZ FRIENDS — 친구 신청 · 친구 목록 (친구 우체통에 바로 편지 쓰기)
// 우체통과 같은 익명 로그인을 써서 "한 브라우저 = 한 사람"
import { sb } from './supabase.js';
import { h, setMeta } from './dom.js';
import { render, loading, errorView, toast, nav, getMyBox, friendlyError } from './main.js';

/* ---------------- 공지 (홈·친구 화면 위쪽) ---------------- */
export function noticeBlock() {
  const box = h('div', { class: 'notices' });
  sb.from('notices').select('id,title,body,created_at').order('created_at', { ascending: false }).limit(3)
    .then(({ data }) => {
      for (const n of data || []) {
        box.append(h('section', { class: 'notice' },
          h('p', { class: 'notice-title' }, '📢 ', n.title),
          h('p', { class: 'notice-body' }, n.body)));
      }
    });
  return box;
}

/* ---------------- 공통 ---------------- */
async function getMe() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return { uid: null, profile: null };
  const uid = session.user.id;
  const { data, error } = await sb.from('profiles').select('id,nickname,friend_code').eq('id', uid).maybeSingle();
  if (error) throw error;
  return { uid, profile: data };
}

async function copyText(text, done = '복사했어요') {
  try { await navigator.clipboard.writeText(text); toast(done); }
  catch { toast('길게 눌러 복사해 주세요'); }
}
async function shareLink(url, text) {
  if (navigator.share) { try { await navigator.share({ title: 'DEAR IZ', text, url }); } catch { /* 닫음 */ } }
  else copyText(url, '링크를 복사했어요');
}

const REQ_MSG = {
  sent: '친구 신청을 보냈어요', accepted: '친구가 됐어요 🎉', already_friends: '이미 친구예요',
  already_sent: '이미 친구 신청을 보냈어요', self: '내 친구 코드예요', not_found: '없는 친구 코드예요',
};

/* ---------------- 처음: 이름 정하기 ---------------- */
async function viewSetup(opts) {
  setMeta('IZ FRIENDS');
  let preset = '';
  try { preset = (await getMyBox())?.title || ''; } catch { /* 없음 */ }
  const input = h('input', { id: 'nick', maxlength: '20', required: true, value: preset, placeholder: '예: 민지', autocomplete: 'nickname' });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, '시작하기');
  render(
    h('section', { class: 'hero small-hero' },
      h('div', { class: 'hero-gift', 'aria-hidden': 'true' }, '👥'),
      h('h1', { class: 'brand' }, 'IZ FRIENDS'),
      h('p', { class: 'lead' }, '친구 신청하고', h('br'), '친구 우체통에 바로 편지를 써요')),
    noticeBlock(),
    h('form', {
      class: 'card',
      onsubmit: async (e) => {
        e.preventDefault();
        const nickname = input.value.trim();
        if (!nickname) return input.focus();
        btn.disabled = true;
        try {
          const { data: { session } } = await sb.auth.getSession();
          if (!session) { const { error } = await sb.auth.signInAnonymously(); if (error) throw error; }
          const { error } = await sb.from('profiles').insert({ nickname });
          if (error && error.code !== '23505') throw error;
          viewFriends(opts);
        } catch (err) { btn.disabled = false; toast(friendlyError(err)); console.error(err); }
      },
    },
      h('label', { for: 'nick', class: 'label' }, '친구들에게 보일 내 이름'),
      input, btn,
      h('p', { class: 'note' }, '🔒 우체통처럼 로그인 없이 써요. ', h('b', null, '지금 이 브라우저'), '가 곧 나예요. 다른 기기에서는 다른 사람으로 보여요.')),
  );
}

/* ---------------- 메인 ---------------- */
export async function viewFriends(opts = {}) {
  setMeta('IZ FRIENDS');
  loading();
  let me;
  try { me = await getMe(); } catch (err) { return errorView(err, () => viewFriends(opts)); }
  if (!me.profile) return viewSetup(opts);

  // 친구 신청 링크(/add/코드)로 들어온 경우
  if (opts.addCode) {
    const { data, error } = await sb.rpc('send_friend_request', { p_code: opts.addCode });
    toast(error ? friendlyError(error) : REQ_MSG[data] || '처리했어요');
    return nav('/friends', { replace: true });
  }

  const [friendsRes, reqRes, myBox] = await Promise.all([
    sb.rpc('my_friends'),
    sb.from('friendships').select('id,status,requester,addressee,req:profiles!friendships_requester_fkey(id,nickname),adr:profiles!friendships_addressee_fkey(id,nickname)')
      .eq('status', 'pending').order('created_at', { ascending: false }),
    getMyBox().catch(() => null),
  ]);
  const err = friendsRes.error || reqRes.error;
  if (err) return errorView(err, () => viewFriends(opts));

  const friends = friendsRes.data;
  const incoming = reqRes.data.filter((f) => f.addressee === me.uid);
  const outgoing = reqRes.data.filter((f) => f.requester === me.uid);
  const addLink = `${location.origin}/add/${me.profile.friend_code}`;
  const refresh = () => viewFriends();

  const code = h('input', { maxlength: '6', placeholder: '친구 코드 6자리', autocapitalize: 'characters', class: 'code-input' });
  const sendReq = async (e) => {
    e.preventDefault();
    const c = code.value.trim();
    if (!c) return code.focus();
    const { data, error } = await sb.rpc('send_friend_request', { p_code: c });
    if (error) return toast(friendlyError(error));
    toast(REQ_MSG[data] || '처리했어요');
    if (data === 'sent' || data === 'accepted') refresh();
  };

  render(
    noticeBlock(),
    h('section', { class: 'card me-card' },
      h('p', { class: 'eyebrow' }, 'IZ FRIENDS'),
      h('h1', { class: 'owner' }, me.profile.nickname),
      h('p', { class: 'muted small', style: { marginTop: '10px' } }, '내 친구 코드'),
      h('p', { class: 'code' }, me.profile.friend_code),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => copyText(me.profile.friend_code, '친구 코드를 복사했어요') }, '코드 복사'),
        h('button', { class: 'btn primary', onclick: () => shareLink(addLink, `${me.profile.nickname}의 DEAR IZ 친구 신청 링크 🎁`) }, '친구 초대 링크')),
      !myBox && h('p', { class: 'note' }, '아직 내 우체통이 없어요. ', h('a', { href: '/', 'data-link': true }, '우체통을 만들면'), ' 친구들이 여기서 바로 편지를 쓸 수 있어요.')),
    h('form', { class: 'card', onsubmit: sendReq },
      h('p', { class: 'label' }, '친구 코드로 신청하기'),
      h('div', { class: 'inline' }, code, h('button', { class: 'btn primary', type: 'submit' }, '신청'))),
    incoming.length > 0 && h('section', { class: 'card' },
      h('p', { class: 'label' }, `받은 친구 신청 ${incoming.length}`),
      incoming.map((f) => h('div', { class: 'person' },
        h('span', null, f.req?.nickname || '알 수 없음'),
        h('div', { class: 'person-actions' },
          h('button', { class: 'btn small primary', onclick: async () => { const { error } = await sb.rpc('accept_friend_request', { p_id: f.id }); if (error) return toast(friendlyError(error)); toast('친구가 됐어요 🎉'); refresh(); } }, '수락'),
          h('button', { class: 'btn small ghost', onclick: async () => { await sb.from('friendships').delete().eq('id', f.id); refresh(); } }, '거절'))))),
    h('section', { class: 'card' },
      h('p', { class: 'label' }, `내 친구 ${friends.length}`),
      friends.length === 0 && h('p', { class: 'muted small' }, '친구 코드나 초대 링크를 보내서 친구를 만들어 보세요.'),
      friends.map((f) => h('div', { class: 'person' },
        h('span', null, f.nickname),
        h('div', { class: 'person-actions' },
          f.slug
            ? h('a', { class: 'btn small primary', href: `/to/${f.slug}`, 'data-link': true }, '✉️ 편지 쓰기')
            : h('span', { class: 'muted small' }, '우체통 없음'),
          h('button', { class: 'btn small ghost', 'aria-label': `${f.nickname}와 친구 끊기`, onclick: async () => { if (!confirm(`${f.nickname}와 친구를 끊을까요?`)) return; await sb.from('friendships').delete().eq('id', f.friendship_id); refresh(); } }, '끊기'))))),
    outgoing.length > 0 && h('section', { class: 'card' },
      h('p', { class: 'label' }, '보낸 신청 (기다리는 중)'),
      outgoing.map((f) => h('div', { class: 'person' },
        h('span', { class: 'muted' }, f.adr?.nickname || '알 수 없음'),
        h('button', { class: 'btn small ghost', onclick: async () => { await sb.from('friendships').delete().eq('id', f.id); refresh(); } }, '취소')))),
  );
}
