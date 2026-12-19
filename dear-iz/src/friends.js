// IZ FRIENDS — 친구 신청 · 그룹 · 선물과 쪽지
// 우체통과 같은 익명 로그인을 써서 "한 브라우저 = 한 사람"
import { sb } from './supabase.js';
import { h, setMeta } from './dom.js';
import { render, loading, errorView, toast, nav, getMyBox, friendlyError } from './main.js';

export const GIFTS = [
  { key: 'gift', emoji: '🎁', name: '선물상자' },
  { key: 'cake', emoji: '🍰', name: '케이크' },
  { key: 'coffee', emoji: '☕', name: '커피' },
  { key: 'teddy', emoji: '🧸', name: '곰인형' },
  { key: 'flower', emoji: '💐', name: '꽃다발' },
  { key: 'choco', emoji: '🍫', name: '초콜릿' },
  { key: 'tree', emoji: '🎄', name: '트리' },
  { key: 'star', emoji: '⭐', name: '별' },
];
const GIFT = Object.fromEntries(GIFTS.map((g) => [g.key, g]));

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

const fmt = (iso) => new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function copyText(text, done = '복사했어요') {
  try { await navigator.clipboard.writeText(text); toast(done); }
  catch { toast('길게 눌러 복사해 주세요'); }
}
async function shareLink(url, text) {
  if (navigator.share) { try { await navigator.share({ title: 'DEAR IZ', text, url }); } catch { /* 닫음 */ } }
  else copyText(url, '링크를 복사했어요');
}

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
      h('p', { class: 'lead' }, '친구 신청하고 그룹을 만들어서', h('br'), '선물이랑 쪽지를 주고받아요')),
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

