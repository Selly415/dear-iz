// IZ MOMENTS 결과를 인스타 스토리/피드용 이미지(1080×1350)로 만들기
const DISPLAY = '"DearFromsol", sans-serif';
const LETTER = '"DearFromsol", sans-serif';
const FONT = '"DearFromsol", -apple-system, "Apple SD Gothic Neo", sans-serif';

function textOn(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#1D2B53' : '#FFFFFF';
}

export async function saveResultImage({ title, top, palette, total }) {
  try {
    await Promise.all([
            document.fonts.load(`400 40px ${LETTER}`, `DEAR IZ ${title}의 12월 나의 IZ 색 통의 편지와 색이 모였어요 0123456789`),
    ]);
  } catch { /* 폰트 못 불러와도 기본 글꼴로 그림 */ }
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');

  g.fillStyle = '#FBF7F0';
  g.fillRect(0, 0, W, H);

  g.fillStyle = '#1D2B53';
  g.textAlign = 'center';
  g.font = `400 84px ${LETTER}`;
  g.fillText('🎁 DEAR IZ', W / 2, 140);
  g.font = `400 34px ${DISPLAY}`;
  g.fillStyle = '#6B7390';
  g.fillText('IZ MOMENTS', W / 2, 196);

  // 결과 원
  const cx = W / 2, cy = 610, R = 290;
  g.save();
  g.shadowColor = 'rgba(29,43,83,.18)';
  g.shadowBlur = 60;
  g.shadowOffsetY = 24;
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fillStyle = top.hex; g.fill();
  g.restore();
  g.lineWidth = 4; g.strokeStyle = 'rgba(29,43,83,.08)';
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();

  g.fillStyle = textOn(top.hex);
  g.font = `400 72px ${FONT}`;
  g.fillText('나의 IZ 색', cx, cy + 24);

  // 이름
  g.fillStyle = '#1D2B53';
  g.font = `400 64px ${LETTER}`;
  const name = title.length > 14 ? title.slice(0, 13) + '…' : title;
  g.fillText(`${name}의 12월`, W / 2, 1010);
  g.font = `500 32px ${FONT}`;
  g.fillStyle = '#6B7390';
  g.fillText(`${total}통의 편지와 색이 모였어요`, W / 2, 1066);

  // 분포 막대
  const bx = 140, by = 1130, bw = W - 280, bh = 44;
  const sum = palette.reduce((s, r) => s + Number(r.votes), 0) || 1;
  g.save();
  g.beginPath(); g.roundRect(bx, by, bw, bh, bh / 2); g.clip();
  let x = bx;
  for (const r of palette) {
    const w = (Number(r.votes) / sum) * bw;
    g.fillStyle = r.hex; g.fillRect(x, by, w + 1, bh); x += w;
  }
  g.restore();

  g.fillStyle = '#9AA0B8';
  g.font = `500 26px ${FONT}`;
  g.fillText(location.host, W / 2, 1270);

  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const file = new File([blob], 'dear-iz.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'DEAR IZ' }); return; }
    catch (e) { if (e?.name === 'AbortError') return; /* 그 밖의 오류는 다운로드로 */ }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'dear-iz.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
