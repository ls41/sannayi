const assert = require('assert');
const C = require('../src/constants');
const D = require('../src/deck');
const P = require('../src/patterns');
const E = require('../src/engine');
const Bot = require('../src/bot');

const deck = D.createDeck();
function pick(suit, rank, n = 2) {
  return deck.filter(c => c.suit === suit && c.rank === rank).slice(0, n);
}
function makeRng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// ---------- 拖拉机/首出 ----------
const T = 'H';
const c5pair = pick('H', '5'); // 中心5对
const bjpair = pick('J', 'BJ');
const sjpair = pick('J', 'SJ');
const saPair = pick('S', 'A');
const h2pair = pick('H', '2'); // 正2对
const s2pair = pick('S', '2'); // 副2对
let r = E.validateLead([], c5pair.concat(bjpair), T, []);
assert.strictEqual(r.ok, true, '中心5对+大王对=拖拉机');
assert.strictEqual(r.playType, 'tractor');
r = E.validateLead([], h2pair.concat(s2pair), T, []);
assert.strictEqual(r.ok, true, '正2对+副2对=拖拉机');

// 甩牌校验：♣K + ♣Q♣Q，对手有 ♣A -> 不成立
const throwCards = pick('C', 'K', 1).concat(pick('C', 'Q', 2));
const oppWithA = pick('C', 'A', 1).concat(pick('D', '3', 4));
r = E.validateLead([], throwCards, T, [oppWithA]);
assert.strictEqual(r.ok, false, '甩牌被同花色更大单张管住应不成立');
r = E.validateLead([], throwCards, T, [pick('D', '3', 5)]);
assert.strictEqual(r.ok, true, '无人可管时甩牌成立');

// ---------- 跟牌约束 ----------
const leadPair = pick('S', '9'); // 副牌黑桃对子
const followerHand = pick('S', '10').concat(pick('S', '8', 1), pick('S', '7', 1), pick('H', '3', 1), pick('C', '4', 1), pick('D', '6', 1));
assert.strictEqual(E.followContext(followerHand, leadPair, T).kind, 'full');
// 有对子必须跟对子
let v = E.validateFollow(followerHand, leadPair, pick('S', '10'), T);
assert.strictEqual(v.ok, true, '跟对子合法');
v = E.validateFollow(followerHand, leadPair, [pick('S', '10')[0], pick('S', '8')[0]], T);
assert.strictEqual(v.ok, false, '有对子不能拆成单张跟');

// 部分花色：必须出完该花色再补
const partialHand = [pick('S', '10')[0], pick('C', '4')[0], pick('C', '5')[0], pick('D', '6')[0]];
const leadPair2 = pick('S', '9');
const ctxP = E.followContext(partialHand, leadPair2, T);
assert.strictEqual(ctxP.kind, 'partial');
v = E.validateFollow(partialHand, leadPair2, [pick('C', '4')[0], pick('C', '5')[0]], T);
assert.strictEqual(v.ok, false, '部分花色必须包含该花色唯一一张');
v = E.validateFollow(partialHand, leadPair2, [partialHand[0], pick('C', '4')[0]], T);
assert.strictEqual(v.ok, true);

// 缺门：任意出，主牌同结构为毙牌
const voidHand = pick('D', '10').concat(pick('C', '4'));
v = E.validateFollow(voidHand, pick('S', '9', 1), [pick('D', '10')[0]], T);
assert.strictEqual(v.ok, true);
assert.strictEqual(v.label, '垫牌');
const trumpHand = pick('H', '3', 1).concat(pick('C', '4', 1));
v = E.validateFollow(trumpHand, pick('S', '9', 1), [trumpHand[0]], T);
assert.strictEqual(v.ok, true);
assert.strictEqual(v.label, '毙牌');

// ---------- 一圈胜负 ----------
const plays = [
  { player: 0, cards: pick('S', 'K', 1) },              // 副牌 K
  { player: 1, cards: pick('H', '3', 1) },              // 主牌 3 毙
  { player: 2, cards: pick('H', '5', 1) },              // 中心5 毙
  { player: 3, cards: pick('D', 'A', 1) }               // 其他副牌不能赢
];
let w = E.computeWinner(plays, T);
assert.strictEqual(w.winner, 2, '中心5 最大');

