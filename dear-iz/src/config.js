// Supabase 공개용(publishable) 키는 브라우저에 노출돼도 되는 키예요.
// 데이터 보호는 DB의 RLS가 담당합니다. (secret 키는 절대 여기에 넣지 마세요)
export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://ddtgyygjctfxmnwmaupd.supabase.co';
export const SUPABASE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_Isfu3Ph3DJdEVJEEvv08pQ_DTZVu3Lz';

// DB가 응답하기 전 화면에 쓰는 기본 공개 시각. 실제 기준은 DB의 app_config.reveal_at
export const FALLBACK_REVEAL_AT = '2027-01-01T00:00:00+09:00';
export const FALLBACK_CLOSE_AT = '2027-01-07T00:00:00+09:00';

// IZ PALETTE — DB의 iz_palette 테이블과 같은 값 (색을 바꾸면 둘 다 바꾸세요)
export const IZ_PALETTE = [
  { key: 'iz01', hex: '#F4F6FB' },
  { key: 'iz02', hex: '#FFC857' },
  { key: 'iz03', hex: '#FF8A3D' },
  { key: 'iz04', hex: '#E63946' },
  { key: 'iz05', hex: '#8E2A4A' },
  { key: 'iz06', hex: '#7B4B3A' },
  { key: 'iz07', hex: '#2D6A4F' },
  { key: 'iz08', hex: '#7FD1B9' },
  { key: 'iz09', hex: '#8EC5FF' },
  { key: 'iz10', hex: '#B69CFF' },
  { key: 'iz11', hex: '#1D2B53' },
  { key: 'iz12', hex: '#D4AF37' },
];
export const HEX = Object.fromEntries(IZ_PALETTE.map((c) => [c.key, c.hex]));
