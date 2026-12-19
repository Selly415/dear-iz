import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

// 익명 로그인 세션은 이 브라우저의 localStorage에만 저장됨 → "만든 브라우저에서만 주인"
export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'dear-iz-auth',
  },
});