// ---------- 手牌排序：主牌居左降序，其余 S/H/C/D ----------
{
  const deckS = D.createDeck();
  const take = (suit, rank) => deckS.find(c => c.suit === suit && c.rank === rank);
  const h = [
    take('D', 'A'), take('C', '5'), take('S', 'K'), take('H', 'K'),
    take('S', '2'), take('H', 'A'), take('H', '2'), take('S', 'A'),
    take('J', 'BJ'), take('H', '5')
  ];
  const sorted = E.sortHand(h, 'H');
  const labels = sorted.map(D.cardLabel);
  // 主牌（♥5 中心5 > 大王 > ♠A 参谋 > ♥2 正2 > ♠2 副2 > ♥A > ♥K）在最左
  // 非主牌：黑桃 K → 梅花 5 → 方块 A
  assert.deepStrictEqual(labels.slice(0, 7), ['♥5', '大王', '♠A', '♥2', '♠2', '♥A', '♥K']);
  assert.deepStrictEqual(labels.slice(7), ['♠K', '♣5', '♦A']);
  // 无主：机动主置左，5 变普通牌按花色排
  const sortedN = E.sortHand([take('D', 'A'), take('C', '5'), take('S', 'K'), take('S', 'A'), take('H', '2'), take('J', 'BJ')], null);
  assert.deepStrictEqual(sortedN.map(D.cardLabel), ['大王', '♠A', '♥2', '♠K', '♣5', '♦A']);
}

// ---------- 逆时针与闲家分牌列表 ----------
assert.strictEqual(E.nextPlayer(0), 3);
assert.strictEqual(E.nextPlayer(1), 0);
const gOrder = new E.Game({ rng: () => 0 });
assert.deepStrictEqual(gOrder.state.bid.order, [0, 3, 2, 1], '叫分顺序应逆时针');

// ---------- 出牌动作气泡分类 ----------
{
  const deckA = D.createDeck();
  const take = (suit, rank, n = 1) => {
    const out = deckA.filter(c => c.suit === suit && c.rank === rank).slice(0, n);
    for (const c of out) { const i = deckA.indexOf(c); if (i >= 0) deckA.splice(i, 1); }
    return out;
  };
  const g = new E.Game({ rng: () => 0 });
  const H0 = [take('C', '3')[0], take('S', '3')[0]];
  const H3 = [take('C', '4')[0], take('D', '3')[0]];
  const H2 = [take('C', '5')[0], take('D', '4')[0]];
  const H1 = [take('S', '4')[0], take('D', '6')[0]];
  Object.assign(g.state, {
    phase: 'playing', trumpSuit: 'H', dealer: 1,
    hands: [H0, H1, H2, H3],
    trick: { leader: 0, plays: [], turn: 0 },
    tricksPlayed: 0, farmerScore: 0, farmerPointCards: [], lastTrick: null, bottom: take('D', '7')
  });
  let r = g.play(0, [H0[0].id]); assert.strictEqual(r.ok, true);
  assert.strictEqual(g.state.trick.plays[0].msg, '出牌');
  r = g.play(3, [H3[0].id]); assert.strictEqual(r.ok, true);
  assert.strictEqual(g.state.trick.plays[1].msg, '跟牌');
  r = g.play(2, [H2[0].id]); assert.strictEqual(r.ok, true);
  assert.strictEqual(g.state.trick.plays[2].msg, '上分');
  r = g.play(1, [H1[0].id]); assert.strictEqual(r.ok, true);
  assert.strictEqual(g.state.lastTrick.plays[3].msg, '填了');
}
{
  const deckB = D.createDeck();
  const take = (suit, rank, n = 1) => {
    const out = deckB.filter(c => c.suit === suit && c.rank === rank).slice(0, n);
    for (const c of out) { const i = deckB.indexOf(c); if (i >= 0) deckB.splice(i, 1); }
    return out;
  };
  const g = new E.Game({ rng: () => 0 });
  const H0 = [take('C', '3')[0], take('S', '3')[0]];
  const H3 = [take('H', '3')[0], take('D', '3')[0]];
  const H2 = [take('H', '4')[0], take('D', '4')[0]];
  const H1 = [take('S', '4')[0], take('D', '6')[0]];
  Object.assign(g.state, {
    phase: 'playing', trumpSuit: 'H', dealer: 1,
    hands: [H0, H1, H2, H3],
    trick: { leader: 0, plays: [], turn: 0 },
    tricksPlayed: 0, farmerScore: 0, farmerPointCards: [], lastTrick: null, bottom: take('D', '7')
  });
  assert.strictEqual(g.play(0, [H0[0].id]).ok, true);
  assert.strictEqual(g.play(3, [H3[0].id]).ok, true);
  assert.strictEqual(g.state.trick.plays[1].msg, '毙了');
  assert.strictEqual(g.play(2, [H2[0].id]).ok, true);
  assert.strictEqual(g.state.trick.plays[2].msg, '盖毙');
  assert.strictEqual(g.play(1, [H1[0].id]).ok, true);
  assert.strictEqual(g.state.lastTrick.plays[3].msg, '填了');
}

