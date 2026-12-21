/* 三拿一 · 牌堆、发牌、v0.2 牌力工具（浏览器 / Node 通用） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./constants'));
  else root.SNY_DECK = factory(root.SNY_CONST);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  /** 生成两副牌共 108 张，每张有唯一 id（0..107） */
  function createDeck() {
    const cards = [];
    let id = 0;
    for (let d = 0; d < C.RULES.DECKS; d++) {
      for (const suit of C.SUITS) {
        for (const rank of C.RANKS) {
          cards.push({ id: id++, deck: d, suit, rank });
        }
      }
      cards.push({ id: id++, deck: d, suit: 'J', rank: C.JOKER_SMALL });
      cards.push({ id: id++, deck: d, suit: 'J', rank: C.JOKER_BIG });
    }
    return cards;
  }

  /** 费雪耶茨洗牌；rng 可注入用于测试 */
  function shuffle(cards, rng = Math.random) {
    const a = cards.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** 发牌：每人 25 张 + 底牌 8 张 */
  function deal(cards) {
    if (cards.length !== C.RULES.PLAYERS * C.RULES.HAND_SIZE + C.RULES.BOTTOM_SIZE) {
      throw new Error('牌数必须为 108');
    }
    const hands = Array.from({ length: C.RULES.PLAYERS }, () => []);
    let p = 0;
    for (let i = 0; i < C.RULES.PLAYERS * C.RULES.HAND_SIZE; i++) {
      hands[p].push(cards[i]);
      p = (p + 1) % C.RULES.PLAYERS;
    }
    const bottom = cards.slice(C.RULES.PLAYERS * C.RULES.HAND_SIZE);
    return { hands, bottom };
  }

  function cardPoints(card) {
    return C.POINTS_BY_RANK[card.rank] || 0;
  }

  function totalPoints(cards) {
    return cards.reduce((s, c) => s + cardPoints(c), 0);
  }

  function isJoker(card) { return card.suit === 'J'; }

  /** 黑桃A（参谋）：固定主牌 */
  function isSpadeA(card) { return card.suit === 'S' && card.rank === 'A'; }

  /** 机动主 = 大小王 + 黑桃A + 所有 2；共 14 张 */
  function isMobilityTrump(card) {
    return isJoker(card) || isSpadeA(card) || card.rank === '2';
  }

  /** 中心5 = 主花色的 5；无主时为 false */
  function isCenterFive(card, trumpSuit) {
    return !!trumpSuit && card.suit === trumpSuit && card.rank === '5';
  }

  /** 是否主牌：机动主 + 主花色全部牌；无主时只有机动主 */
  function isTrump(card, trumpSuit) {
    return isMobilityTrump(card) || (!!trumpSuit && card.suit === trumpSuit);
  }

  /** 主牌牌力值；非主牌返回 -1
   *  有主: 中心5 > 大王 > 小王 > 黑桃A > 正2 > 副2 > 主花色普通牌
   *  无主: 大王 > 小王 > 黑桃A > 所有2等大
   */
  function trumpStrength(card, trumpSuit) {
    const S = C.RULES.STRENGTH;
    if (isCenterFive(card, trumpSuit)) return S.CENTER_FIVE;
    if (card.rank === C.JOKER_BIG) return S.BIG_JOKER;
    if (card.rank === C.JOKER_SMALL) return S.SMALL_JOKER;
    if (isSpadeA(card)) return S.SPADE_A;
    if (card.rank === '2') {
      return (trumpSuit && card.suit === trumpSuit) ? S.MAIN_TWO : S.OFF_TWO;
    }
    if (trumpSuit && card.suit === trumpSuit) {
      return S.MAIN_BASE + C.RANKS.indexOf(card.rank);
    }
    return -1;
  }

  /** 副牌牌力值（仅同花色内比较）：100 + 点数索引 */
  function sideStrength(card) {
    return C.RULES.STRENGTH.SIDE_BASE + C.RANKS.indexOf(card.rank);
  }

  function cardLabel(card) {
    if (card.rank === C.JOKER_BIG) return '大王';
    if (card.rank === C.JOKER_SMALL) return '小王';
    return (C.SUIT_NAMES[card.suit] || '?') + card.rank;
  }

  return {
    createDeck, shuffle, deal,
    cardPoints, totalPoints,
    isJoker, isSpadeA, isMobilityTrump, isCenterFive, isTrump,
    trumpStrength, sideStrength, cardLabel
  };
});
