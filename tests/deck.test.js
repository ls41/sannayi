const assert = require('assert');
const C = require('../src/constants');
const D = require('../src/deck');

// 1) 牌堆
const deck = D.createDeck();
assert.strictEqual(deck.length, 108, '应为 108 张');
assert.strictEqual(new Set(deck.map(c => c.id)).size, 108, 'id 唯一');
assert.strictEqual(deck.filter(c => c.rank === C.JOKER_BIG).length, 2, '2 张大王');
assert.strictEqual(deck.filter(c => c.rank === C.JOKER_SMALL).length, 2, '2 张小王');
assert.strictEqual(deck.filter(c => c.suit === 'S').length, 26, '黑桃 26 张');
assert.strictEqual(D.totalPoints(deck), 200, '总分 200');

// 2) 机动主共 14 张
const mobility = deck.filter(D.isMobilityTrump);
assert.strictEqual(mobility.length, 14, '机动主 = 4王 + 2黑桃A + 8张2');
assert.strictEqual(mobility.filter(c => c.suit === 'J').length, 4);
assert.strictEqual(mobility.filter(c => c.suit === 'S' && c.rank === 'A').length, 2);
assert.strictEqual(mobility.filter(c => c.rank === '2').length, 8);

// 3) 洗牌 + 发牌
let seed = 123456789;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const shuffled = D.shuffle(deck, rng);
assert.strictEqual(new Set(shuffled.map(c => c.id)).size, 108, '洗牌不丢牌');
const { hands, bottom } = D.deal(shuffled);
assert.strictEqual(hands.length, 4);
hands.forEach((h, i) => assert.strictEqual(h.length, 25, `玩家${i} 25 张`));
assert.strictEqual(bottom.length, 8, '底牌 8 张');
assert.strictEqual(new Set([...hands.flat(), ...bottom].map(c => c.id)).size, 108, '发牌合并为 108 张');

const mk = (suit, rank, deckNo = 0) => ({ id: 0, deck: deckNo, suit, rank });

// 4) 有主牌力：主花色 ♥
const T = 'H';
const s = c => D.trumpStrength(c, T);
assert.strictEqual(s(mk('H', '5')), C.RULES.STRENGTH.CENTER_FIVE, '中心5 最大');
assert(s(mk('H', '5')) > s(mk('J', 'BJ')), '中心5 > 大王');
assert(s(mk('J', 'BJ')) > s(mk('J', 'SJ')), '大王 > 小王');
assert(s(mk('J', 'SJ')) > s(mk('S', 'A')), '小王 > 黑桃A');
assert(s(mk('S', 'A')) > s(mk('H', '2')), '黑桃A > 正2');
assert(s(mk('H', '2')) > s(mk('S', '2')), '正2 > 副2');
assert.strictEqual(s(mk('S', '2')), s(mk('D', '2')), '副2 等大');
assert.strictEqual(s(mk('D', '2')), s(mk('C', '2')));
assert(s(mk('C', '2')) > s(mk('H', 'A')), '副2 > 主A');
assert(s(mk('H', 'A')) > s(mk('H', 'K')), '主A > 主K');
assert(s(mk('H', '6')) > s(mk('H', '4')), '主6 > 主4');
assert(s(mk('H', '4')) > s(mk('H', '3')), '主4 > 主3');
assert.strictEqual(s(mk('S', 'K')), -1, '副牌返回 -1');
assert(D.isTrump(mk('H', '5'), T) && D.isCenterFive(mk('H', '5'), T));
assert(D.isTrump(mk('S', 'A'), T), '黑桃A 固定主牌');
assert(D.isTrump(mk('C', '2'), T), '所有2都是主牌');
assert(!D.isTrump(mk('S', '5'), T), '非主花色5是副牌');
assert(D.isTrump(mk('H', '3'), T), '主花色3是主牌');

// 5) 主花色为黑桃：黑桃A仍按参谋算，不重复按普通主A
const S5 = c => D.trumpStrength(c, 'S');
assert.strictEqual(S5(mk('S', '5')), C.RULES.STRENGTH.CENTER_FIVE);
assert.strictEqual(S5(mk('S', 'A')), C.RULES.STRENGTH.SPADE_A);
assert.strictEqual(S5(mk('S', '2')), C.RULES.STRENGTH.MAIN_TWO);
assert.strictEqual(S5(mk('H', '2')), C.RULES.STRENGTH.OFF_TWO);
assert.strictEqual(S5(mk('S', 'K')), 1000 + C.RANKS.indexOf('K'));
assert(!D.isTrump(mk('H', '5'), 'S'));

// 6) 无主：5 变普通牌，只有机动主算主牌，所有2等大
const N = null;
assert(!D.isTrump(mk('H', '5'), N), '无主时5是普通牌');
assert(!D.isCenterFive(mk('H', '5'), N));
assert.strictEqual(D.trumpStrength(mk('H', '5'), N), -1);
assert.strictEqual(D.trumpStrength(mk('H', 'A'), N), -1);
assert.strictEqual(D.trumpStrength(mk('S', 'A'), N), C.RULES.STRENGTH.SPADE_A);
assert.strictEqual(D.trumpStrength(mk('H', '2'), N), C.RULES.STRENGTH.OFF_TWO);
assert.strictEqual(D.trumpStrength(mk('S', '2'), N), C.RULES.STRENGTH.OFF_TWO);
assert(D.trumpStrength(mk('S', 'A'), N) > D.trumpStrength(mk('S', '2'), N), '黑桃A > 所有2');
assert(D.isTrump(mk('J', 'BJ'), N) && D.isTrump(mk('S', 'A'), N) && D.isTrump(mk('D', '2'), N));

// 7) 牌面分值
assert.strictEqual(D.cardPoints(mk('H', '5')), 5);
assert.strictEqual(D.cardPoints(mk('H', '10')), 10);
assert.strictEqual(D.cardPoints(mk('H', 'K')), 10);
assert.strictEqual(D.cardPoints(mk('H', 'A')), 0);
assert.strictEqual(D.cardPoints(mk('H', '2')), 0);

console.log('✅ deck.test.js 全部通过：108张 / 14机动主 / 中心5体系 / 无主 / 分值');
