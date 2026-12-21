/* 三拿一 · 叫分规则工具（浏览器 / Node 通用） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./constants'), require('./deck'));
  else root.SNY_BIDDING = factory(root.SNY_CONST, root.SNY_DECK);
})(typeof self !== 'undefined' ? self : this, function (C, D) {
  'use strict';
  const R = C.RULES;

  /** 手牌中的机动主数量 */
  function mobilityTrumpCount(hand) {
    return hand.filter(D.isMobilityTrump).length;
  }

  /** 手牌最低叫分；不足 4 个机动主返回 null（只能不叫） */
  function minBidForHand(hand) {
    const m = mobilityTrumpCount(hand);
    if (m < R.BID_MIN_MOBILITY) return null;
    return R.BID_BASE_AMOUNT + (m - R.BID_BASE_MOBILITY) * R.BID_PER_EXTRA_MOBILITY;
  }

  /**
   * 校验一次叫分动作
   * @param {Array} hand 手牌
   * @param {number|null} amount 报分；null 表示不叫
   * @param {number|null} currentHigh 当前最高叫分（尚无则 null）
   */
  function isLegalBid(hand, amount, currentHigh = null) {
    if (amount === null || amount === undefined) return true; // 不叫永远允许
    if (!Number.isInteger(amount)) return false;
    if (amount % R.BID_STEP !== 0) return false;
    const min = minBidForHand(hand);
    if (min === null) return false;
    if (amount < min) return false;
    if (currentHigh !== null && amount < currentHigh + R.BID_STEP) return false;
    return true;
  }

  /** 闲家过关线：205 - 叫分 */
  function takeLine(call) {
    return R.TAKE_BASE - call;
  }

  /** 是否过关 */
  function farmersWin(farmerScore, call) {
    return farmerScore + call >= R.TAKE_BASE;
  }

  return { mobilityTrumpCount, minBidForHand, isLegalBid, takeLine, farmersWin };
});