// ---------- 循环叫分（多轮竞价） ----------
{
  const g = new E.Game({ rng: () => 0 });
  assert.strictEqual(g.state.bid.turn, 0);
  // 0、3、2 连续不叫（尚无人叫分），不应结束，轮到 1
  for (const p of [0, 3, 2]) {
    assert.strictEqual(g.state.bid.turn, p);
    assert.strictEqual(g.bid(p, null).ok, true);
  }
  assert.strictEqual(g.state.phase, 'bidding');
  assert.strictEqual(g.state.bid.turn, 1);
  const amt = g.legalBidMin(1);
  assert.strictEqual(g.bid(1, amt).ok, true);
  assert.strictEqual(g.state.bid.passStreak, 0);
  assert.strictEqual(g.state.bid.turn, 0, '有人加价后应继续轮到下一家（之前不叫的也能再叫）');
  // 之前不叫的 0、3、2 依次再选择不叫 → 连续 3 家不叫，结束，1 当庄
  for (const p of [0, 3, 2]) {
    assert.strictEqual(g.state.bid.turn, p);
    assert.strictEqual(g.bid(p, null).ok, true);
  }
  assert.strictEqual(g.state.phase, 'trump');
  assert.strictEqual(g.state.dealer, 1);
  assert.strictEqual(g.state.call, amt);
}
{
  const g = new E.Game({ rng: () => 0 });
  const h = g.state.handNo;
  for (let i = 0; i < 4; i++) {
    const r = g.bid(g.state.bid.turn, null);
    assert.strictEqual(r.ok, true);
    if (i < 3) assert.strictEqual(g.state.phase, 'bidding');
    else assert.strictEqual(r.allPass, true, '四家都不叫应重新发牌');
  }
  assert.strictEqual(g.state.phase, 'bidding');
  assert.strictEqual(g.state.handNo, h + 1);
  assert.strictEqual(g.state.bid.currentHigh, null);
}
{
  // 0 叫 → 3 加价 → 2、1、0 不叫 → 3 当庄
  const g = new E.Game({ rng: () => 0 });
  const a0 = g.legalBidMin(0);
  assert.strictEqual(g.bid(0, a0).ok, true);
  assert.strictEqual(g.state.bid.turn, 3);
  assert.strictEqual(g.state.phase, 'bidding');
  const a3 = g.legalBidMin(3);
  assert(a3 >= a0 + 5);
  assert.strictEqual(g.bid(3, a3).ok, true);
  assert.strictEqual(g.state.bid.turn, 2);
  for (const p of [2, 1, 0]) {
    assert.strictEqual(g.state.bid.turn, p);
    assert.strictEqual(g.bid(p, null).ok, true);
  }
  assert.strictEqual(g.state.phase, 'trump');
  assert.strictEqual(g.state.dealer, 3);
  assert.strictEqual(g.state.call, a3);
}

