/** 화면 배율 `--ui`(01-base.css) — 크기를 JS로 계산하는 곳(갤러리 북 · 감정표현 창)만 쓴다. CSS는 var(--ui)를 곧바로 쓴다 */
export const uiScale = (): number => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui')) || 1;