/* ---------------- 메인: 선물함 / 친구 / 그룹 ---------------- */
export async function viewFriends(opts = {}) {
  setMeta('IZ FRIENDS');
  loading();
  let me;
  try { me = await getMe(); } catch (err) { return errorView(err, () => viewFriends(opts)); }
  if (!me.profile) return viewSetup(opts);

  // 초대 링크로 들어온 경우 먼저 처리
  if (opts.addCode) {
    const { data, error } = await sb.rpc('send_friend_request', { p_code: opts.addCode });
    const msg = error ? friendlyError(error) : {
      sent: '친구 신청을 보냈어요', accepted: '친구가 됐어요 🎉', already_friends: '이미 친구예요',
      already_sent: '이미 친구 신청을 보냈어요', self: '내 친구 코드예요', not_found: '없는 친구 코드예요',
    }[data];
    toast(msg || '처리했어요');
    return nav('/friends', { replace: true });
  }
  if (opts.joinCode) {
    const { data, error } = await sb.rpc('join_group', { p_code: opts.joinCode });
    if (error) { toast(error.message === 'group_full' ? '그룹이 꽉 찼어요' : friendlyError(error)); return nav('/friends', { replace: true }); }
    if (!data) { toast('없는 초대 코드예요'); return nav('/friends', { replace: true }); }
    toast('그룹에 들어왔어요 🎉');
    return nav(`/g/${data}`, { replace: true });
  }

  const [giftsRes, friendsRes, groupsRes] = await Promise.all([
    sb.from('gifts').select('id,gift_key,message,created_at,read_at,sender,from:profiles!gifts_sender_fkey(nickname)')
      .eq('recipient', me.uid).order('created_at', { ascending: false }).limit(100),
    sb.from('friendships').select('id,status,requester,addressee,req:profiles!friendships_requester_fkey(id,nickname),adr:profiles!friendships_addressee_fkey(id,nickname)')
      .order('created_at', { ascending: false }),
    sb.from('groups').select('id,name,invite_code,owner_id,group_members(count)').order('created_at', { ascending: false }),
  ]);
  const err = giftsRes.error || friendsRes.error || groupsRes.error;
  if (err) return errorView(err, () => viewFriends(opts));

  const gifts = giftsRes.data;
  const unread = gifts.filter((g) => !g.read_at);
  const other = (f) => (f.requester === me.uid ? f.adr : f.req);
  const friends = friendsRes.data.filter((f) => f.status === 'accepted');
  const incoming = friendsRes.data.filter((f) => f.status === 'pending' && f.addressee === me.uid);
  const outgoing = friendsRes.data.filter((f) => f.status === 'pending' && f.requester === me.uid);
  const groups = groupsRes.data;

  const tab = opts.tab || (unread.length ? 'gifts' : 'friends');
  const panes = { gifts: giftsPane(gifts), friends: friendsPane(), groups: groupsPane() };

  // 열어본 선물은 읽음 처리
  if (tab === 'gifts' && unread.length) {
    sb.from('gifts').update({ read_at: new Date().toISOString() }).in('id', unread.map((g) => g.id)).then(() => {});
  }

  const addLink = `${location.origin}/add/${me.profile.friend_code}`;

  render(
    noticeBlock(),
    h('section', { class: 'card me-card' },
      h('div', { class: 'me-row' },
        h('div', null,
          h('p', { class: 'eyebrow' }, 'IZ FRIENDS'),
          h('h1', { class: 'owner' }, me.profile.nickname)),
        h('button', { class: 'btn small ghost', onclick: () => editNickname(me) }, '이름 바꾸기')),
      h('p', { class: 'muted small' }, '내 친구 코드'),
      h('p', { class: 'code' }, me.profile.friend_code),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => copyText(me.profile.friend_code, '친구 코드를 복사했어요') }, '코드 복사'),
        h('button', { class: 'btn primary', onclick: () => shareLink(addLink, `${me.profile.nickname}의 DEAR IZ 친구 신청 링크 🎁`) }, '친구 초대 링크'))),
    h('nav', { class: 'tabs', role: 'tablist' },
      tabBtn('gifts', `받은 선물${unread.length ? ` ${unread.length}` : ''}`),
      tabBtn('friends', `친구${incoming.length ? ` · 신청 ${incoming.length}` : ''}`),
      tabBtn('groups', '그룹')),
    panes[tab],
  );

  function tabBtn(key, label) {
    return h('button', { class: `tab ${tab === key ? 'on' : ''}`, role: 'tab', 'aria-selected': String(tab === key), onclick: () => viewFriends({ tab: key }) }, label);
  }

  function giftsPane(list) {
    if (!list.length) return h('section', { class: 'card center' }, h('p', { class: 'big-emoji' }, '📭'), h('p', { class: 'muted' }, '아직 받은 선물이 없어요.', h('br'), '친구에게 먼저 선물해 볼까요?'));
    return h('section', { class: 'gift-list' }, list.map((g) =>
      h('article', { class: `gift-card ${g.read_at ? '' : 'new'}` },
        h('span', { class: 'gift-emoji', 'aria-label': GIFT[g.gift_key]?.name }, GIFT[g.gift_key]?.emoji || '🎁'),
        h('div', null,
          h('p', { class: 'gift-from' }, `From. ${g.from?.nickname || '알 수 없음'}`, !g.read_at && h('span', { class: 'dot-new' }, 'NEW')),
          h('p', { class: 'gift-msg' }, g.message),
          h('p', { class: 'gift-time' }, fmt(g.created_at)),
          g.from && h('button', { class: 'btn small', onclick: () => giftSheet({ id: g.sender, nickname: g.from.nickname }) }, '답장 선물하기')))));
  }

  function friendsPane() {
    const code = h('input', { maxlength: '6', placeholder: '친구 코드 6자리', autocapitalize: 'characters', class: 'code-input' });
    const send = async (e) => {
      e.preventDefault();
      const c = code.value.trim();
      if (!c) return code.focus();
      const { data, error } = await sb.rpc('send_friend_request', { p_code: c });
      if (error) return toast(friendlyError(error));
      toast({ sent: '친구 신청을 보냈어요', accepted: '친구가 됐어요 🎉', already_friends: '이미 친구예요', already_sent: '이미 신청했어요', self: '내 코드예요', not_found: '없는 코드예요' }[data] || '처리했어요');
      if (data === 'sent' || data === 'accepted') viewFriends({ tab: 'friends' });
    };
    return h('div', { class: 'stack' },
      h('form', { class: 'card', onsubmit: send },
        h('p', { class: 'label' }, '친구 코드로 신청하기'),
        h('div', { class: 'inline' }, code, h('button', { class: 'btn primary', type: 'submit' }, '신청'))),
      incoming.length > 0 && h('section', { class: 'card' },
        h('p', { class: 'label' }, '받은 친구 신청'),
        incoming.map((f) => h('div', { class: 'person' },
          h('span', null, f.req?.nickname || '알 수 없음'),
          h('div', { class: 'person-actions' },
            h('button', { class: 'btn small primary', onclick: async () => { const { error } = await sb.rpc('accept_friend_request', { p_id: f.id }); if (error) return toast(friendlyError(error)); toast('친구가 됐어요 🎉'); viewFriends({ tab: 'friends' }); } }, '수락'),
            h('button', { class: 'btn small ghost', onclick: async () => { await sb.from('friendships').delete().eq('id', f.id); viewFriends({ tab: 'friends' }); } }, '거절'))))),
      h('section', { class: 'card' },
        h('p', { class: 'label' }, `내 친구 ${friends.length}`),
        friends.length === 0 && h('p', { class: 'muted small' }, '친구 코드나 초대 링크를 보내서 친구를 만들어 보세요.'),
        friends.map((f) => {
          const p = other(f);
          return h('div', { class: 'person' },
            h('span', null, p?.nickname || '알 수 없음'),
            h('div', { class: 'person-actions' },
              h('button', { class: 'btn small primary', onclick: () => giftSheet(p) }, '🎁 선물'),
              h('button', { class: 'btn small ghost', onclick: async () => { if (!confirm(`${p?.nickname}와 친구를 끊을까요?`)) return; await sb.from('friendships').delete().eq('id', f.id); viewFriends({ tab: 'friends' }); } }, '끊기')));
        })),
      outgoing.length > 0 && h('section', { class: 'card' },
        h('p', { class: 'label' }, '보낸 신청 (기다리는 중)'),
        outgoing.map((f) => h('div', { class: 'person' },
          h('span', { class: 'muted' }, f.adr?.nickname || '알 수 없음'),
          h('button', { class: 'btn small ghost', onclick: async () => { await sb.from('friendships').delete().eq('id', f.id); viewFriends({ tab: 'friends' }); } }, '취소')))),
    );
  }

  function groupsPane() {
    const name = h('input', { maxlength: '20', placeholder: '예: 우리반, 동아리' });
    const code = h('input', { maxlength: '8', placeholder: '초대 코드 8자리', autocapitalize: 'characters', class: 'code-input' });
    return h('div', { class: 'stack' },
      h('section', { class: 'card' },
        h('p', { class: 'label' }, `내 그룹 ${groups.length}`),
        groups.length === 0 && h('p', { class: 'muted small' }, '그룹을 만들거나 초대 코드로 들어가 보세요.'),
        groups.map((g) => h('a', { class: 'person link-row', href: `/g/${g.id}`, 'data-link': true },
          h('span', null, g.name),
          h('span', { class: 'muted small' }, `${g.group_members?.[0]?.count ?? ''}명 →`)))),
      h('form', {
        class: 'card',
        onsubmit: async (e) => {
          e.preventDefault();
          if (!name.value.trim()) return name.focus();
          const { data, error } = await sb.rpc('create_group', { p_name: name.value.trim() });
          if (error) return toast(error.message === 'too_many_groups' ? '그룹은 10개까지 만들 수 있어요' : friendlyError(error));
          toast('그룹을 만들었어요 🎉');
          nav(`/g/${data[0].id}`);
        },
      },
        h('p', { class: 'label' }, '새 그룹 만들기'),
        h('div', { class: 'inline' }, name, h('button', { class: 'btn primary', type: 'submit' }, '만들기'))),
      h('form', {
        class: 'card',
        onsubmit: (e) => { e.preventDefault(); if (code.value.trim()) viewFriends({ joinCode: code.value.trim() }); },
      },
        h('p', { class: 'label' }, '초대 코드로 들어가기'),
        h('div', { class: 'inline' }, code, h('button', { class: 'btn', type: 'submit' }, '참여'))),
    );
  }
}

