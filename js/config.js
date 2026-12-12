// 사이트 설정. Supabase 값을 비워 두면 "데모 모드"(이 브라우저에만 저장)로 동작합니다.
//
// supabaseKey에는 Supabase의 공개용 키(anon / publishable)만 넣으세요.
// 이 키는 브라우저에 노출되어도 되도록 설계된 키이며, 테이블은 RLS로 잠겨 있어
// supabase/setup.sql의 vc_* 함수로만 접근할 수 있습니다. service_role(secret) 키는 절대 넣지 마세요.

export const CONFIG = Object.freeze({
  supabaseUrl: '',
  supabaseKey: '',

  event: Object.freeze({
    title: 'VIBE CODING',
    titleAccent: 'SHOWCASE',
    subtitle: '14주차 · 바이브코딩 결과물 발표회',
    tagline: '말로 만든 26개의 서비스, 지금 무대에 오릅니다.',
  }),

  pollMs: 3000, // 현장 상태를 새로 받아오는 주기
  timerPresets: Object.freeze([180, 300, 420]), // 진행자 타이머 버튼(초)
});
