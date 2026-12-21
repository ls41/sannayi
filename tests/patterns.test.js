const assert = require('assert');
const D = require('../src/deck');
const P = require('../src/patterns');

const mk = (suit, rank, deckNo = 0) => ({ id: 0, deck: deckNo, suit, rank });
const pair = (suit, rank) => [mk(suit, rank, 0), mk(suit, rank, 1)];
const flat = (arr) => arr.flat();

// 有主：主花色 ♥
const T = 'H';

// 基本对子
assert.strictEqual(P.isPair(pair('H', '5')), true);
assert.strictEqual(P.isPair([mk('H', '5', 0), mk('H', '5', 0)]), true);
assert.strictEqual(P.isPair([mk('H', '5'), mk('D', '5')]), false);

// 中心5对 + 大王对
assert.strictEqual(P.isTractor(flat([pair('H', '5'), pair('J', 'BJ')]), T), true);
// 大王对 + 小王对
assert.strictEqual(P.isTractor(flat([pair('J', 'BJ'), pair('J', 'SJ')]), T), true);
// 小王对 + 黑桃A对
assert.strictEqual(P.isTractor(flat([pair('J', 'SJ'), pair('S', 'A')]), T), true);
// 黑桃A对 + 正2对
assert.strictEqual(P.isTractor(flat([pair('S', 'A'), pair('H', '2')]), T), true);
// 正2对 + 副2对（任一花色副2）
assert.strictEqual(P.isTractor(flat([pair('H', '2'), pair('S', '2')]), T), true);
assert.strictEqual(P.isTractor(flat([pair('H', '2'), pair('D', '2')]), T), true);
// 副2对 + 主A对
assert.strictEqual(P.isTractor(flat([pair('C', '2'), pair('H', 'A')]), T), true);
// 主A对 + 主K对
assert.strictEqual(P.isTractor(flat([pair('H', 'A'), pair('H', 'K')]), T), true);
// 主6对 + 主4对：本局牌力顺序中 5 已抽为 中心5，因此相邻
assert.strictEqual(P.isTractor(flat([pair('H', '6'), pair('H', '4')]), T), true);

// 不相邻
assert.strictEqual(P.isTractor(flat([pair('H', '5'), pair('J', 'SJ')]), T), false); // 中心5+小王（隔大王）
assert.strictEqual(P.isTractor(flat([pair('H', 'A'), pair('H', 'Q')]), T), false);
// 两个不同的副2对同槽，不算连对
assert.strictEqual(P.isTractor(flat([pair('S', '2'), pair('D', '2')]), T), false);
// 三段副2同槽也不行
assert.strictEqual(P.isTractor(flat([pair('H', '2'), pair('S', '2'), pair('D', '2')]), T), false);
// 三连对：中心5+大王+小王
assert.strictEqual(P.isTractor(flat([pair('H', '5'), pair('J', 'BJ'), pair('J', 'SJ')]), T), true);
// 副牌拖拉机：同花色自然相邻，5 是普通牌
assert.strictEqual(P.isTractor(flat([pair('C', '4'), pair('C', '5')]), T), true);
assert.strictEqual(P.isTractor(flat([pair('C', '5'), pair('C', '6')]), T), true);
assert.strictEqual(P.isTractor(flat([pair('C', '4'), pair('C', '6')]), T), false);
// 副牌不能跨花色
assert.strictEqual(P.isTractor(flat([pair('C', '5'), pair('D', '6')]), T), false);
// 副牌 K-Q 是连对（黑桃A已抽走，黑桃 K-Q 仍是连对）
assert.strictEqual(P.isTractor(flat([pair('S', 'K'), pair('S', 'Q')]), T), true);
// 2 已抽走，任何花色 3-4 是连对，但 2-3 不是副牌连对
assert.strictEqual(P.isTractor(flat([pair('C', '3'), pair('C', '4')]), T), true);

// 主花色为黑桃：黑桃A是参谋（槽3），主花色普通牌从 K 开始（槽6）
const TS = 'S';
assert.strictEqual(P.isTractor(flat([pair('S', 'A'), pair('S', '2')]), TS), true); // 黑桃A + 正2
assert.strictEqual(P.isTractor(flat([pair('H', '2'), pair('S', 'K')]), TS), true); // 副2 + 主K
assert.strictEqual(P.isTractor(flat([pair('S', 'K'), pair('S', 'Q')]), TS), true);
assert.strictEqual(P.isTractor(flat([pair('S', 'A'), pair('S', 'K')]), TS), false); // A是参谋，不与K相邻

// 无主
const N = null;
assert.strictEqual(P.isTractor(flat([pair('J', 'BJ'), pair('J', 'SJ')]), N), true);
assert.strictEqual(P.isTractor(flat([pair('J', 'SJ'), pair('S', 'A')]), N), true);
assert.strictEqual(P.isTractor(flat([pair('S', 'A'), pair('D', '2')]), N), true);
assert.strictEqual(P.isTractor(flat([pair('H', '2'), pair('S', '2')]), N), false); // 无主时2全同槽
// 无主时 5 是普通牌：4-5-6 可连，4-6 不连
assert.strictEqual(P.isTractor(flat([pair('C', '4'), pair('C', '5')]), N), true);
assert.strictEqual(P.isTractor(flat([pair('C', '5'), pair('C', '6')]), N), true);
assert.strictEqual(P.isTractor(flat([pair('C', '4'), pair('C', '6')]), N), false);
// 无主时中心5不存在：♥5只是普通副牌
assert.strictEqual(P.isTractor(flat([pair('H', '5'), pair('J', 'BJ')]), N), false);

console.log('✅ patterns.test.js 全部通过：主牌跨特殊对子连对 / 副牌同花色连对 / 无主');