function editNickname(me) {
  const v = prompt('새 이름 (20자까지)', me.profile.nickname);
  if (!v || !v.trim() || v.trim() === me.profile.nickname) return;
  sb.from('profiles').update({ nickname: v.trim().slice(0, 20) }).eq('id', me.uid).then(({ error }) => {
    if (error) return toast(friendlyError(error));
    toast('이름을 바꿨어요');
    viewFriends();
  });
}

/* ---------------- 그룹 화면 ---------------- */
export async function viewGroup(id) {
  setMeta('그룹');
  loading();
  let me;
  try { me = await getMe(); } catch (err) { return errorView(err, () => viewGroup(id)); }
  if (!me.profile) return viewSetup({});
  const [gRes, mRes] = await Promise.all([
    sb.from('groups').select('id,name,invite_code,owner_id').eq('id', id).maybeSingle(),
    sb.from('group_members').select('user_id,joined_at,p:profiles(id,nickname)').eq('group_id', id).order('joined_at'),
  ]);
  if (gRes.error || mRes.error) return errorView(gRes.error || mRes.error, () => viewGroup(id));
  const g = gRes.data;
  if (!g) {
    return render(h('section', { class: 'card center' },
      h('p', { class: 'big-emoji' }, '🔐'),
      h('h1', { class: 'owner' }, '들어갈 수 없는 그룹이에요'),
      h('p', { class: 'muted' }, '초대 링크나 초대 코드로 먼저 참여해 주세요.'),
      h('a', { class: 'btn primary', href: '/friends', 'data-link': true }, 'IZ FRIENDS로')));
  }
  setMeta(g.name);
  const invite = `${location.origin}/join/${g.invite_code}`;
  const isOwner = g.owner_id === me.uid;

  render(
    h('section', { class: 'card center' },
      h('p', { class: 'eyebrow' }, 'IZ GROUP'),
      h('h1', { class: 'owner' }, g.name),
      h('p', { class: 'muted small' }, `${mRes.data.length}명 · 초대 코드 `, h('b', null, g.invite_code)),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => copyText(g.invite_code, '초대 코드를 복사했어요') }, '코드 복사'),
        h('button', { class: 'btn primary', onclick: () => shareLink(invite, `DEAR IZ "${g.name}" 그룹에 초대할게 🎁`) }, '초대 링크'))),
    h('section', { class: 'card' },
      h('p', { class: 'label' }, '멤버'),
      mRes.data.map((m) => h('div', { class: 'person' },
        h('span', null, m.p?.nickname || '알 수 없음', m.user_id === g.owner_id && h('span', { class: 'tag' }, '방장'), m.user_id === me.uid && h('span', { class: 'tag soft' }, '나')),
        m.user_id !== me.uid && h('button', { class: 'btn small primary', onclick: () => giftSheet(m.p) }, '🎁 선물')))),
    h('div', { class: 'row' },
      h('a', { class: 'btn', href: '/friends', 'data-link': true }, '← 돌아가기'),
      isOwner
        ? h('button', { class: 'btn ghost danger', onclick: async () => { if (!confirm('그룹을 없앨까요? 멤버 모두에게서 사라져요.')) return; await sb.from('groups').delete().eq('id', g.id); toast('그룹을 없앴어요'); nav('/friends'); } }, '그룹 없애기')
        : h('button', { class: 'btn ghost danger', onclick: async () => { if (!confirm('그룹에서 나갈까요?')) return; await sb.from('group_members').delete().eq('group_id', g.id).eq('user_id', me.uid); toast('그룹에서 나왔어요'); nav('/friends'); } }, '그룹 나가기')),
  );
}

