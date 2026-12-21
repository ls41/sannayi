/* 三拿一 · 常量与可调参数（浏览器 / Node 通用） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SNY_CONST = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SUITS = ['S', 'H', 'D', 'C'];                 // 黑桃 红桃 方块 梅花
  const SUIT_NAMES = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const JOKER_SMALL = 'SJ';
  const JOKER_BIG = 'BJ';
  const POINTS_BY_RANK = { '5': 5, '10': 10, 'K': 10 };
  const TOTAL_POINTS = 200;

  const RULES = {
    PLAYERS: 4,
    DECKS: 2,
    HAND_SIZE: 25,
    BOTTOM_SIZE: 8,
    FARMERS: 3,

    // 叫分
    BID_START: 85,              // 起叫分
    BID_STEP: 5,                // 每次至少 +5
    BID_MIN_MOBILITY: 4,        // 至少 4 个机动主才可叫分
    BID_BASE_MOBILITY: 4,       // 4 个机动主 → 最低 85
    BID_BASE_AMOUNT: 85,
    BID_PER_EXTRA_MOBILITY: 10, // 每多 1 个机动主，最低叫分 +10（5→95, 6→105）

    // 过关：闲家总分 + 叫分 >= TAKE_BASE
    TAKE_BASE: 205,

    // 剿底倍数：最后一圈闲家赢，底牌分 ×2
    KOU_DI_MULTIPLIER: 2,

    // 牌力值（越大越强）
    STRENGTH: {
      CENTER_FIVE: 2000,   // 中心5（主花色5）
      BIG_JOKER: 1900,
      SMALL_JOKER: 1800,
      SPADE_A: 1700,       // 黑桃A（参谋），固定主牌，大于所有 2
      MAIN_TWO: 1600,      // 正2（主花色2）
      OFF_TWO: 1500,       // 副2（其他三门2，等大；无主时所有2都是1500）
      MAIN_BASE: 1000,     // 主花色普通牌：1000 + 点数索引
      SIDE_BASE: 100       // 副牌：100 + 点数索引（仅同花色比较）
    }
  };

  return {
    SUITS, SUIT_NAMES, RANKS,
    JOKER_SMALL, JOKER_BIG,
    POINTS_BY_RANK, TOTAL_POINTS, RULES
  };
});
