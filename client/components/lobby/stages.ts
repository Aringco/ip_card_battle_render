/**
 * 로비의 단계(2026-12-04 — 혼자 놀기 / 다같이 놀기 구분을 없애고 설정창 하나로 묶었다).
 *   'title' 카드 세 장 메뉴 → 'kind' [일반전] · [강화전] · [방 참가] → 'room' 방 설정창(카드를 누르는 순간 방이 만들어진다) / 'join' 방 참가 폼
 */
export type Stage = 'title' | 'kind' | 'room' | 'join';
/** 일반전 / 강화전 — 방의 규칙 묶음 */
export type LobbyKind = 'normal' | 'enhance';
/** 카드 흐름의 장면 — 'chosen'은 고른 카드가 왼쪽에 서고 오른쪽이 설정창 · 참가 폼인 화면(room · join) */
export type Scene = 'title' | 'kind' | 'chosen';

export function sceneOf(stage: Stage): Scene {
  return stage === 'title' ? 'title' : stage === 'kind' ? 'kind' : 'chosen';
}
