// Supabase(PostgREST RPC) 저장소 구현. supabase/setup.sql의 vc_* 함수만 호출한다.
import { AppError } from './errors.js';

const RPC_TIMEOUT_MS = 10_000;

export function createSupabaseRepo({ url, key, fetchImpl = globalThis.fetch.bind(globalThis) }) {
  if (!url || !key) throw new AppError('SERVER', { detail: 'Supabase URL/key가 설정되지 않았습니다' });
  const base = `${url.replace(/\/+$/, '')}/rest/v1/rpc`;
  const headers = Object.freeze({
    'Content-Type': 'application/json',
    apikey: key,
    Authorization: `Bearer ${key}`,
  });

  const rpc = async (fn, args = {}) => {
    let response;
    try {
      response = await fetchImpl(`${base}/${fn}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
      });
    } catch (cause) {
      throw new AppError('NETWORK', { cause });
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new AppError('SERVER', { detail: `${fn} → HTTP ${response.status} ${detail.slice(0, 300)}` });
    }
    let data;
    try {
      data = await response.json();
    } catch (cause) {
      throw new AppError('SERVER', { cause, detail: `${fn} → 응답을 해석할 수 없습니다` });
    }
    if (data && typeof data === 'object' && !Array.isArray(data) && data.error) throw new AppError(data.error);
    return data;
  };

  return Object.freeze({
    isDemo: false,
    getState: () => rpc('vc_get_state'),
    join: ({ name, pin, guest = false, joinCode = '' }) => rpc('vc_join', {
      p_name: name, p_pin: pin, p_guest: guest, p_join_code: joinCode || null,
    }),
    me: (token) => rpc('vc_me', { p_token: token }),
    submitEvaluation: (token, { projectId, scores, comment }) => rpc('vc_submit_evaluation', {
      p_token: token, p_project_id: projectId, p_scores: scores, p_comment: comment,
    }),
    myEvaluations: (token) => rpc('vc_my_evaluations', { p_token: token }),
    sendReaction: (token, { projectId, emoji }) => rpc('vc_send_reaction', {
      p_token: token, p_project_id: projectId, p_emoji: emoji,
    }),
    myReport: (token) => rpc('vc_my_report', { p_token: token }),
    dashboard: () => rpc('vc_dashboard'),
    admin: Object.freeze({
      verify: (code) => rpc('vc_admin_verify', { p_code: code }),
      setJoinCode: (code, enabled) => rpc('vc_admin_set_join_code', { p_code: code, p_enabled: enabled }),
      setCurrent: (code, projectId) => rpc('vc_admin_set_current', { p_code: code, p_project_id: projectId }),
      setTimer: (code, seconds) => rpc('vc_admin_set_timer', { p_code: code, p_seconds: seconds }),
      setResultsOpen: (code, open) => rpc('vc_admin_set_results_open', { p_code: code, p_open: open }),
      getAll: (code) => rpc('vc_admin_get_all', { p_code: code }),
      resetPin: (code, participantId) => rpc('vc_admin_reset_pin', { p_code: code, p_participant_id: participantId }),
      removeGuest: (code, participantId) => rpc('vc_admin_remove_guest', { p_code: code, p_participant_id: participantId }),
      resetData: (code, scope) => rpc('vc_admin_reset_data', { p_code: code, p_scope: scope }),
    }),
  });
}
