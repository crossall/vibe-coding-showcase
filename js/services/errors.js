// 앱 공통 오류와 사용자에게 보여줄 문구

export class AppError extends Error {
  constructor(code, options = {}) {
    super(code, options.cause ? { cause: options.cause } : undefined);
    this.name = 'AppError';
    this.code = code;
    this.detail = options.detail ?? null;
  }
}

const MESSAGES = Object.freeze({
  NETWORK: '네트워크 연결을 확인해 주세요. 잠시 후 다시 시도합니다.',
  SERVER: '서버에서 문제가 생겼어요. 잠시 후 다시 시도해 주세요.',
  VC_AUTH: '입장 정보가 만료되었어요. 다시 입장해 주세요.',
  VC_INVALID_NAME: '이름을 1~20자로 입력해 주세요.',
  VC_INVALID_PIN_FORMAT: 'PIN은 숫자 4자리로 입력해 주세요.',
  VC_UNKNOWN_NAME: '명단에 없는 이름이에요. 발표자가 아니라면 "게스트" 탭으로 입장해 주세요.',
  VC_WRONG_PIN: 'PIN이 맞지 않아요. 처음 입장할 때 정한 숫자 4자리를 입력해 주세요.',
  VC_LOCKED: 'PIN을 여러 번 틀려 1분간 잠겼어요. 잠시 후 다시 시도하거나 진행자에게 초기화를 요청하세요.',
  VC_GUEST_LIMIT: '게스트 정원이 가득 찼어요. 진행자에게 문의해 주세요.',
  VC_JOIN_CODE: '입장 코드가 맞지 않아요. 무대 화면의 QR을 찍거나, 화면에 보이는 6자리 숫자를 입력해 주세요.',
  VC_NAME_TAKEN: '방금 같은 이름으로 누가 입장했어요. 다른 이름으로 입장해 주세요.',
  VC_UNKNOWN_PROJECT: '존재하지 않는 발표예요.',
  VC_SELF_EVALUATION: '내 발표는 평가할 수 없어요.',
  VC_INVALID_SCORES: '5개 문항에 모두 1~5점으로 답해 주세요.',
  VC_COMMENT_TOO_LONG: '한줄평은 100자까지 쓸 수 있어요.',
  VC_INVALID_REACTION: '보낼 수 없는 리액션이에요.',
  VC_RATE_LIMITED: '리액션을 너무 빨리 보내고 있어요. 잠시만요!',
  VC_NO_PROJECT: '게스트는 받은 평가 리포트가 없어요.',
  VC_ADMIN_DENIED: '진행자 코드가 맞지 않아요.',
  VC_INVALID_TIMER: '타이머는 1초~60분 사이로 설정해 주세요.',
  VC_INVALID_SCOPE: '초기화 범위가 올바르지 않아요.',
  VC_UNKNOWN_PARTICIPANT: '존재하지 않는 참가자예요.',
  SCORES_INCOMPLETE: '5개 문항에 모두 답해 주세요.',
  SCORES_RANGE: '점수는 1~5점 사이여야 해요.',
  COMMENT_TOO_LONG: '한줄평은 100자까지 쓸 수 있어요.',
  PIN_FORMAT: 'PIN은 숫자 4자리로 입력해 주세요.',
  JOIN_CODE_FORMAT: '입장 코드는 숫자 6자리예요.',
  NAME_INVALID: '이름을 1~20자로 입력해 주세요.',
});

const FALLBACK = '문제가 생겼어요. 잠시 후 다시 시도해 주세요.';

export const messageFor = (errorOrCode) => {
  const code = typeof errorOrCode === 'string' ? errorOrCode : errorOrCode?.code;
  return MESSAGES[code] ?? FALLBACK;
};

export const isAuthError = (error) => error?.code === 'VC_AUTH';
