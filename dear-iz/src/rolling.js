// 배경 효과 — 스킨마다 다름
//  기본       : IZ PALETTE 색 공이 굴러다님
//  크리스마스 : 오너먼트(트리 장식 공)가 굴러다님
//  눈         : 눈송이가 내림
import { IZ_PALETTE } from './config.js';

const ORNAMENTS = ['#C8102E', '#1F6B45', '#C9A227', '#8E1B2B', '#2E8B57', '#E9D9B5', '#C8102E', '#1F6B45', '#C9A227', '#B22234', '#3F7D58'];

let layer = null;
let items = [];
let mode = 'balls';
let raf = 0;
let last = 0;
let W = innerWidth;
let H = innerHeight;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function makeBalls(colors, ornament) {
  return colors.map((hex, i) => {
    const r = 18 + ((i * 37) % 5) * 7 + (W > 700 ? 10 : 0);
    const el = document.createElement('i');
    el.className = ornament ? 'ornament' : '';
    el.style.cssText = `width:${r * 2}px;height:${r * 2}px;background:${hex}`;
    layer.append(el);
    const a = Math.random() * Math.PI * 2;
    const sp = 0.25 + Math.random() * 0.35;
    return { el, r, x: r + Math.random() * (W - 2 * r), y: r + Math.random() * (H - 2 * r), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rot: Math.random() * 360 };
  });
}

function makeFlakes() {
  const n = W > 700 ? 70 : 42;
  return Array.from({ length: n }, () => {
    const r = 2 + Math.random() * 4.5;
    const el = document.createElement('i');
    el.className = 'flake';
    el.style.cssText = `width:${r * 2}px;height:${r * 2}px;opacity:${0.55 + Math.random() * 0.45}`;
    layer.append(el);
    return { el, r, x: Math.random() * W, y: Math.random() * H, vy: 0.35 + r * 0.12, sway: Math.random() * Math.PI * 2, swaySp: 0.01 + Math.random() * 0.02, rot: 0 };
  });
}

function draw(b) {
  b.el.style.transform = `translate3d(${b.x - b.r}px,${b.y - b.r}px,0) rotate(${b.rot}deg)`;
}

function step(now) {
  const dt = Math.min(3, (now - last) / 16.67);
  last = now;
  for (const b of items) {
    if (mode === 'snow') {
      b.sway += b.swaySp * dt;
      b.y += b.vy * dt;
      b.x += Math.sin(b.sway) * 0.4 * dt;
      if (b.y > H + b.r) { b.y = -b.r; b.x = Math.random() * W; }
      if (b.x < -b.r) b.x = W + b.r;
      if (b.x > W + b.r) b.x = -b.r;
    } else {
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx); }
      if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx); }
      if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy); }
      if (b.y > H - b.r) { b.y = H - b.r; b.vy = -Math.abs(b.vy); }
      // 굴러간 거리 / 반지름 = 회전각
      b.rot += ((Math.hypot(b.vx, b.vy) * dt) / b.r) * (180 / Math.PI) * (b.vx >= 0 ? 1 : -1);
    }
    draw(b);
  }
  raf = requestAnimationFrame(step);
}

/** 스킨에 맞는 배경 효과로 바꾸기 */
export function setBackground(skin) {
  if (!layer) return;
  cancelAnimationFrame(raf);
  layer.replaceChildren();
  if (skin === 'snow') {
    mode = 'snow';
    items = makeFlakes();
  } else if (skin === 'christmas') {
    mode = 'balls';
    items = makeBalls(ORNAMENTS, true);
  } else {
    mode = 'balls';
    // 흰색(iz01)은 배경과 겹쳐 얼룩처럼 보여서 뺌
    items = makeBalls(IZ_PALETTE.filter((c) => c.key !== 'iz01').map((c) => c.hex), false);
  }
  items.forEach(draw);
  if (reduce) return;
  last = performance.now();
  raf = requestAnimationFrame(step);
}

export function startRolling(skin) {
  layer = document.createElement('div');
  layer.className = 'rolling';
  layer.setAttribute('aria-hidden', 'true');
  document.body.prepend(layer);
  addEventListener('resize', () => { W = innerWidth; H = innerHeight; });
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf);
    if (document.visibilityState === 'visible' && !reduce) { last = performance.now(); raf = requestAnimationFrame(step); }
  });
  setBackground(skin);
}
