/* 三拿一 · 牌堆、发牌、基础牌力工具（浏览器 / Node 通用） */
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

  /** 是否级牌（任意花色、任意副） */
  function isLevelCard(card, level) {
    return !isJoker(card) && card.rank === level;
  }

  /** 是否主牌：王 / 级牌 / 主花色 */
  function isTrump(card, level, trumpSuit) {
    return isJoker(card) || isLevelCard(card, level) || card.suit === trumpSuit;
  }

  /** 主牌牌力值：越大越强；仅对 isTrump 的牌有意义
   *  大王 1000 > 小王 900 > 主级牌 800 > 副级牌 700（三门等大）
   *  > 主花色非级牌 600+点数索引（2=0 … A=12）
   */
  function trumpStrength(card, level, trumpSuit) {
    if (card.rank === C.JOKER_BIG) return 1000;
    if (card.rank === C.JOKER_SMALL) return 900;
    if (isLevelCard(card, level)) {
      return card.suit === trumpSuit ? 800 : 700;
    }
    if (card.suit === trumpSuit) {
      return 600 + C.RANKS.indexOf(card.rank);
    }
    return -1; // 非主牌
  }

  /** 副牌点数索引：2=0 … A=12（仅同花色比较用） */
  function sideRankIndex(card) {
    return C.RANKS.indexOf(card.rank);
  }

  function cardLabel(card) {
    if (card.rank === C.JOKER_BIG) return '大王';
    if (card.rank === C.JOKER_SMALL) return '小王';
    return (C.SUIT_NAMES[card.suit] || '?') + card.rank;
  }

  /** 等级前进 n 步，返回 { level, passedA } */
  function advanceLevel(level, n) {
    const i = C.LEVEL_ORDER.indexOf(level);
    if (i < 0) throw new Error('未知等级: ' + level);
    const target = i + n;
    if (target >= C.LEVEL_ORDER.length) return { level: 'A', passedA: true };
    return { level: C.LEVEL_ORDER[target], passedA: false };
  }

  return {
    createDeck, shuffle, deal,
    cardPoints, totalPoints,
    isJoker, isLevelCard, isTrump, trumpStrength, sideRankIndex, cardLabel, advanceLevel
  };
});
