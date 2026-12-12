// 발표 상세: 사이트 열기 · 접속 안내 · 리액션 · 평가
import { h, replace, pad2, icon } from '../ui/dom.js';
import { thumb, onAirBadge, hostOf } from '../ui/projectBits.js';
import { reactionBar } from '../ui/reactions.js';
import { evalForm } from '../ui/evalForm.js';
import { CRITERIA } from '../domain/criteria.js';
import { href } from '../app/router.js';

function noteBox(ctx, note) {
  if (!note) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(note);
      ctx.toast.show('접속 안내를 복사했어요.', { tone: 'ok' });
    } catch (error) {
      console.error('복사 실패', error);
      ctx.toast.show('복사하지 못했어요. 길게 눌러 직접 복사해 주세요.', { tone: 'error' });
    }
  };
  return h('div', { class: 'note' },
    h('div', { class: 'note__head' }, h('span', null, '접속 안내'),
      h('button', { class: 'btn btn--ghost btn--xs', type: 'button', onClick: copy }, icon('copy', 14), '복사')),
    h('p', { class: 'note__text' }, note));
}

function donePanel(ctx, project, evaluation, onEdit) {
  const { session, myEvals } = ctx.store.getState();
  const todo = ctx.projects.filter((p) => p.id !== project.id && p.id !== session?.participant.id && !myEvals[p.id]);
  const next = todo.find((p) => p.id > project.id) ?? todo[0] ?? null;
  return h('div', { class: 'done' },
    h('div', { class: 'done__mark', 'aria-hidden': 'true' }, icon('check', 28)),
    h('h3', { class: 'done__title' }, '평가를 보냈어요'),
    h('ul', { class: 'done__scores' }, CRITERIA.map((c, i) => h('li', null, h('span', null, c.label), h('b', null, evaluation.scores[i])))),
    evaluation.comment && h('p', { class: 'done__comment' }, `“${evaluation.comment}”`),
    h('div', { class: 'done__actions' },
      h('button', { class: 'btn btn--ghost', type: 'button', onClick: onEdit }, '수정하기'),
      next
        ? h('a', { class: 'btn btn--primary', href: href(`p/${next.id}`) }, `다음: ${pad2(next.id)} ${next.presenter}`, icon('arrowRight'))
        : h('a', { class: 'btn btn--primary', href: href('dashboard') }, '대시보드 보기', icon('arrowRight'))));
}

function evalPanel(ctx, project, unsubs) {
  const panel = h('section', { class: 'panel evalpanel', 'aria-labelledby': 'eval-title' });
  let editing = false;

  const draw = () => {
    const { session, myEvals, myEvalsLoaded } = ctx.store.getState();
    const title = h('h2', { class: 'panel__title', id: 'eval-title' }, '이 발표 평가하기');
    if (!session) {
      replace(panel, title,
        h('p', { class: 'panel__lead' }, '5문항에 한줄평 하나, 30초면 충분해요.'),
        h('button', { class: 'btn btn--primary btn--lg btn--block', type: 'button', onClick: ctx.actions.openJoin }, '입장하고 평가하기'));
      return;
    }
    if (session.participant.id === project.id) {
      replace(panel, h('h2', { class: 'panel__title', id: 'eval-title' }, '내 발표예요'),
        h('p', { class: 'panel__lead' }, '동료들이 남긴 점수와 한줄평은 리포트에서 확인하고 PDF로 저장할 수 있어요.'),
        h('a', { class: 'btn btn--primary btn--lg btn--block', href: href('report') }, '내 리포트 보기', icon('arrowRight')));
      return;
    }
    // 내가 낸 평가를 아직 못 받았으면 빈 폼 대신 기다린다(이미 낸 평가를 모르고 다시 쓰지 않게).
    if (!myEvalsLoaded) {
      replace(panel, title, h('p', { class: 'empty empty--inline', role: 'status' }, '내 평가를 불러오는 중…'));
      return;
    }
    const existing = myEvals[project.id] ?? null;
    if (existing && !editing) {
      replace(panel, title, donePanel(ctx, project, existing, () => { editing = true; draw(); }));
      return;
    }
    replace(panel, title, evalForm({
      evaluatorId: session.participant.id,
      projectId: project.id,
      initial: existing ? { scores: existing.scores, comment: existing.comment } : null,
      onCancel: existing ? () => { editing = false; draw(); } : null,
      onSubmit: async (value) => {
        try {
          await ctx.repo.submitEvaluation(session.token, { projectId: project.id, ...value });
        } catch (error) {
          if (error.code === 'VC_AUTH') ctx.actions.handleError(error, '평가 제출 실패');
          throw error;
        }
        editing = false;
        ctx.actions.rememberEvaluation({ projectId: project.id, scores: value.scores, comment: value.comment });
        draw(); // 고친 내용이 예전과 똑같아도 완료 화면으로 돌아가게
        ctx.toast.show(existing ? '평가를 수정했어요.' : '평가를 보냈어요. 고맙습니다!', { tone: 'ok' });
        ctx.reactions.burst(['🎉', '👏', '🎉']);
        ctx.actions.refreshMyEvals();
        ctx.actions.refreshLive();
      },
    }));
  };

  unsubs.push(ctx.store.select((s) => [s.session?.participant.id ?? null, s.myEvalsLoaded, s.myEvals[project.id] ?? null], draw));
  return panel;
}

