/* 三拿一 · 牌型判定（v0.3：按本局牌力顺序相邻对子组成拖拉机） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./constants'), require('./deck'));
  else root.SNY_PATTERNS = factory(root.SNY_CONST, root.SNY_DECK);
})(typeof self !== 'undefined' ? self : this, function (C, D) {
  'use strict';

  const RANKS_DESC = C.RANKS.slice().reverse(); // A,K,Q,J,10,9,8,7,6,5,4,3,2

  function pairKey(card) { return card.suit + ':' + card.rank; }

  /** 两张牌是否构成对子（同花色同点数） */
  function isPair(cards) {
    return cards.length === 2 && cards[0].suit === cards[1].suit && cards[0].rank === cards[1].rank;
  }

  /** 主牌牌力阶梯槽位：越小越强；非主牌返回 null
   *  有主: 0中心5, 1大王, 2小王, 3黑桃A, 4正2, 5副2, 6+主花色普通牌（按本局牌力顺序，5/2已抽走）
   *  无主: 0大王, 1小王, 2黑桃A, 3所有2（等大同一槽）
   */
  function trumpSlot(card, trumpSuit) {
    if (!D.isTrump(card, trumpSuit)) return null;
    if (!trumpSuit) {
      if (card.rank === C.JOKER_BIG) return 0;
      if (card.rank === C.JOKER_SMALL) return 1;
      if (D.isSpadeA(card)) return 2;
      if (card.rank === '2') return 3;
      return null;
    }
    if (D.isCenterFive(card, trumpSuit)) return 0;
    if (card.rank === C.JOKER_BIG) return 1;
    if (card.rank === C.JOKER_SMALL) return 2;
    if (D.isSpadeA(card)) return 3;
    if (card.rank === '2') return card.suit === trumpSuit ? 4 : 5; // 正2 / 副2
    if (card.suit === trumpSuit) {
      // 主花色普通牌按本局牌力顺序排槽：跳过 5、2；黑桃主时 A 已是黑桃A(槽3)
      const mainRanks = RANKS_DESC.filter(r => r !== '5' && r !== '2' && !(trumpSuit === 'S' && r === 'A'));
      const i = mainRanks.indexOf(card.rank);
      return i < 0 ? null : 6 + i;
    }
    return null;
  }

  /** 副牌花色内槽位：按本局该花色剩余点数从大到小（2 与黑桃A已抽走） */
  function sideSlot(card) {
    const desc = RANKS_DESC.filter(r => r !== '2' && !(card.suit === 'S' && r === 'A'));
    return desc.indexOf(card.rank);
  }

  /** 把一组牌拆成对子，返回每个对子的槽位数组；不合法返回 null */
  function pairSlots(cards, slotFn) {
    if (cards.length < 4 || cards.length % 2 !== 0) return null;
    const counts = new Map();
    for (const c of cards) {
      const k = pairKey(c);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const slots = [];
    for (const [k, n] of counts) {
      if (n !== 2) return null;
      const c = cards.find(x => pairKey(x) === k);
      const s = slotFn(c);
      if (s === null || s === undefined || s < 0) return null;
      slots.push(s);
    }
    slots.sort((a, b) => a - b);
    for (let i = 1; i < slots.length; i++) {
      if (slots[i] === slots[i - 1] || slots[i] !== slots[i - 1] + 1) return null;
    }
    return slots;
  }

  /** 主牌拖拉机：全部主牌、可跨花色/跨特殊对子，按本局主牌牌力顺序相邻 */
  function isTrumpTractor(cards, trumpSuit) {
    if (!cards.every(c => D.isTrump(c, trumpSuit))) return false;
    return pairSlots(cards, c => trumpSlot(c, trumpSuit)) !== null;
  }

  /** 副牌拖拉机：同一副牌花色、按该花色本局剩余点数顺序相邻 */
  function isSideTractor(cards, trumpSuit) {
    if (cards.length < 4 || cards.length % 2 !== 0) return false;
    const suit = cards[0].suit;
    if (cards.some(c => c.suit !== suit || D.isTrump(c, trumpSuit))) return false;
    return pairSlots(cards, c => sideSlot(c)) !== null;
  }

  /** 通用拖拉机判定 */
  function isTractor(cards, trumpSuit) {
    return isTrumpTractor(cards, trumpSuit) || isSideTractor(cards, trumpSuit);
  }

  /** 拖拉机最高对子槽位（用于比大小；越小越强）。非拖拉机返回 null */
  function tractorTopSlot(cards, trumpSuit) {
    if (isTrumpTractor(cards, trumpSuit)) {
      const slots = pairSlots(cards, c => trumpSlot(c, trumpSuit));
      return slots ? Math.min(...slots) : null;
    }
    if (isSideTractor(cards, trumpSuit)) {
      const slots = pairSlots(cards, c => sideSlot(c));
      return slots ? Math.min(...slots) : null;
    }
    return null;
  }

  return {
    isPair, trumpSlot, sideSlot,
    isTrumpTractor, isSideTractor, isTractor, tractorTopSlot
  };
});
