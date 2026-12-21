// ☰ 옆 메뉴 — 스킨 고르기 · 우체통 이름 · 친구용 이름 바꾸기
import { sb } from './supabase.js';
import { h } from './dom.js';
import { setBackground } from './rolling.js';
import { toast, friendlyError, route } from './main.js';

export const SKINS = [
  { key: 'basic', name: '기본', desc: 'IZ PALETTE 색 공', swatch: ['#FBF7F0', '#FFC857', '#E63946', '#8EC5FF'] },
  { key: 'christmas', name: '크리스마스', desc: '트리 장식이 데굴데굴', swatch: ['#FFF7EF', '#C8102E', '#1F6B45', '#C9A227'] },
  { key: 'snow', name: '눈', desc: '하얀 눈이 펑펑', swatch: ['#EEF5FC', '#FFFFFF', '#8EB6DE', '#1D3557'] },
];
const THEME = { basic: '#FBF7F0', christmas: '#FFF7EF', snow: '#EEF5FC' };

export function getSkin() {
  try { const s = localStorage.getItem('dear-iz:skin'); return SKINS.some((k) => k.key === s) ? s : 'basic'; }
  catch { return 'basic'; }
}

export function applySkin(skin, { animate = true } = {}) {
  document.body.dataset.skin = skin;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME[skin]);
  try { localStorage.setItem('dear-iz:skin', skin); } catch { /* 저장 불가 */ }
  if (animate) setBackground(skin);
}

export async function openDrawer() {
  const close = () => { back.classList.remove('show'); setTimeout(() => back.remove(), 250); };

  const skinList = h('div', { class: 'skin-list', role: 'radiogroup', 'aria-label': '스킨' },
    SKINS.map((s) => h('button', {
      type: 'button', role: 'radio', class: `skin-card ${getSkin() === s.key ? 'on' : ''}`,
      'aria-checked': String(getSkin() === s.key),
      onclick: (e) => {
        applySkin(s.key);
        skinList.querySelectorAll('.skin-card').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-checked', 'false'); });
        e.currentTarget.classList.add('on'); e.currentTarget.setAttribute('aria-checked', 'true');
      },
    },
      h('span', { class: 'skin-swatch', 'aria-hidden': 'true' }, s.swatch.map((c) => h('i', { style: { background: c } }))),
      h('span', { class: 'skin-name' }, s.name),
      h('span', { class: 'skin-desc' }, s.desc))));

  const names = h('div', { class: 'stack-sm' }, h('p', { class: 'muted small' }, '불러오는 중…'));

  const panel = h('aside', { class: 'drawer', role: 'dialog', 'aria-label': '메뉴' },
    h('div', { class: 'drawer-head' },
      h('p', { class: 'logo' }, '🎁 DEAR IZ'),
      h('button', { class: 'icon-btn', 'aria-label': '메뉴 닫기', onclick: close }, '✕')),
    h('p', { class: 'eyebrow' }, 'SKIN'),
    skinList,
    h('p', { class: 'eyebrow' }, 'NAME'),
    names,
    h('nav', { class: 'drawer-links' },
      h('a', { href: '/', 'data-link': true, onclick: close }, '🏠 홈 · 내 우체통'),
      h('a', { href: '/friends', 'data-link': true, onclick: close }, '👥 IZ FRIENDS')));
  const back = h('div', { class: 'drawer-back', onclick: (e) => { if (e.target === back) close(); } }, panel);
  document.body.append(back);
  requestAnimationFrame(() => back.classList.add('show'));

  // 이름 바꾸기 (이 브라우저에 있는 것만)
  const { data: { session } } = await sb.auth.getSession();
  const [boxRes, profRes] = session
    ? await Promise.all([
        sb.from('mailboxes').select('id,title').maybeSingle(),
        sb.from('profiles').select('id,nickname').eq('id', session.user.id).maybeSingle(),
      ])
    : [{ data: null }, { data: null }];
  names.replaceChildren(
    nameField('내 우체통 이름', boxRes.data?.title, 30, async (v) =>
      sb.from('mailboxes').update({ title: v }).eq('id', boxRes.data.id)),
    nameField('IZ FRIENDS 이름', profRes.data?.nickname, 20, async (v) =>
      sb.from('profiles').update({ nickname: v }).eq('id', profRes.data.id)),
  );
  if (!boxRes.data && !profRes.data) {
    names.append(h('p', { class: 'muted small' }, '이 브라우저에는 아직 우체통이나 IZ FRIENDS 이름이 없어요.'));
  }
}

function nameField(label, value, max, save) {
  if (value == null) return null;
  const input = h('input', { value, maxlength: String(max), 'aria-label': label });
  const btn = h('button', { class: 'btn small primary', type: 'submit' }, '저장');
  return h('form', {
    class: 'name-field',
    onsubmit: async (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) return input.focus();
      btn.disabled = true;
      const { error } = await save(v);
      btn.disabled = false;
      if (error) return toast(friendlyError(error));
      toast(`${label}을 바꿨어요`);
      route(); // 지금 화면에도 바로 반영
    },
  }, h('label', { class: 'label' }, label), h('div', { class: 'inline' }, input, btn));
}
