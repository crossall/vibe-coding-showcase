// 앱 시작점: 저장소 선택 → 상태 저장소 → 현장 상태 폴링 → 라우팅
import { CONFIG } from './config.js';
import { PROJECTS } from './data/projects.js';
import { createStore } from './app/store.js';
import { parseRoute, href } from './app/router.js';
import { createShell } from './app/shell.js';
import { createSupabaseRepo } from './services/supabaseRepo.js';
import { createLocalRepo } from './services/localRepo.js';
import { createSessionStore } from './services/session.js';
import { messageFor, isAuthError } from './services/errors.js';
import { clockOffsetMs, diffReactions } from './domain/live.js';
import { h, pad2 } from './ui/dom.js';
import { createToaster } from './ui/toast.js';
import { createReactionLayer } from './ui/reactions.js';
import { hideTooltip } from './ui/charts.js';
import { openJoinModal } from './ui/joinModal.js';
import { renderHome } from './views/home.js';
import { renderProject } from './views/project.js';
import { renderDashboard } from './views/dashboard.js';
import { renderReport, renderAdminReport, renderAdminReports } from './views/report.js';
import { renderStage } from './views/stage.js';
import { renderHost } from './views/host.js';

const TICK_MS = 250;
const REACTION_BURST = 12;
const OWN_REACTION_TTL_MS = 8000;
const VIEWS = Object.freeze({
  home: renderHome,
  project: renderProject,
  dashboard: renderDashboard,
  report: renderReport,
  adminReport: renderAdminReport,
  adminReports: renderAdminReports,
  stage: renderStage,
  host: renderHost,
});

const createRepo = () => (CONFIG.supabaseUrl && CONFIG.supabaseKey
  ? createSupabaseRepo({ url: CONFIG.supabaseUrl, key: CONFIG.supabaseKey })
  : createLocalRepo({ projects: PROJECTS, storage: window.localStorage }));

