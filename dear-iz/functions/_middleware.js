// Cloudflare Pages Function — 모든 HTML 응답에 대해
//  1) og:url / og:image 를 실제 배포 주소 기준 절대경로로 바꿈 (카카오톡·인스타 미리보기용)
//  2) /to/:slug 링크는 "Dear ○○ · DEAR IZ" 로 제목·설명을 바꿔서 카톡 미리보기에 이름이 보이게 함
//  3) 개인 우체통·IZ MOMENTS 페이지는 검색엔진에 안 뜨게 noindex
//
// 편지 본문·색은 절대 읽지 않음: get_mailbox(우체통 이름 + 편지 수)만 호출

const DEFAULT_URL = 'https://ddtgyygjctfxmnwmaupd.supabase.co';
const DEFAULT_KEY = 'sb_publishable_Isfu3Ph3DJdEVJEEvv08pQ_DTZVu3Lz';

async function fetchMailbox(env, slug) {
  const base = env.SUPABASE_URL || DEFAULT_URL;
  const key = env.SUPABASE_PUBLISHABLE_KEY || DEFAULT_KEY;
  try {
    const res = await fetch(`${base}/rest/v1/rpc/get_mailbox?p_slug=${encodeURIComponent(slug)}`, {
      headers: { apikey: key, Accept: 'application/json' },
      cf: { cacheTtl: 300, cacheEverything: true },
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return rows?.[0] || null;
  } catch {
    return null; // 실패해도 기본 미리보기로 페이지는 정상 표시
  }
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const response = await next();
  const type = response.headers.get('content-type') || '';
  if (request.method !== 'GET' || !type.includes('text/html')) return response;

  const url = new URL(request.url);
  const origin = url.origin;
  const path = url.pathname.replace(/\/+$/, '') || '/';

  let title = null;
  let desc = null;
  let noindex = false;

  const m = path.match(/^\/to\/([A-Za-z0-9]{4,32})$/);
  if (m) {
    noindex = true;
    const box = await fetchMailbox(env, m[1]);
    if (box) {
      // 속성값에 들어가므로 따옴표·꺾쇠 같은 문자는 빼서 안전하게
      const name = String(box.title).replace(/[<>"'&`]/g, '').slice(0, 30) || '친구';
      title = `Dear ${name} 🎁 DEAR IZ`;
      desc = `${name}에게 편지와 색을 보내주세요. 12월 31일 자정에 열려요.`;
    }
  } else if (/^\/add\/[A-Za-z0-9]{4,12}$/.test(path)) {
    noindex = true;
    title = 'DEAR IZ 🎁 친구 신청이 왔어요';
    desc = '링크를 누르면 DEAR IZ에서 바로 친구가 될 수 있어요.';
  } else if (/^\/join\/[A-Za-z0-9]{4,12}$/.test(path)) {
    noindex = true;
    title = 'DEAR IZ 🎁 그룹에 초대받았어요';
    desc = '링크를 누르면 그룹에 들어가서 선물과 쪽지를 주고받을 수 있어요.';
  } else if (path !== '/') {
    noindex = true;
  }

  let rw = new HTMLRewriter()
    .on('meta[property="og:url"], link[rel="canonical"]', {
      element(el) {
        const attr = el.tagName === 'link' ? 'href' : 'content';
        el.setAttribute(attr, origin + (noindex ? path : '/'));
      },
    })
    .on('meta[property="og:image"], meta[name="twitter:image"]', {
      element(el) {
        const c = el.getAttribute('content');
        if (c && c.startsWith('/')) el.setAttribute('content', origin + c);
      },
    });

  if (title) {
    rw = rw
      .on('title', { element(el) { el.setInnerContent(title); } })
      .on('meta[property="og:title"], meta[name="twitter:title"]', { element(el) { el.setAttribute('content', title); } })
      .on('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]', {
        element(el) { el.setAttribute('content', desc); },
      });
  }
  if (noindex) {
    rw = rw.on('head', { element(el) { el.append('<meta name="robots" content="noindex, nofollow" />', { html: true }); } });
  }

  const out = new Response(rw.transform(response).body, response);
  if (noindex) out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  // HTML은 항상 새로 받게 (JS/CSS는 해시 파일명이라 오래 캐시)
  out.headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
  return out;
}
