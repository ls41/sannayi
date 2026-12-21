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

// 2) 洗牌 + 发牌
let seed = 123456789;
const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const shuffled = D.shuffle(deck, rng);
assert.strictEqual(new Set(shuffled.map(c => c.id)).size, 108, '洗牌不丢牌');
const { hands, bottom } = D.deal(shuffled);
assert.strictEqual(hands.length, 4);
hands.forEach((h, i) => assert.strictEqual(h.length, 25, `玩家${i} 25 张`));
assert.strictEqual(bottom.length, 8, '底牌 8 张');
assert.strictEqual(new Set([...hands.flat(), ...bottom].map(c => c.id)).size, 108, '发牌合并为 108 张');

// 3) 级牌/主牌判定：打 5，主 ♠
const mk = (suit, rank, deckNo = 0) => ({ id: 0, deck: deckNo, suit, rank });
const level = '5', trump = 'S';
const str = c => D.trumpStrength(c, level, trump);
assert(str(mk('J', 'BJ')) > str(mk('J', 'SJ')));
assert(str(mk('J', 'SJ')) > str(mk('S', '5')));
assert(str(mk('S', '5')) > str(mk('H', '5')));
assert.strictEqual(str(mk('H', '5')), str(mk('D', '5')), '副级牌三门等大');
assert.strictEqual(str(mk('D', '5')), str(mk('C', '5')));
assert(str(mk('C', '5')) > str(mk('S', 'A')));
assert(str(mk('S', 'A')) > str(mk('S', '4')));
assert(str(mk('S', '4')) > str(mk('S', '3')));
assert(str(mk('S', '3')) > str(mk('S', '2')));
assert.strictEqual(str(mk('H', 'A')), -1, '非主花色是副牌');
assert(D.isLevelCard(mk('H', '5'), '5'), '副级牌也是级牌');
assert(D.isTrump(mk('H', '5'), '5', 'S'), '副级牌是主牌');
assert(!D.isTrump(mk('H', '6'), '5', 'S'), '红桃6是副牌');
assert(D.isTrump(mk('S', '2'), '5', 'S'), '主花色2是主牌');

// 4) 牌面分值
assert.strictEqual(D.cardPoints(mk('H', '5')), 5);
assert.strictEqual(D.cardPoints(mk('H', '10')), 10);
assert.strictEqual(D.cardPoints(mk('H', 'K')), 10);
assert.strictEqual(D.cardPoints(mk('H', 'A')), 0);

// 5) 等级推进
assert.deepStrictEqual(D.advanceLevel('2', 3), { level: '5', passedA: false });
assert.deepStrictEqual(D.advanceLevel('K', 1), { level: 'A', passedA: false });
assert.deepStrictEqual(D.advanceLevel('K', 2), { level: 'A', passedA: true });
assert.deepStrictEqual(D.advanceLevel('A', 1), { level: 'A', passedA: true });

console.log('✅ deck.test.js 全部通过：108 张 / 4×25+8 / 主牌牌力 / 分值 / 升级');
