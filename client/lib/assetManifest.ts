// ⚠️ 자동 생성 파일 — 직접 수정하지 말 것.
// scripts/generateAssetManifest.mjs 가 public/ 을 훑어 만든다 (npm run gen:assets).
// public/ 에 사운드나 이미지를 추가/삭제한 뒤 dev/build를 다시 돌리면 갱신된다.

export type SfxName = 'sheep' | 'mermaid' | 'tiger' | 'rabbit' | 'card_flip' | 'card' | 'bomb' | 'thud' | 'bleed' | 'heal' | 'level_up' | 'promotion' | 'unpack' | 'whoosh' | 'rise' | 'healfull' | 'heal1' | 'heal2' | 'page' | 'break' | 'shield_slash' | 'shield_impact' | 'shield' | 'sell_small' | 'sell_medium' | 'sell_large';

/** 효과음 — 접두사별 파일 목록(같은 접두사 안에서 무작위로 하나 재생) */
export const SFX_MANIFEST: Record<SfxName, string[]> = {
  "sheep": [
    "/sounds/sheep_1.mp3",
    "/sounds/sheep_2.mp3",
    "/sounds/sheep_3.mp3",
    "/sounds/sheep_4.mp3",
    "/sounds/sheep_5.mp3",
    "/sounds/sheep_6.mp3"
  ],
  "mermaid": [
    "/sounds/mermaid_1.mp3",
    "/sounds/mermaid_2.mp3",
    "/sounds/mermaid_3.mp3"
  ],
  "tiger": [
    "/sounds/tiger_1.mp3",
    "/sounds/tiger_2.mp3",
    "/sounds/tiger_3.mp3"
  ],
  "rabbit": [
    "/sounds/rabbit_1.mp3",
    "/sounds/rabbit_2.mp3",
    "/sounds/rabbit_3.mp3",
    "/sounds/rabbit_4.mp3",
    "/sounds/rabbit_5.mp3"
  ],
  "card_flip": [
    "/sounds/card_flip.mp3"
  ],
  "card": [
    "/sounds/card_1.mp3",
    "/sounds/card_2.mp3"
  ],
  "bomb": [
    "/sounds/bomb.wav"
  ],
  "thud": [
    "/sounds/thud.wav"
  ],
  "bleed": [
    "/sounds/bleed.mp3"
  ],
  "heal": [
    "/sounds/heal.mp3"
  ],
  "level_up": [
    "/sounds/level_up.mp3"
  ],
  "promotion": [
    "/sounds/promotion.mp3"
  ],
  "unpack": [
    "/sounds/unpack.mp3"
  ],
  "whoosh": [
    "/sounds/whoosh.mp3"
  ],
  "rise": [
    "/sounds/rise.mp3"
  ],
  "healfull": [
    "/sounds/healfull.mp3"
  ],
  "heal1": [
    "/sounds/heal1.mp3"
  ],
  "heal2": [
    "/sounds/heal2.mp3"
  ],
  "page": [
    "/sounds/page.mp3"
  ],
  "break": [
    "/sounds/break_glass1.mp3",
    "/sounds/break_glass2.mp3",
    "/sounds/break_hard.mp3"
  ],
  "shield_slash": [
    "/sounds/shield_slash.mp3"
  ],
  "shield_impact": [
    "/sounds/shield_impact_1.mp3",
    "/sounds/shield_impact_2.mp3",
    "/sounds/shield_impact_3.mp3"
  ],
  "shield": [
    "/sounds/shield.mp3"
  ],
  "sell_small": [
    "/sounds/sell_small.mp3"
  ],
  "sell_medium": [
    "/sounds/sell_medium.mp3"
  ],
  "sell_large": [
    "/sounds/sell_large.mp3"
  ]
};