function start() {
  const repo = createRepo();
  const sessionStore = createSessionStore({ local: window.localStorage, session: window.sessionStorage });
  const store = createStore({
    session: sessionStore.load(),
    live: null,
    liveOk: true,
    clockOffset: 0,
    myEvals: {},
    myEvalsLoaded: false,
    adminCode: sessionStore.loadAdminCode(),
    joinCode: '', // 무대 화면 QR로 들어오면 채워진다
  });

  const app = document.getElementById('app');
  const toastRoot = h('div', { class: 'toasts', 'aria-live': 'polite' });
  const reactionRoot = h('div', { class: 'reaction-layer', 'aria-hidden': 'true' });
  const modalRoot = h('div', { class: 'modal-root' });
  const toast = createToaster(toastRoot);
  const reactions = createReactionLayer(reactionRoot);
  const projectsById = new Map(PROJECTS.map((p) => [p.id, p]));

  let tickListeners = [];
  let ownPending = []; // 내가 방금 보낸 리액션 { emoji, at }: 이미 화면에 띄웠으므로 서버 집계에서 한 번 빼 준다
  let myEvalsInFlight = false;
  let myEvalsAgain = false;
  let myEvalsVersion = 0; // 이 기기에서 평가를 낼 때마다 올린다. 그보다 먼저 출발한 조회 결과는 낡은 것.

  const serverNow = () => Date.now() + store.getState().clockOffset;
  const currentToken = () => store.getState().session?.token ?? null;
  const clearSession = () => {
    sessionStore.clear();
    store.setState({ session: null, myEvals: {}, myEvalsLoaded: false });
  };

  const actions = {
    openJoin: () => openJoinModal(ctx),
    /** 같은 사람이 다시 확인된 경우에는 이미 불러온 내 평가를 지우지 않는다. */
    setSession(session) {
      const sameUser = store.getState().session?.participant.id === session.participant.id;
      sessionStore.save(session);
      store.setState(sameUser ? { session } : { session, myEvals: {}, myEvalsLoaded: false });
      if (!sameUser || !store.getState().myEvalsLoaded) actions.refreshMyEvals();
    },
    logout() {
      clearSession();
      toast.show('나갔어요. 다시 입장할 수 있어요.');
    },
    setAdminCode(code) {
      if (code) sessionStore.saveAdminCode(code);
      else sessionStore.clearAdminCode();
      store.setState({ adminCode: code });
    },
    /** 오류를 사용자에게 알리고, 입장 정보가 만료됐으면 다시 입장하게 한다. */
    handleError(error, context = '') {
      console.error(context || '오류', error);
      if (isAuthError(error)) {
        clearSession();
        actions.openJoin();
      }
      toast.show(messageFor(error), { tone: 'error' });
    },
    /** 내 평가 목록. 실패하면 다음 폴링 때 조용히 다시 시도한다. */
    async refreshMyEvals({ silent = false } = {}) {
      const token = currentToken();
      if (!token) return;
      if (myEvalsInFlight) { myEvalsAgain = true; return; }
      myEvalsInFlight = true;
      const version = myEvalsVersion;
      try {
        const list = await repo.myEvaluations(token);
        if (currentToken() !== token) return; // 그사이 다른 사람으로 바뀌었다
        if (version !== myEvalsVersion) { myEvalsAgain = true; return; } // 그사이 새 평가를 냈다
        store.setState({ myEvals: Object.fromEntries(list.map((e) => [e.projectId, e])), myEvalsLoaded: true });
      } catch (error) {
        if (currentToken() !== token) return;
        if (isAuthError(error)) {
          if (silent) clearSession();
          else actions.handleError(error, '내 평가 불러오기 실패');
        } else {
          console.error('내 평가를 불러오지 못했습니다(다음 폴링 때 다시 시도)', error);
        }
      } finally {
        myEvalsInFlight = false;
        if (myEvalsAgain) {
          myEvalsAgain = false;
          actions.refreshMyEvals({ silent: true });
        }
      }
    },
    /** 방금 제출한 평가를 서버 응답을 기다리지 않고 내 평가 목록에 반영한다. */
    rememberEvaluation(evaluation) {
      myEvalsVersion += 1;
      const { myEvals } = store.getState();
      store.setState({ myEvals: { ...myEvals, [evaluation.projectId]: evaluation } });
    },
    async sendReaction(projectId, emoji) {
      const { session, live } = store.getState();
      if (!session) { actions.openJoin(); return; }
      reactions.spawn(emoji);
      const entry = { emoji, at: Date.now() };
      if (live?.currentProjectId === projectId) ownPending = [...ownPending, entry];
      try {
        await repo.sendReaction(session.token, { projectId, emoji });
      } catch (error) {
        ownPending = ownPending.filter((e) => e !== entry); // 집계에 안 들어갔으니 빼 둘 필요도 없다
        actions.handleError(error, '리액션 전송 실패');
      }
    },
    setJoinCode: (code) => store.setState({ joinCode: code }),
    refreshLive: () => poll(),
  };

  const ctx = Object.freeze({
    config: CONFIG,
    projects: PROJECTS,
    projectById: (id) => projectsById.get(id) ?? null,
    repo,
    store,
    toast,
    reactions,
    modalRoot,
    actions,
    serverNow,
    navigate: (path) => { window.location.hash = href(path); },
    onTick(listener) {
      tickListeners = [...tickListeners, listener];
      return () => { tickListeners = tickListeners.filter((l) => l !== listener); };
    },
  });

  const shell = createShell(ctx);
  app.replaceChildren(shell.root, reactionRoot, toastRoot, modalRoot);

  // --- 라우팅 ---
  let current = { name: null, view: null };
  const renderRoute = () => {
    let route = parseRoute(window.location.hash);
    if (route.name === 'join') {
      // QR로 들어온 경우: 입장 코드를 기억하고 주소에서는 지운 뒤 홈에서 입장 창을 연다
      actions.setJoinCode(route.params.code);
      window.history.replaceState(null, '', href(''));
      if (!store.getState().session) setTimeout(actions.openJoin, 0);
      route = parseRoute('');
    }
    current.view?.destroy?.();
    hideTooltip();
    const render = VIEWS[route.name];
    const view = render
      ? render(ctx, route.params)
      : { el: h('section', { class: 'empty' }, h('h1', null, '페이지를 찾을 수 없어요'), h('a', { class: 'btn btn--primary', href: href('') }, '쇼케이스로 가기')) };
    current = { name: route.name, view };
    shell.setRoute(route.name);
    shell.view.replaceChildren(view.el);
    window.scrollTo(0, 0);
  };
  window.addEventListener('hashchange', renderRoute);

  // --- 현장 상태 폴링 ---
  const withoutOwn = (emojis) => {
    const fresh = Date.now() - OWN_REACTION_TTL_MS;
    let pending = ownPending.filter((e) => e.at >= fresh);
    const others = emojis.filter((emoji) => {
      const mine = pending.find((e) => e.emoji === emoji);
      if (!mine) return true;
      pending = pending.filter((e) => e !== mine);
      return false;
    });
    ownPending = pending;
    return others;
  };

  const announce = (prev, live) => {
    if (!prev || current.name === 'stage' || current.name === 'host') return;
    const me = store.getState().session?.participant.id;
    if (live.currentProjectId !== null && live.currentProjectId !== prev.currentProjectId && live.currentProjectId !== me) {
      const project = ctx.projectById(live.currentProjectId);
      if (project) {
        toast.show(`지금 발표: ${pad2(project.id)} ${project.title} · ${project.presenter}`, {
          tone: 'live', action: { label: '보러 가기', onClick: () => ctx.navigate(`p/${project.id}`) },
        });
      }
    }
    if (live.resultsOpen && !prev.resultsOpen) {
      const action = current.name === 'dashboard' ? null : { label: '대시보드 보기', onClick: () => ctx.navigate('dashboard') };
      toast.show('결과가 공개되었어요!', { tone: 'ok', action });
    }
  };

  async function pollOnce() {
    try {
      const live = await repo.getState();
      const prev = store.getState().live;
      store.setState({ live, liveOk: true, clockOffset: clockOffsetMs(live.serverNow, Date.now()) });
      if (prev && prev.currentProjectId === live.currentProjectId) {
        reactions.burst(withoutOwn(diffReactions(prev.reactions, live.reactions, Infinity)).slice(0, REACTION_BURST));
      } else {
        ownPending = [];
      }
      announce(prev, live);
      const s = store.getState();
      if (s.session && !s.myEvalsLoaded) actions.refreshMyEvals({ silent: true });
    } catch (error) {
      console.error('현장 상태를 불러오지 못했습니다', error);
      store.setState({ liveOk: false });
    }
  }

  // 진행 중인 폴링이 있으면 끝난 뒤 한 번 더 받아 온다(진행자 조작이 오래된 응답에 덮이지 않도록).
  let inflight = null;
  let again = false;
  function poll() {
    if (inflight) {
      again = true;
      return inflight;
    }
    inflight = (async () => {
      do {
        again = false;
        await pollOnce();
      } while (again);
    })().finally(() => { inflight = null; });
    return inflight;
  }

  setInterval(() => { if (!document.hidden) poll(); }, CONFIG.pollMs);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  setInterval(() => {
    if (document.hidden) return;
    const now = serverNow();
    tickListeners.forEach((listener) => listener(now));
  }, TICK_MS);

  // --- 시작 ---
  const verifySession = async () => {
    const token = currentToken();
    if (!token) return;
    try {
      const participant = await repo.me(token);
      if (currentToken() === token) actions.setSession({ token, participant });
    } catch (error) {
      if (currentToken() !== token) return;
      if (isAuthError(error)) clearSession();
      else console.error('입장 정보 확인 실패(내 평가는 폴링 때 다시 불러옴)', error);
    }
  };

  renderRoute();
  poll();
  verifySession();
}

start();
