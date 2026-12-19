// 배경에서 IZ PALETTE 색 공이 굴러다니는 효과
// - 벽에 부딪히면 튕기고, 움직인 거리만큼 회전해서 "굴러가는" 느낌
// - 화면이 안 보이면 멈추고, 동작 줄이기 설정이면 가만히 둠
import { IZ_PALETTE } from './config.js';

export function startRolling() {
  const layer = document.createElement('div');
  layer.className = 'rolling';
  layer.setAttribute('aria-hidden', 'true');
  document.body.prepend(layer);

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = innerWidth, H = innerHeight;
  // 흰색(iz01)은 배경과 겹쳐 얼룩처럼 보여서 버블에서 뺌
  const balls = IZ_PALETTE.filter((c) => c.key !== 'iz01').map((c, i) => {
    const r = 18 + ((i * 37) % 5) * 7 + (W > 700 ? 10 : 0);
    const el = document.createElement('i');
    el.style.cssText = `width:${r * 2}px;height:${r * 2}px;background:${c.hex}`;
    layer.append(el);
    const a = Math.random() * Math.PI * 2;
    const sp = 0.25 + Math.random() * 0.35; // px / frame
    return { el, r, x: r + Math.random() * (W - 2 * r), y: r + Math.random() * (H - 2 * r), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rot: Math.random() * 360 };
  });

  const draw = (b) => { b.el.style.transform = `translate3d(${b.x - b.r}px,${b.y - b.r}px,0) rotate(${b.rot}deg)`; };
  balls.forEach(draw);
  if (reduce) return;

  addEventListener('resize', () => { W = innerWidth; H = innerHeight; });

  let last = performance.now(), raf = 0;
  function step(now) {
    const dt = Math.min(3, (now - last) / 16.67);
    last = now;
    for (const b of balls) {
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx); }
      if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx); }
      if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy); }
      if (b.y > H - b.r) { b.y = H - b.r; b.vy = -Math.abs(b.vy); }
      // 굴러간 거리 / 반지름 = 회전각(라디안), 오른쪽으로 가면 시계방향
      const dist = Math.hypot(b.vx, b.vy) * dt;
      b.rot += (dist / b.r) * (180 / Math.PI) * (b.vx >= 0 ? 1 : -1);
      draw(b);
    }
    raf = requestAnimationFrame(step);
  }
  raf = requestAnimationFrame(step);
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf);
    if (document.visibilityState === 'visible') { last = performance.now(); raf = requestAnimationFrame(step); }
  });
}