// ---------- 全流程 Bot 压测 ----------
function playOneHand(seed) {
  const rng = makeRng(seed);
  const game = new E.Game({ rng });
  let bidTurns = 0;
  let lastPlayed = null;
  while (game.state.phase !== 'handEnd') {
    const s = game.state;
    if (s.phase === 'bidding') {
      const p = s.bid.turn;
      const amt = Bot.botBid(game, p, rng);
      const res = game.bid(p, amt);
      assert.strictEqual(res.ok, true, '叫分失败: ' + JSON.stringify(res));
      bidTurns++;
      continue;
    }
    if (s.phase === 'trump') {
      const p = s.dealer;
      assert.strictEqual(s.hands[p].length, 25, '定主前庄家不应拿到/看到底牌');
      assert.strictEqual(s.bottom.length, 8, '定主前底牌应仍为 8 张');
      const suit = Bot.chooseTrump(game, p, rng);
      let res = game.chooseTrump(p, suit);
      assert.strictEqual(res.ok, true, '定主失败: ' + JSON.stringify(res));
      assert.strictEqual(s.hands[p].length, 33, '定主后才拿 8 张底牌：33 张');
      assert.strictEqual(s.bottom.length, 0, '底牌已交给庄家');
      const buryIds = Bot.chooseBury(game, p, rng);
      res = game.bury(p, buryIds);
      assert.strictEqual(res.ok, true, '埋底失败: ' + JSON.stringify(res));
      assert.strictEqual(s.hands[p].length, 25);
      assert.strictEqual(s.bottom.length, 8);
      continue;
    }
    if (s.phase === 'playing') {
      const p = s.trick.turn;
      if (s.trick.plays.length > 0) {
        assert.strictEqual(p, E.nextPlayer(lastPlayed), '一圈内出牌顺序应逆时针');
      }
      const ids = Bot.botPlay(game, p, rng);
      assert(Array.isArray(ids) && ids.length > 0, 'bot 没有返回出牌: player=' + p + ' phase=' + s.phase);
      const res = game.play(p, ids);
      if (!res.ok) {
        const hand = s.hands[p];
        const lead = s.trick && s.trick.plays[0] ? s.trick.plays[0].cards.map(D.cardLabel) : null;
        throw new Error('Bot 出牌非法: ' + JSON.stringify(res) + ' player=' + p + ' ids=' + ids + ' hand=' + hand.map(c => c.id + ':' + D.cardLabel(c)).join(',') + ' lead=' + JSON.stringify(lead));
      }
      lastPlayed = p;
      continue;
    }
    throw new Error('未知阶段: ' + s.phase);
  }
  const res = game.state.result;
  assert(res, '无结算结果');
  assert.strictEqual(game.state.hands.every(h => h.length === 0), true, '所有手牌应出完');
  assert(res.farmerScore >= 0);
  const pcs = game.state.farmerPointCards;
  assert(Array.isArray(pcs), '应记录闲家吃到的分牌');
  assert(pcs.every(c => D.cardPoints(c) > 0), '分牌列表只含分牌');
  assert(pcs.reduce((a, c) => a + D.cardPoints(c), 0) <= res.farmerScore, '分牌合计不超过闲家总分');
  return res;
}

let farmerWins = 0, dealerWins = 0, sumScores = 0;
const N = 200;
for (let i = 1; i <= N; i++) {
  const res = playOneHand(1000 + i);
  if (res.farmersWin) farmerWins++; else dealerWins++;
  sumScores += res.farmerScore;
}
console.log('Bot 压测 ' + N + ' 局：闲家胜 ' + farmerWins + ' / 庄家胜 ' + dealerWins + '，平均闲家分 ' + (sumScores / N).toFixed(1));

console.log('✅ engine.test.js 全部通过：拖拉机/甩牌/跟牌约束/一圈胜负/' + N + '局Bot模拟');