/** 배경음악 — 용량이 커서 프리로드하지 않고 재생 시 스트리밍한다. */
export const BGM_FILES: string[] = [
  "/sounds/bgm_game1.mp3",
  "/sounds/bgm_game2.mp3",
  "/sounds/bgm_main.mp3",
  "/sounds/bgm_opening.mp3"
];

/** 게임 시작 전에 미리 받아둘 이미지 */
export const IMAGE_FILES: string[] = [
  "/places/dock.png",
  "/places/dock_text.png",
  "/places/forest_road.png",
  "/places/forest_road_text.png",
  "/places/house.png",
  "/places/house_text.png",
  "/places/river_road.png",
  "/places/river_road_text.png",
  "/skills/pass_skill.webp",
  "/skills/v1/mermaid_skill.webp",
  "/skills/v1/rabbit_skill.webp",
  "/skills/v1/sheep_skill.webp",
  "/skills/v1/tiger_skill.webp",
  "/skills/v2/mermaid_skill.webp",
  "/skills/v2/rabbit_skill.webp",
  "/skills/v2/sheep_skill.webp",
  "/skills/v2/tiger_skill.webp",
  "/skills/vmax/mermaid_skill.webp",
  "/skills/vmax/rabbit_skill.webp",
  "/skills/vmax/sheep_skill.webp",
  "/skills/vmax/tiger_skill.webp",
  "/emoticon/default/mermaid_burn.png",
  "/emoticon/default/mermaid_cry.png",
  "/emoticon/default/mermaid_focus.png",
  "/emoticon/default/mermaid_happy.png",
  "/emoticon/default/mermaid_stone.png",
  "/emoticon/default/rabbit_burn.png",
  "/emoticon/default/rabbit_cry.png",
  "/emoticon/default/rabbit_focus.png",
  "/emoticon/default/rabbit_happy.png",
  "/emoticon/default/rabbit_stone.png",
  "/emoticon/default/sheep_burn.png",
  "/emoticon/default/sheep_cry.png",
  "/emoticon/default/sheep_focus.png",
  "/emoticon/default/sheep_happy.png",
  "/emoticon/default/sheep_stone.png",
  "/emoticon/default/tiger_burn.png",
  "/emoticon/default/tiger_cry.png",
  "/emoticon/default/tiger_focus.png",
  "/emoticon/default/tiger_happy.png",
  "/emoticon/default/tiger_stone.png",
  "/emoticon/spticon/argh.webp",
  "/emoticon/spticon/awkward.webp",
  "/emoticon/spticon/bump.webp",
  "/emoticon/spticon/deleted.webp",
  "/emoticon/spticon/face26.webp",
  "/emoticon/spticon/hungry.webp",
  "/emoticon/spticon/pleased.webp",
  "/emoticon/spticon/pray.webp",
  "/emoticon/spticon/rich.webp",
  "/emoticon/spticon/scold.webp",
  "/emoticon/spticon/sexy.webp",
  "/emoticon/spticon/tears.webp",
  "/emoticon/spticon/thumbs_down.webp",
  "/emoticon/spticon/thumbs_up.webp",
  "/emoticon/spticon/trembling.webp",
  "/emoticon/hands/fist.webp",
  "/emoticon/hands/point.webp",
  "/emoticon/hands/thumbs_down.webp",
  "/emoticon/hands/thumbs_up.webp",
  "/emoticon/hands/wave.webp",
  "/howto/face_mermaid.webp",
  "/howto/face_rabbit.webp",
  "/howto/face_sheep.webp",
  "/howto/face_tiger.webp",
  "/howto/how_IPs.png",
  "/howto/how_places.png",
  "/howto/how_skills.png",
  "/lobby/loading_bg.webp",
  "/lobby/loading_bg_2.webp",
  "/lobby/loading_bg_3.webp",
  "/lobby/logo.png",
  "/lobby/normal_play_card.webp",
  "/lobby/panel_join.webp",
  "/lobby/reinforce_play_card.webp",
  "/lobby/table_bg.webp",
  "/ui/back_board.png",
  "/ui/back_board_frame.webp",
  "/ui/back_board_plate.webp",
  "/ui/btn_circle_frame.svg",
  "/ui/btn_dice.webp",
  "/ui/btn_plank.webp",
  "/ui/btn_random.webp",
  "/ui/btn_spectator.webp",
  "/ui/btn_square_frame.svg",
  "/ui/btn_team_a.webp",
  "/ui/btn_team_b.webp",
  "/ui/button_bg.webp",
  "/ui/corner_bl.webp",
  "/ui/corner_br.webp",
  "/ui/corner_tl.webp",
  "/ui/corner_tr.webp",
  "/ui/hand_mermaid.webp",
  "/ui/hand_point.webp",
  "/ui/hand_rabbit.webp",
  "/ui/hand_sheep.webp",
  "/ui/hand_tiger.webp",
  "/ui/howto_board.webp",
  "/ui/howto_corner_bl.webp",
  "/ui/howto_corner_br.webp",
  "/ui/howto_corner_tl.webp",
  "/ui/howto_corner_tr.webp",
  "/ui/howto_title.webp",
  "/ui/icon_cog.webp",
  "/ui/icon_create.webp",
  "/ui/icon_help.webp",
  "/ui/icon_rank.webp",
  "/ui/input_box.webp",
  "/ui/laurel_book.webp",
  "/ui/medal_1.webp",
  "/ui/medal_2.webp",
  "/ui/pin.png",
  "/ui/pin_w.png",
  "/ui/pinned.png",
  "/ui/pinned_w.png",
  "/ui/skin_dice.webp",
  "/ui/skin_mermaid.webp",
  "/ui/skin_rabbit.webp",
  "/ui/skin_robot.webp",
  "/ui/skin_sheep.webp",
  "/ui/skin_tiger.webp",
  "/ui/skin/btn_l.svg",
  "/ui/skin/btn_m.svg",
  "/ui/skin/btn_r.svg",
  "/ui/skin/chip_off_l.svg",
  "/ui/skin/chip_off_m.svg",
  "/ui/skin/chip_off_r.svg",
  "/ui/skin/chip_on_l.svg",
  "/ui/skin/chip_on_m.svg",
  "/ui/skin/chip_on_r.svg",
  "/ui/skin/inp_l.svg",
  "/ui/skin/inp_m.svg",
  "/ui/skin/inp_r.svg",
  "/ui/skin/seat_clip.svg",
  "/ui/skin/seat_metal.svg",
  "/ui/skin/seat_metal_over.svg",
  "/ui/skin/seat_wood.svg",
  "/ui/skin/seat_wood_over.svg",
  "/play/acorn_bar.webp",
  "/play/acorn_mask.webp",
  "/play/arrow_wood.webp",
  "/play/bar_dark.webp",
  "/play/gauge.webp",
  "/play/gauge_fill.webp",
  "/play/gauge_track.webp",
  "/play/icon_acorn.webp",
  "/play/icon_cog.webp",
  "/play/icon_hourglass.webp",
  "/play/label_small.webp",
  "/play/pg_bar_md.webp",
  "/play/pg_card.webp",
  "/play/pg_square.webp",
  "/play/pg_strip.webp",
  "/play/pill_gold.webp",
  "/play/pill_green.webp",
  "/play/pill_red.webp",
  "/play/pill_wood.webp",
  "/play/plank.webp",
  "/play/play_bg.webp",
  "/play/play_frame.webp",
  "/play/result_bg.webp",
  "/play/result_bg_2.webp",
  "/play/result_bg_3.webp",
  "/play/result_bg_4.webp",
  "/play/upper_bar.webp"
];

/** 프리로드 대상 전체(효과음 + 이미지) */
export const PRELOAD_FILES: string[] = [
  ...Object.values(SFX_MANIFEST).flat(),
  ...IMAGE_FILES,
];
