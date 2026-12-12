// 입장 창: 발표자는 명단에서 이름을 고르고, 게스트는 이름을 적는다.
// 처음 입장할 때는 입장 코드(무대 화면 QR에 들어 있음)가 필요하고, PIN 4자리로 본인을 확인한다.
import { h, pad2 } from './dom.js';
import { validateName, validatePin, validateJoinCode } from '../domain/validation.js';
import { messageFor } from '../services/errors.js';
import { DEMO_JOIN_CODE } from '../services/localRepo.js';

let openState = null;

export function openJoinModal(ctx) {
  if (openState?.dialog.isConnected) { // 이미 열려 있으면 하나만, QR로 새 코드가 왔으면 채운다
    openState.applyPreset(ctx.store.getState().joinCode);
    return openState.dialog;
  }
  let mode = 'presenter';
  let busy = false;
  const presetCode = ctx.store.getState().joinCode;

  const nameSelect = h('select', { class: 'input', id: 'join-name', required: true },
    h('option', { value: '' }, '이름을 선택하세요'),
    ctx.projects.map((p) => h('option', { value: p.presenter }, `${pad2(p.id)} · ${p.presenter}`)));
  const guestInput = h('input', {
    class: 'input', id: 'join-guest', type: 'text', maxLength: 20, autocomplete: 'off', placeholder: '예: 김교수',
  });
  const pinInput = h('input', {
    class: 'input input--pin', id: 'join-pin', type: 'password', inputMode: 'numeric', pattern: '[0-9]{4}',
    maxLength: 4, autocomplete: 'off', placeholder: '••••', required: true,
  });
  const codeInput = h('input', {
    class: 'input input--code', id: 'join-code', type: 'text', inputMode: 'numeric', pattern: '[0-9]{6}',
    maxLength: 6, autocomplete: 'off', placeholder: '숫자 6자리', value: presetCode,
  });
  const errorBox = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const submitBtn = h('button', { class: 'btn btn--primary btn--block', type: 'submit' }, '입장하기');

  const presenterField = h('label', { class: 'field', for: 'join-name' }, h('span', { class: 'field__label' }, '내 이름'), nameSelect);
  const guestField = h('label', { class: 'field', for: 'join-guest', hidden: true },
    h('span', { class: 'field__label' }, '이름 (게스트)'), guestInput);
  const codeHint = presetCode
    ? 'QR로 들어와서 이미 입력되어 있어요.'
    : (ctx.repo.isDemo ? `데모 모드 기본 입장 코드는 ${DEMO_JOIN_CODE}입니다.` : '무대 화면(프로젝터)에 보이는 6자리 숫자예요. 이미 입장한 적이 있다면 비워 두세요.');
  const codeField = h('label', { class: 'field', for: 'join-code' },
    h('span', { class: 'field__label' }, '입장 코드 ', h('span', { class: 'field__optional' }, '(처음 입장할 때만)')),
    codeInput,
    h('span', { class: 'field__hint' }, codeHint));

  const tab = (value, label) => h('button', {
    class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(mode === value), dataset: { mode: value },
    onClick: () => setMode(value),
  }, label);
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, tab('presenter', '발표자'), tab('guest', '게스트 · 교수님'));

  function setMode(next) {
    mode = next;
    tabs.querySelectorAll('.tab').forEach((el) => el.setAttribute('aria-selected', String(el.dataset.mode === mode)));
    presenterField.hidden = mode !== 'presenter';
    guestField.hidden = mode !== 'guest';
    nameSelect.required = mode === 'presenter';
    errorBox.hidden = true;
  }

  const showError = (code) => {
    errorBox.textContent = messageFor(code);
    errorBox.hidden = false;
  };

  const onSubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const name = validateName(mode === 'presenter' ? nameSelect.value : guestInput.value);
    const pin = validatePin(pinInput.value);
    const joinCode = validateJoinCode(codeInput.value);
    if (!name.ok) return showError(name.error);
    if (!pin.ok) return showError(pin.error);
    if (!joinCode.ok) return showError(joinCode.error);
    busy = true;
    submitBtn.disabled = true;
    try {
      const result = await ctx.repo.join({ name: name.value, pin: pin.value, guest: mode === 'guest', joinCode: joinCode.value });
      ctx.actions.setSession(result);
      ctx.toast.show(`${result.participant.name}님, 환영합니다!`, { tone: 'ok' });
      dialog.close();
    } catch (error) {
      console.error('입장 실패', error);
      showError(error);
      if (error.code === 'VC_JOIN_CODE') codeInput.focus();
    } finally {
      busy = false;
      submitBtn.disabled = false;
    }
    return undefined;
  };

  const dialog = h('dialog', {
    class: 'modal', 'aria-labelledby': 'join-title',
    onClose: () => { dialog.remove(); if (openState?.dialog === dialog) openState = null; },
  },
    h('form', { class: 'modal__body', method: 'dialog', onSubmit, noValidate: true },
      h('div', { class: 'modal__head' },
        h('h2', { id: 'join-title', class: 'modal__title' }, '입장하기'),
        h('button', { class: 'modal__close', type: 'button', 'aria-label': '닫기', onClick: () => dialog.close() }, '✕')),
      h('p', { class: 'modal__lead' }, '평가를 남기고 내 리포트를 보려면 이름으로 입장해 주세요.'),
      tabs,
      presenterField,
      guestField,
      h('label', { class: 'field', for: 'join-pin' },
        h('span', { class: 'field__label' }, 'PIN (숫자 4자리)'),
        pinInput,
        h('span', { class: 'field__hint' }, '처음이라면 지금 정하는 4자리가 내 PIN이 됩니다. 다른 기기에서 다시 들어올 때 필요해요.')),
      codeField,
      errorBox,
      submitBtn));

  const applyPreset = (code) => {
    if (!code) return;
    codeInput.value = code;
    codeField.querySelector('.field__hint').textContent = 'QR로 들어와서 이미 입력되어 있어요.';
  };
  openState = { dialog, applyPreset };
  ctx.modalRoot.append(dialog);
  dialog.showModal();
  return dialog;
}
