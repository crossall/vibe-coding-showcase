// 아주 작은 불변 상태 저장소
export function createStore(initialState) {
  let state = Object.freeze({ ...initialState });
  let listeners = [];

  const getState = () => state;

  const setState = (patch) => {
    const prev = state;
    state = Object.freeze({ ...state, ...patch });
    listeners.forEach((listener) => listener(state, prev));
  };

  const subscribe = (listener) => {
    listeners = [...listeners, listener];
    return () => { listeners = listeners.filter((l) => l !== listener); };
  };

  /** 선택한 조각이 실제로 바뀌었을 때만 호출한다. 등록 즉시 한 번 호출한다. */
  const select = (selector, onChange) => {
    let last = JSON.stringify(selector(state));
    onChange(selector(state), state);
    return subscribe((next) => {
      const value = selector(next);
      const serialized = JSON.stringify(value);
      if (serialized === last) return;
      last = serialized;
      onChange(value, next);
    });
  };

  return Object.freeze({ getState, setState, subscribe, select });
}
