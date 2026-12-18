// Supabase 클라이언트 (브라우저용, 읽기 전용 권한)
// 값은 .env에서 읽음: VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY
// publishable(anon) 키는 공개돼도 되는 키이며, RLS로 SELECT만 허용됨
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

if (!url || !key) {
  console.warn("Supabase 환경변수(VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY)가 없어 예시 데이터만 표시됩니다.");
}

export const supabase = createClient<Database>(url, key, {
  auth: { persistSession: false }, // 로그인 기능 없음
});
