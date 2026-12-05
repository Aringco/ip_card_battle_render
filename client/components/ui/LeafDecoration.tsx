type Position = 'tl' | 'tr' | 'bl' | 'br';

const TRANSFORMS: Record<Position, string> = {
  tl: 'rotate(0deg)',
  tr: 'scaleX(-1)',
  bl: 'scaleY(-1)',
  br: 'scale(-1, -1)',
};

const POSITIONS: Record<Position, string> = {
  tl: 'top-0 left-0',
  tr: 'top-0 right-0',
  bl: 'bottom-0 left-0',
  br: 'bottom-0 right-0',
};

export function LeafDecoration({
  position,
  size = 80,
  swaying = false,
  offsetY = 0,
  className = '',
}: {
  /** 바깥 상자에 더할 클래스 — 정보 카드(SelfPanel card)는 잎을 카드 테 위 맨 앞으로 올린다(.pcard-leaf) */
  className?: string;
  position: Position;
  size?: number; // px — 기본 80(화면 모서리), 팀 패널처럼 작은 자리엔 더 작게 쓴다
  swaying?: boolean; // true인 동안 호버 없이도 살랑살랑 흔들린다(행동 발동 등 효과 강조용)
  offsetY?: number; // px, 양수면 아래로 살짝 내림 — 특정 모서리만 다른 요소와 겹칠 때 미세 조정용
}) {
  return (
    <div
      className={`absolute ${POSITIONS[position]} z-10 pointer-events-none ${className}`}
      // ⚠️ 크기가 **무대를 따라간다**(--sp, globals.css의 :root 주석). 고정 px이면 폰에서
      //    판이 1/3로 줄어도 잎만 제 크기로 남아 팀 이름과 참가자 줄을 덮는다(실제로 덮었다).
      //    데스크톱(무대폭 ≥ 1286.6)에서는 --sp ≥ 1이라 size가 그대로 이긴다.
      //    svg의 width/height 속성은 아래에서 100%로 두어 이 상자를 따른다.
      style={{
        width: `min(${size}px * var(--ui), ${size} * var(--sp))`,
        height: `min(${size}px * var(--ui), ${size} * var(--sp))`,
        transform: offsetY ? `translateY(${offsetY}px)` : undefined,
      }}
    >
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 80 80"
        fill="none"
        style={{ transform: TRANSFORMS[position] }}
        className={`leaf-sway pointer-events-auto ${swaying ? 'leaf-sway-active' : ''}`}
      >
        {/* 메인 잎사귀 */}
        <path
          d="M8 72 Q20 40 60 10 Q65 35 50 55 Q35 72 8 72Z"
          fill="#15803d"
          opacity="0.85"
        />
        {/* 잎맥 */}
        <path
          d="M8 72 Q35 42 60 10"
          stroke="#166534"
          strokeWidth="1.2"
          fill="none"
          opacity="0.6"
        />
        <path
          d="M30 55 Q42 42 55 28"
          stroke="#166534"
          strokeWidth="0.8"
          fill="none"
          opacity="0.5"
        />
        {/* 작은 잎 */}
        <path
          d="M5 60 Q15 45 35 38 Q32 52 20 60 Q12 65 5 60Z"
          fill="#22c55e"
          opacity="0.7"
        />
        {/* 나뭇가지 */}
        <path
          d="M2 78 Q10 68 18 58"
          stroke="#92400e"
          strokeWidth="2.5"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    </div>
  );
}
