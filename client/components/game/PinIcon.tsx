/**
 * 고정(Pin) 아이콘 — 빈 핀(pin) = 고정 전, 채운 핀(pinned) = 고정(docs/OPPONENT_CARDS_ROADMAP.md R5, 2026-11-29 받은 그림).
 * 그림은 public/ui/pin.png · pinned.png(검정 — 밝은 바탕용)과 pin_w.png · pinned_w.png(흰색 — 어두운 바탕용)이다. light = 어두운 바탕 위.
 */
export function PinIcon({ filled, light = false, className = '' }: { filled: boolean; light?: boolean; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/ui/${filled ? 'pinned' : 'pin'}${light ? '_w' : ''}.png`}
      alt=""
      aria-hidden
      draggable={false}
      className={`pin-icon ${className}`}
      data-filled={filled || undefined}
    />
  );
}
