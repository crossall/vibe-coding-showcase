// 평가 기준 — 여기만 고치면 평가 폼·대시보드·리포트에 모두 반영됩니다.
// 주의: 평가가 시작된 뒤에는 문항 수(5개)와 순서를 바꾸지 마세요. 문구는 바꿔도 됩니다.

export const CRITERIA = Object.freeze([
  Object.freeze({ key: 'problem', label: '문제 정의', question: '누구의 어떤 문제를 푸는지 분명하고 공감되나요?' }),
  Object.freeze({ key: 'completeness', label: '완성도', question: '핵심 기능이 막힘 없이 잘 작동하나요?' }),
  Object.freeze({ key: 'usability', label: '사용성·디자인', question: '처음 보는 사람도 쓰기 쉽고 보기 좋은가요?' }),
  Object.freeze({ key: 'creativity', label: '창의성', question: '아이디어나 접근 방식이 새롭고 독창적인가요?' }),
  Object.freeze({ key: 'impact', label: '활용 가능성', question: '현장에서 실제로 써 보고 싶은가요?' }),
]);

export const SCORE_MIN = 1;
export const SCORE_MAX = 5;
export const SCORE_LABELS = Object.freeze(['아쉬워요', '조금 아쉬워요', '보통이에요', '좋아요', '최고예요']);

export const COMMENT_MAX = 100;
export const NAME_MAX = 20;

export const REACTIONS = Object.freeze(['👏', '🔥', '😍', '💡', '🤯']);
