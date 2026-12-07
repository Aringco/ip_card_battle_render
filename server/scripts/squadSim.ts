// 강화전 팀전의 판 길이 · 팀 자리별 1위율 — 보통 봇끼리
//   npx ts-node --transpile-only scripts/squadSim.ts [판 수=300] [구성=2x2] [team|individual] [normal|annihilate|recovery]
//   구성은 "팀 인원x팀 수"(2x2 = 두 명씩 두 팀). 목표 체력은 HP=800처럼 환경변수로(화면의 "체력" — 저장값의 두 배, 기본은 팀전 기본값 SQUAD_TARGET_SCORE)
import { ENHANCE_SETTINGS, PLAYER_COLORS, SQUAD_TARGET_SCORE } from 'shared';
import type { GameSettings, GameState, SquadId } from 'shared';
import { heuristicDecision } from '../ai/searchBot';
import { processAcornPick, processPass, processPlayerAction, processSkillChoice } from '../engine/gameEngine';
import { initIndividualGame } from '../engine/turnManager';

const [games = '300', shape = '2x2', squadOrder = 'team', winMode = 'normal'] = process.argv.slice(2);
const [size, teams] = shape.split('x').map(Number);
const settings = { ...ENHANCE_SETTINGS, squadOrder, winMode, targetScore: process.env.HP ? Number(process.env.HP) / 2 : SQUAD_TARGET_SCORE } as GameSettings;

function play(): { state: GameState; turns: number; gauges: number } {
  const players = Array.from({ length: size * teams }, (_, i) => ({ side: `p${i + 1}`, nickname: `봇${i + 1}`, color: PLAYER_COLORS[i].id, squad: `s${Math.floor(i / size) + 1}` as SquadId }));
  const state = initIndividualGame(players, Math.random, settings, true);
  let turns = 0; // 사람들의 차례 수
  let gauges = 0;
  for (let i = 0; state.phase === 'playing' && i < 50_000; i++) {
    const offer = state.enhance!.acorn?.offer;
    const side = offer ? Object.keys(offer.picked).find(p => offer.picked[p] === null)! : state.pendingChoice ?? state.activeTeam;
    const d = heuristicDecision(state, side, Math.random, 'normal')!;
    let events;
    if (d.kind === 'acorn') events = processAcornPick(state, side, d.id).events;
    else if (d.kind === 'place') { turns++; events = processPlayerAction(state, d.place).events; }
    else {
      events = d.kind === 'skill' ? processSkillChoice(state, d.animal, d.target, d.ally).events : [];
      if (events.length === 0) events = processPass(state).events;
    }
    gauges += events.filter(e => e.type === 'squadGauge').length;
  }
  return { state, turns, gauges };
}

const results = Array.from({ length: Number(games) }, play);
const sorted = (f: (r: (typeof results)[number]) => number) => results.map(f).sort((a, b) => a - b);
const at = (list: number[], q: number) => list[Math.min(list.length - 1, Math.floor(list.length * q))];
const line = (name: string, list: number[]) => console.log(`${name.padEnd(12)} 중앙값 ${at(list, 0.5)} · 90% ${at(list, 0.9)} · 최대 ${at(list, 1)}`);
console.log(`${size}명 × ${teams}팀 · ${squadOrder} · ${winMode} · 체력 ${settings.targetScore * 2} · ${games}판 (안 끝난 판 ${results.filter(r => r.state.phase !== 'ended').length})`);
line('턴(바퀴)', sorted(r => r.state.turn));
line('차례 수', sorted(r => r.turns));
line('게이지 변화', sorted(r => r.gauges));
const wins = Array.from({ length: teams }, () => 0);
for (const { state } of results) {
  const seats = [...new Set(state.turnOrder.map(s => (Object.keys(state.squads!) as SquadId[]).find(id => state.squads![id]!.sides.includes(s))!))];
  seats.forEach((id, i) => { if (state.squads![id]!.finish?.rank === 1) wins[i]++; });
}
console.log(`먼저 두는 팀부터 1위율: ${wins.map(w => `${Math.round((w / results.length) * 100)}%`).join(' · ')}`);
