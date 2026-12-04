import { PLAY_ASSETS } from '@/lib/playAssets';

/** 귀퉁이 쇠장식 — 왼쪽 위 모양 하나를 CSS가 네 귀퉁이로 뒤집어 쓴다 */
function Corner({ at }: { at: 'tl' | 'tr' | 'bl' | 'br' }) {
  return (
    <svg className="book-cover-corner" data-at={at} viewBox="0 0 60 60" aria-hidden="true">
      <path d="M2 14Q2 2 14 2H56Q50 14 36 16Q18 18 16 36Q14 50 2 56Z" fill="#d9a441" stroke="#6b4310" strokeWidth="2" />
      <path d="M7 15Q7 7 15 7H44Q38 11 32 12Q14 15 12 32Q11 38 7 44Z" fill="none" stroke="#fff0b8" strokeWidth="1.6" opacity=".8" />
      <circle cx="17" cy="17" r="4" fill="#8a5a12" stroke="#fff0b8" strokeWidth="1.2" />
    </svg>
  );
}

/**
 * 갤러리 북의 표지(2026-12-04 요청) — 크기는 책의 반쪽(오른쪽 쪽)이고 왼쪽 변이 책등(중앙선)이다.
 * 그림 없이 CSS · SVG로만 그린다(안쪽 판과 같은 가죽색, 금박 글씨). 그림을 받으면 이 컴포넌트만 바꾸면 된다.
 */
export function BookCover() {
  return (
    <div className="book-cover">
      <span className="book-cover-frame" />
      <Corner at="tr" />
      <Corner at="br" />
      <Corner at="tl" />
      <Corner at="bl" />
      <span className="book-cover-medal">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={PLAY_ASSETS.iconAcorn} alt="" draggable={false} />
      </span>
      <span className="book-cover-sub">도토리 증강 카드</span>
      <b className="book-cover-title">갤러리 북</b>
    </div>
  );
}