/* ---------------- 선물 보내기 시트 ---------------- */
export function giftSheet(person) {
  if (!person?.id) return;
  let chosen = 'gift';
  const msg = h('textarea', { maxlength: '300', rows: '4', placeholder: '짧은 쪽지를 써 주세요' });
  const count = h('span', { class: 'counter' }, '0 / 300');
  msg.addEventListener('input', () => { count.textContent = `${msg.value.length} / 300`; });
  const grid = h('div', { class: 'gift-grid', role: 'radiogroup', 'aria-label': '선물 고르기' }, GIFTS.map((g) =>
    h('button', {
      type: 'button', class: `gift-pick ${g.key === chosen ? 'on' : ''}`, role: 'radio', 'aria-checked': String(g.key === chosen), 'aria-label': g.name,
      onclick: (e) => {
        chosen = g.key;
        grid.querySelectorAll('.gift-pick').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-checked', 'false'); });
        e.currentTarget.classList.add('on'); e.currentTarget.setAttribute('aria-checked', 'true');
      },
    }, h('span', null, g.emoji), h('small', null, g.name))));
  const sendBtn = h('button', { class: 'btn primary', type: 'submit' }, '선물 보내기');
  const close = () => { back.classList.remove('show'); setTimeout(() => back.remove(), 250); };
  const sheet = h('form', {
    class: 'sheet',
    onsubmit: async (e) => {
      e.preventDefault();
      if (!msg.value.trim()) return msg.focus();
      sendBtn.disabled = true;
      const { error } = await sb.from('gifts').insert({ recipient: person.id, gift_key: chosen, message: msg.value.trim() });
      if (error) {
        sendBtn.disabled = false;
        return toast(error.code === '42501' ? '친구이거나 같은 그룹인 사람에게만 선물할 수 있어요' : friendlyError(error));
      }
      close();
      toast(`${person.nickname}에게 ${GIFT[chosen].emoji} 선물을 보냈어요`);
    },
  },
    h('p', { class: 'eyebrow' }, 'IZ GIFT'),
    h('h2', { class: 'owner' }, `To. ${person.nickname}`),
    grid, msg, count, sendBtn,
    h('button', { class: 'btn ghost', type: 'button', onclick: () => close() }, '닫기'));
  const back = h('div', { class: 'sheet-back', onclick: (e) => { if (e.target === back) close(); } }, sheet);
  document.body.append(back);
  requestAnimationFrame(() => back.classList.add('show'));
  setTimeout(() => msg.focus(), 300);
}
