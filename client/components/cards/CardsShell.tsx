'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAcornCollection } from '@/lib/acornCollection';
import { useEnhanceSkin } from '@/lib/skin';
import { ChipIcon, PackIcon } from './CardsIcons';
import { CardsPhaseContext, clearFromLobby, holdBook, peekFromLobby, reducedMotion, type CardsPhase } from './cardsTransition';

export type CardsPage = 'gallery' | 'shop' | 'open';

const TABS: { page: CardsPage; href: string; label: string }[] = [
  { page: 'gallery', href: '/cards', label: '갤러리 북' },
  { page: 'shop', href: '/cards/shop', label: '상점' },
  { page: 'open', href: '/cards/open', label: '팩 열기' },
];

/**
 * 도토리 증강 카드 세 화면(갤러리 북 · 상점 · 팩 열기)의 겉 — 위 띠(로비로 · 탭 · 지갑) + 본문.
 * 도토리 카드는 강화전에만 있는 카드라 강화전 겉모양(나무 틀 버튼)을 켠다.
 *
 * 로비와 오갈 때(cardsTransition.ts): 들어오면 위 띠가 내려오고 아래 글자가 올라오며 책이 펼쳐지고, [로비]를 누르면 거꾸로 닫힌 뒤 나간다.
 */
export function CardsShell({ page, children }: { page: CardsPage; children: React.ReactNode }) {
  useEnhanceSkin(true);
  const col = useAcornCollection();
  const router = useRouter();
  const [phase, setPhase] = useState<CardsPhase>(() => (page === 'gallery' && peekFromLobby() && !reducedMotion() ? 'enter' : 'open'));
  useEffect(clearFromLobby, []);
  // 들어오는 움직임은 새 화면이 한 번 그려진 뒤에 시작한다(20-acorn-cards.css의 data-ready) — 그리는 동안에는 rAF가 밀리므로 몇 번 세면 충분하다
  const [ready, setReady] = useState(phase !== 'enter');
  useEffect(() => {
    if (ready) return;
    let n = 0;
    let raf = requestAnimationFrame(function tick() {
      n += 1;
      if (n < 6) raf = requestAnimationFrame(tick);
      else setReady(true);
    });
    return () => cancelAnimationFrame(raf);
  }, [ready]);

  const left = useRef(false);
  const leave = useCallback((box: HTMLElement | null) => {
    if (left.current) return;
    left.current = true;
    holdBook(box);
    router.push('/');
  }, [router]);
  // 애니메이션의 끝 신호를 놓쳐도(탭이 가려짐 등) 멈춰 서지 않게 — 상점 · 팩 열기에는 책이 없어 띠가 걷히는 시간만 기다린다
  useEffect(() => {
    if (phase === 'open' || (phase === 'enter' && !ready)) return;
    const t = window.setTimeout(
      () => (phase === 'enter' ? setPhase('open') : leave(null)),
      phase === 'enter' ? 3500 : page === 'gallery' ? 2000 : 420,
    );
    return () => window.clearTimeout(t);
  }, [phase, page, leave, ready]);
  const goLobby = (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // 새 탭으로 열기
    e.preventDefault();
    if (phase !== 'open') return; // 책이 펼쳐지는 중 · 이미 나가는 중
    if (reducedMotion()) leave(null);
    else setPhase('exit');
  };
  const ctx = useMemo(() => ({ phase, onOpened: () => setPhase('open'), onClosed: leave }), [phase, leave]);

  return (
    <div className="cards-root" data-page={page} data-phase={phase} data-ready={ready || undefined}>
      <header className="cards-top">
        <Link href="/" className="cards-home" aria-label="로비로 돌아가기" onClick={goLobby}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span>로비</span>
        </Link>
        <nav className="cards-tabs" aria-label="도토리 카드">
          {TABS.map(t => (
            <Link key={t.page} href={t.href} className="cards-tab" aria-current={t.page === page ? 'page' : undefined}>
              {t.label}
            </Link>
          ))}
        </nav>
        <div className="cards-wallet" aria-live="polite">
          <span className="cards-wallet-item" title="도토리 반도체">
            <ChipIcon className="cards-wallet-icon" />
            <b>{col ? col.chips.toLocaleString('ko-KR') : '—'}</b>
            <span className="sr-only">도토리 반도체</span>
          </span>
          <span className="cards-wallet-item" title="가진 도토리 증강팩">
            <PackIcon className="cards-wallet-icon" />
            <b>{col ? col.packs : '—'}</b>
            <span className="sr-only">개의 팩</span>
          </span>
        </div>
      </header>
      <main className="cards-main">
        <CardsPhaseContext.Provider value={ctx}>{children}</CardsPhaseContext.Provider>
      </main>
    </div>
  );
}
