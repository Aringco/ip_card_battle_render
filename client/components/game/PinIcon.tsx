/**
 * 고정(Pin) 아이콘 — 빈 핀 = 고정 해제, 채운 핀 = 고정(docs/OPPONENT_CARDS_ROADMAP.md R5).
 * 직접 그린 SVG다(Flaticon 아이콘은 출처 표기가 필요하고 이 작업 환경에서 받아 올 수 없었다) — 받은 그림으로 바꾸려면
 * public/ui/pin.svg · pin_filled.svg를 두고 이 컴포넌트가 <img>로 그리게 하면 된다. 색은 currentColor(.pin-icon — 22-player-cards.css).
 */
export function PinIcon({ filled, className = '' }: { filled: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`pin-icon ${className}`} data-filled={filled || undefined} aria-hidden>
      {/* 머리(오른쪽 위) · 몸통 · 바늘(왼쪽 아래)로 기울어진 압정 */}
      <path
        d="M14.6 2.8 L21.2 9.4 L19.5 10.4 L16.2 13.7 L16.8 18.1 L15.3 19.6 L10.9 15.2 L4.4 21.6 L2.6 21.6 L2.6 19.8 L9 13.3 L4.6 8.9 L6.1 7.4 L10.5 8 L13.8 4.7 Z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
    </svg>
  );
}
