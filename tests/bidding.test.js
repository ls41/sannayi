const assert = require('assert');
const C = require('../src/constants');
const D = require('../src/deck');
const B = require('../src/bidding');

const deck = D.createDeck();
const mcard = deck.filter(D.isMobilityTrump); // 14 张

function handWith(mobilityCount) {
  const others = deck.filter(c => !D.isMobilityTrump(c)).slice(0, 25 - mobilityCount);
  return [...mcard.slice(0, mobilityCount), ...others];
}

// 机动主计数
assert.strictEqual(B.mobilityTrumpCount(deck), 14);
assert.strictEqual(B.mobilityTrumpCount(handWith(4)), 4);

// 最低叫分：<4 不能叫；4→85；5→95；6→105；7→115
assert.strictEqual(B.minBidForHand(handWith(3)), null);
assert.strictEqual(B.minBidForHand(handWith(4)), 85);
assert.strictEqual(B.minBidForHand(handWith(5)), 95);
assert.strictEqual(B.minBidForHand(handWith(6)), 105);
assert.strictEqual(B.minBidForHand(handWith(7)), 115);

// 不叫永远合法
assert.strictEqual(B.isLegalBid(handWith(0), null, 100), true);
assert.strictEqual(B.isLegalBid(handWith(5), null, 100), true);

// 4 个机动主：最低 85；首叫 85 合法；80 非法；当前 85 时 90 合法、85 非法
assert.strictEqual(B.isLegalBid(handWith(4), 85, null), true);
assert.strictEqual(B.isLegalBid(handWith(4), 80, null), false);
assert.strictEqual(B.isLegalBid(handWith(4), 90, 85), true);
assert.strictEqual(B.isLegalBid(handWith(4), 85, 85), false);

// 5 个机动主：最低 95；当前 85 时 90 非法（低于门槛），95 合法
assert.strictEqual(B.isLegalBid(handWith(5), 90, 85), false);
assert.strictEqual(B.isLegalBid(handWith(5), 95, 85), true);
assert.strictEqual(B.isLegalBid(handWith(5), 95, null), true);

// 3 个机动主：只能不叫
assert.strictEqual(B.isLegalBid(handWith(3), 85, null), false);

// 步长与倍数
assert.strictEqual(B.isLegalBid(handWith(4), 87, 85), false);
assert.strictEqual(B.isLegalBid(handWith(4), 92, 85), false);

// 过关线
assert.strictEqual(B.takeLine(85), 120);
assert.strictEqual(B.takeLine(95), 110);
assert.strictEqual(B.takeLine(100), 105);
assert.strictEqual(B.farmersWin(120, 85), true);
assert.strictEqual(B.farmersWin(119, 85), false);
assert.strictEqual(B.farmersWin(110, 95), true);
assert.strictEqual(B.farmersWin(94, 110), false);
assert.strictEqual(B.farmersWin(95, 110), true);

console.log('✅ bidding.test.js 全部通过：机动主门槛 / +5叫分 / 过关线 205-C');