export function renderProject(ctx, { id }) {
  const project = ctx.projectById(id);
  if (!project) {
    return { el: h('section', { class: 'empty' }, h('h1', null, '없는 발표 번호예요'), h('a', { class: 'btn btn--primary', href: href('') }, '라인업으로')) };
  }
  const unsubs = [];
  const index = ctx.projects.indexOf(project);
  const prev = ctx.projects[index - 1] ?? null;
  const next = ctx.projects[index + 1] ?? null;
  const liveSlot = h('span', { class: 'detail__live' });
  const countSlot = h('span', { class: 'detail__count' });

  unsubs.push(ctx.store.select((s) => [s.live?.currentProjectId === project.id, s.live?.evalCounts?.[project.id] ?? 0], ([isLive, count]) => {
    replace(liveSlot, isLive && onAirBadge());
    countSlot.textContent = `평가 ${count}건 도착`;
  }));

  const pager = (target, label, dir) => (target
    ? h('a', { class: 'pager__link', href: href(`p/${target.id}`), 'aria-label': `${label}: ${target.title}` },
      dir === 'prev' && icon('arrowLeft', 16), h('span', null, `${pad2(target.id)} ${target.presenter}`), dir === 'next' && icon('arrowRight', 16))
    : h('span', null));

  const el = h('article', { class: 'detail' },
    h('nav', { class: 'pager', 'aria-label': '발표 이동' },
      h('a', { class: 'pager__back', href: href('') }, icon('arrowLeft', 16), '전체 라인업'),
      h('div', { class: 'pager__side' }, pager(prev, '이전 발표', 'prev'), pager(next, '다음 발표', 'next'))),
    h('div', { class: 'detail__grid' },
      h('div', { class: 'detail__main' },
        h('div', { class: 'detail__meta' }, h('span', { class: 'detail__no' }, `No. ${pad2(project.id)}`), liveSlot, countSlot),
        h('h1', { class: 'detail__title' }, project.title),
        h('p', { class: 'detail__by' }, project.presenter),
        h('a', { class: 'detail__media', href: project.url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${project.title} 사이트 새 탭에서 열기` },
          thumb(project, { eager: true }),
          h('span', { class: 'detail__open' }, '사이트 열기', icon('external', 16))),
        h('a', { class: 'btn btn--primary btn--lg detail__cta', href: project.url, target: '_blank', rel: 'noopener noreferrer' },
          '사이트 열어 보기', h('span', { class: 'detail__host' }, hostOf(project.url)), icon('external')),
        noteBox(ctx, project.note),
        h('div', { class: 'detail__cheer' },
          h('span', { class: 'detail__cheer-label' }, '응원 보내기'),
          reactionBar({ onSend: (emoji) => ctx.actions.sendReaction(project.id, emoji) }))),
      evalPanel(ctx, project, unsubs)));

  return { el, destroy: () => unsubs.forEach((off) => off()) };
}
