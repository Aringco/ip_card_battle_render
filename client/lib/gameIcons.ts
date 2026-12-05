// 게임 안에서 쓰는 아이콘 팩(public/game_icons — game-icons.net, CC BY 3.0 · 만든 이는 public/game_icons/license.txt)의 경로를 한 곳에 모은다
// (2026-12-05 요청 — "앞으로 게임 내에서 사용할 아이콘 팩"). 그림은 흰색 한 겹이라 화면에서는 CSS mask로 써서 색을 입힌다(.gicon).
// ⚠️ 팩은 4천 개가 넘어 통째로 미리 받지 않는다 — 쓰는 것만 여기 적으면 preloadGameIcons가 받아 둔다(한순간 뜨는 연출이 늦게 받아져 빠지지 않게).
const BASE = '/game_icons/ffffff/transparent/1x1';

export const GAME_ICON = {
  /**
   * 방어(보호막이 생김 · 막음) — 팩에 없는 그림이라 받은 PNG(assets-src/icons/shield.png)를 SVG로 옮겨 custom/에 두었다(2026-12-05 요청 —
   * 그 전에는 delapouite/healing-shield). 화면을 채우는 크기로 뜨므로 PNG를 그대로 쓰면 큰 화면에서 번진다
   */
  shield: '/game_icons/custom/shield.svg',
  /** 깨진 방패(보호막이 깨짐) — lorc/slashed-shield */
  slashedShield: `${BASE}/lorc/slashed-shield.svg`,
} as const;

let preloaded = false;
/** 게임 화면이 처음 그려질 때 한 번 — 브라우저 캐시에 올려 둔다(CSS mask가 같은 주소를 쓴다) */
export function preloadGameIcons() {
  if (preloaded || typeof window === 'undefined') return;
  preloaded = true;
  for (const src of Object.values(GAME_ICON)) {
    const img = new Image();
    img.src = src;
  }
}
