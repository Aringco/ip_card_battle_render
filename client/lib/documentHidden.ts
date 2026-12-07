import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void): () => void {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

/** 이 탭이 지금 숨겨져 있는가(다른 탭 · 최소화 · 폰의 다른 앱) — 서버에서 그린 첫 화면에서는 보인다고 본다 */
export function useDocumentHidden(): boolean {
  return useSyncExternalStore(subscribe, () => document.hidden, () => false);
}
