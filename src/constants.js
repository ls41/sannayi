/* 三拿一 · 常量与可调参数（浏览器 / Node 通用） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SNY_CONST = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SUITS = ['S', 'H', 'D', 'C'];                 // 黑桃 红桃 方块 梅花
  const SUIT_NAMES = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const LEVEL_ORDER = RANKS.slice();                  // 2 → A
  const JOKER_SMALL = 'SJ';
  const JOKER_BIG = 'BJ';
  const JOKER_POINTS = { SJ: 0, BJ: 0 };
  const POINTS_BY_RANK = { '5': 5, '10': 10, 'K': 10 }; // 其余 0
  const TOTAL_POINTS = 200;

  const RULES = {
    PLAYERS: 4,
    DECKS: 2,
    HAND_SIZE: 25,
    BOTTOM_SIZE: 8,
    FARMERS: 3,
    // 闲家过线（拿下庄家）
    TAKE_LINE: 140,
    // 结算档位（按闲家总分 S 升序）
    SCORE_TIERS: [
      { max: 39,  result: 'dealer_crush',  dealerUp: 3, farmerUp: 0, rotate: false },
      { max: 79,  result: 'dealer_win',    dealerUp: 2, farmerUp: 0, rotate: false },
      { max: 109, result: 'dealer_small',  dealerUp: 1, farmerUp: 0, rotate: false },
      { max: 139, result: 'rotate_only',   dealerUp: 0, farmerUp: 0, rotate: true },
      { max: 169, result: 'farmers_take',  dealerUp: 0, farmerUp: 1, rotate: true },
      { max: 199, result: 'farmers_big',   dealerUp: 0, farmerUp: 2, rotate: true },
      { max: Infinity, result: 'farmers_all', dealerUp: 0, farmerUp: 3, rotate: true }
    ],
    // 抠底系数：tractor n 连对 = 2n+2；throw k 张 = 2k
    KOU_DI: { single: 2, pair: 4, tractor: (n) => 2 * n + 2, throw: (k) => 2 * k }
  };

  return {
    SUITS, SUIT_NAMES, RANKS, LEVEL_ORDER,
    JOKER_SMALL, JOKER_BIG, JOKER_POINTS,
    POINTS_BY_RANK, TOTAL_POINTS, RULES
  };
});
