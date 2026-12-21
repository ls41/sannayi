/* 三拿一 · Bot（叫分 / 定主埋底 / 出牌策略）—— 强化版
 * 只用公开信息：自己手牌、已打出的牌 playedCards、当前/上一圈、分数与叫分。
 * 不读取其他玩家手牌；庄家可使用自己埋掉的底牌（s.bottom）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./constants'), require('./deck'), require('./patterns'), require('./bidding'), require('./engine'));
  } else {
    root.SNY_BOT = factory(root.SNY_CONST, root.SNY_DECK, root.SNY_PATTERNS, root.SNY_BIDDING, root.SNY_ENGINE);
  }
})(typeof self !== 'undefined' ? self : this, function (C, D, P, B, E) {
  'use strict';
  const R = C.RULES;
  let _allCards = null;
  function allCards() { if (!_allCards) _allCards = D.createDeck(); return _allCards; }
  function keyOf(c) { return c.suit + ':' + c.rank; }
  function isDealerPlayer(s, player) { return player === s.dealer; }
  function sameTeam(a, b, dealer) { return (a === dealer) === (b === dealer); }
  function cardPoints(cards) { return E.sumPoints(cards); }

  // ---------- 公开信息 / 记牌 ----------
  function seenMap(s, player) {
    const m = new Map();
    const add = c => { const k = keyOf(c); m.set(k, (m.get(k) || 0) + 1); };
    for (const c of (s.playedCards || [])) add(c);
    for (const c of (s.hands[player] || [])) add(c);
    // 庄家知道自己埋掉的 8 张底牌
    if (player === s.dealer && s.phase === 'playing' && Array.isArray(s.bottom)) {
      for (const c of s.bottom) add(c);
    }
    return m;
  }
  function unseenHigherCount(s, player, card, trump) {
    const cat = E.cardCategory(card, trump);
    const mySt = cat === 'T' ? D.trumpStrength(card, trump) : D.sideStrength(card);
    const seen = seenMap(s, player);
    let n = 0;
    for (const t of allCards()) {
      if (E.cardCategory(t, trump) !== cat) continue;
      const st = cat === 'T' ? D.trumpStrength(t, trump) : D.sideStrength(t);
      if (st <= mySt) continue;
      const left = 2 - (seen.get(keyOf(t)) || 0);
      if (left > 0) n += left;
    }
    return n;
  }
  function unseenTrumps(s, player, trump) {
    const seen = seenMap(s, player);
    let n = 0;
    for (const t of allCards()) {
      if (E.cardCategory(t, trump) !== 'T') continue;
      const left = 2 - (seen.get(keyOf(t)) || 0);
      if (left > 0) n += left;
    }
    return n;
  }
  function highestCard(cards, trump) {
    let best = cards[0], bst = -1;
    for (const c of cards) {
      const cat = E.cardCategory(c, trump);
      const st = cat === 'T' ? D.trumpStrength(c, trump) : D.sideStrength(c);
      if (st > bst) { bst = st; best = c; }
    }
    return best;
  }

  // ---------- 手牌评估 ----------
  function countPairsByKey(cards) {
    const m = new Map();
    for (const c of cards) { const k = keyOf(c); m.set(k, (m.get(k) || 0) + 1); }
    let n = 0;
    for (const v of m.values()) if (v >= 2) n++;
    return n;
  }
  function pairSlotsAdjacency(trumps, trump) {
    // 简单统计主牌对子槽位相邻（拖拉机潜力）
    const map = new Map();
    for (const c of trumps) { const k = keyOf(c); const a = map.get(k) || []; a.push(c); map.set(k, a); }
    const slots = [];
    for (const arr of map.values()) {
      if (arr.length >= 2) {
        const sl = P.trumpSlot(arr[0], trump);
        if (sl !== null && sl !== undefined) slots.push(sl);
      }
    }
    slots.sort((a, b) => a - b);
    let n = 0;
    for (let i = 1; i < slots.length; i++) if (slots[i] === slots[i - 1] + 1) n++;
    return n;
  }

  /** 评估一手牌在指定主牌/无主下的庄家强度（越大越强） */
  function evaluateHand(hand, trump) {
    const trumps = hand.filter(c => D.isTrump(c, trump));
    let tp = 0;
    for (const c of trumps) {
      const st = D.trumpStrength(c, trump);
      if (st >= 2000) tp += 22;           // 中心5
      else if (st >= 1900) tp += 18;      // 大王
      else if (st >= 1800) tp += 15;      // 小王
      else if (st >= 1700) tp += 13;      // 黑桃A
      else if (st >= 1600) tp += 11;      // 正2
      else if (st >= 1500) tp += 8.5;     // 副2
      else tp += 2.2 + Math.max(0, (st - 1000)) * 0.38; // 普通主牌约 2.6~6.8
    }
    tp += countPairsByKey(trumps) * 4.0;
    if (trump !== null) tp += pairSlotsAdjacency(trumps, trump) * 5.0;

    const sideSuits = trump === null ? C.SUITS : C.SUITS.filter(su => su !== trump);
    let side = 0, voids = 0, shorts = 0;
    for (const su of sideSuits) {
      const cs = hand.filter(c => !D.isTrump(c, trump) && c.suit === su);
      if (cs.length === 0) { voids++; continue; }
      if (cs.length <= 2) shorts++;
      const a = cs.filter(c => c.rank === 'A').length;
      const k = cs.filter(c => c.rank === 'K').length;
      const q = cs.filter(c => c.rank === 'Q').length;
      const pairs = countPairsByKey(cs);
      side += cs.length * 0.45 + a * 2.0 + k * 1.2 + q * 0.35 + pairs * 1.6;
      if (cs.length >= 5) side += 1.2;
      // 副牌分牌的潜在价值（能安全打出时）
      side += cs.filter(c => D.cardPoints(c) > 0).length * 0.25;
    }
    let score = tp + side + voids * 3.0 + shorts * 0.7;
    if (trump === null) {
      // 无主时只有机动主，缺乏主牌控制，稍保守
      score -= 1.5;
    }
    return { score, trumps: trumps.length, voids, side };
  }

  function buryKeepValue(c, trump, hand) {
    if (D.isTrump(c, trump)) {
      const st = D.trumpStrength(c, trump);
      let v = 82;
      if (st >= 2000) v += 130; else if (st >= 1900) v += 105; else if (st >= 1800) v += 88;
      else if (st >= 1700) v += 75; else if (st >= 1600) v += 62; else if (st >= 1500) v += 52;
      else v += Math.max(0, st - 1000) * 2.2;
      return v;
    }
    let v = 10 + (D.sideStrength(c) - 100) * 1.5;
    v += D.cardPoints(c) * 2.4;
    if (c.rank === 'A') v += 8; else if (c.rank === 'K') v += 5; else if (c.rank === 'Q') v += 1.5;
    const same = hand.filter(x => x.suit === c.suit && x.rank === c.rank).length;
    if (same >= 2) v += 14;
    const suitCount = hand.filter(x => !D.isTrump(x, trump) && x.suit === c.suit).length;
    if (suitCount >= 4) v += suitCount * 0.75;
    if (suitCount <= 2) v -= 1.5; // 短副牌优先垫空
    return v;
  }

  function pickBury(hand, trump) {
    const scored = hand.map(c => ({ c, v: buryKeepValue(c, trump, hand) }));
    scored.sort((a, b) => a.v - b.v || (D.cardPoints(a.c) - D.cardPoints(b.c)));
    return scored.slice(0, R.BOTTOM_SIZE).map(x => x.c);
  }

  /** 庄家定主：此时手牌 25 张，看不到底牌；只按手牌强度选主（含无主） */
  function chooseTrump(game, player, rng = Math.random) {
    const s = game.state;
    const hand = s.hands[player];
    let best = null;
    for (const su of C.SUITS.concat([null])) {
      const ev = evaluateHand(hand, su);
      let score = ev.score + rng() * 0.35;
      if (su === null) score += 0.0; // 无主已含在 evaluateHand 的 -1.5 保守修正
      if (!best || score > best.score) best = { score, trumpSuit: su };
    }
    return best.trumpSuit;
  }

  /** 庄家埋底：必须已定主（拿到底牌后 33 张手牌），选 8 张埋掉 */
  function chooseBury(game, player, rng = Math.random) {
    const s = game.state;
    const hand = s.hands[player];
    const bury = pickBury(hand, s.trumpSuit);
    return bury.map(c => c.id);
  }

  // 兼容旧名称：返回选好的主牌（不再同时返回 buryIds，埋底须在拿了底牌后调用 chooseBury）
  function chooseTrumpAndBury(game, player, rng = Math.random) {
    return { trumpSuit: chooseTrump(game, player, rng), buryIds: null };
  }

  // ---------- 叫分 ----------
  /** 评估 25 张手牌的最佳做庄潜力（不偷看底牌） */
  function evaluateBestDealStrength(hand) {
    let bestScore = -Infinity, bestTrump = 'S';
    for (const su of C.SUITS.concat([null])) {
      const ev = evaluateHand(hand, su);
      if (ev.score > bestScore) { bestScore = ev.score; bestTrump = su; }
    }
    return { score: bestScore, trump: bestTrump };
  }

  function botBid(game, player, rng = Math.random) {
    const s = game.state;
    const hand = s.hands[player];
    const m = B.mobilityTrumpCount(hand);
    const minLegal = game.legalBidMin(player);
    const ev = evaluateBestDealStrength(hand);
    // 经验映射：强牌愿意叫更高；随机扰动避免死板
    // 校准（200局模拟）：平均叫分约98，庄闲胜率约 47%/53
    const limit = 82 + (ev.score - 105) * 0.9 + rng() * 3.5;
    if (m === 0 && !(ev.score > 56 && rng() < 0.4)) return null; // 无机动主几乎不叫，除非牌极强偶尔抬轿
    return minLegal <= limit ? minLegal : null;
  }

  // ---------- 合法候选生成 ----------
  function idsToCards(hand, ids) {
    const map = new Map(hand.map(c => [c.id, c]));
    return ids.map(id => map.get(id)).filter(Boolean);
  }
  function sortByCost(cards, s, player, trump) {
    return cards.slice().sort((a, b) => cardCost(a, s, player, trump) - cardCost(b, s, player, trump));
  }
  function lowCostCards(cards, s, player, trump, n) {
    return sortByCost(cards, s, player, trump).slice(0, n);
  }
  function highPointLowCostCards(cards, s, player, trump, n) {
    return cards.slice().sort((a, b) => {
      const pa = D.cardPoints(a), pb = D.cardPoints(b);
      if (pa !== pb) return pb - pa;
      return cardCost(a, s, player, trump) - cardCost(b, s, player, trump);
    }).slice(0, n);
  }
  function dedupePlays(list) {
    const m = new Map();
    for (const cs of list) {
      if (!cs || !cs.length) continue;
      const key = cs.map(c => c.id).sort((a, b) => a - b).join(',');
      if (!m.has(key)) m.set(key, cs);
    }
    return [...m.values()];
  }

  function generateFollowCandidates(game, player, leadCards, trump, ctx) {
    const s = game.state, hand = s.hands[player], k = leadCards.length;
    const raw = [];
    const add = cs => { if (cs && cs.length === k) raw.push(cs); };
    const addIds = ids => { const cs = idsToCards(hand, ids); if (cs.length === k) add(cs); };
    if (ctx.kind === 'full') {
      const base = ctx.base || E.solveFollow(ctx.own, ctx.cat, trump, k, []);
      if (base && base.selection) addIds(base.selection);
      if (base) {
        for (const c of ctx.own) {
          const res = E.solveFollow(ctx.own, ctx.cat, trump, k, [c.id]);
          if (res && E.sameScore(res.score, base.score)) addIds(res.selection);
        }
      }
    } else if (ctx.kind === 'partial') {
      const forced = ctx.own.slice();
      const need = k - forced.length;
      const rest = hand.filter(c => !ctx.ownIds.has(c.id));
      add(forced.concat(lowCostCards(rest, s, player, trump, need)));
      add(forced.concat(highPointLowCostCards(rest, s, player, trump, need)));
      for (const c of rest.slice(0, 12)) {
        const others = lowCostCards(rest.filter(x => x.id !== c.id), s, player, trump, need - 1);
        add(forced.concat([c], others));
      }
    } else { // void
      if (ctx.cat !== 'T') {
        const trumps = hand.filter(c => D.isTrump(c, trump));
        if (trumps.length >= k) {
          const base = E.solveFollow(trumps, 'T', trump, k, []);
          if (base && base.selection) {
            addIds(base.selection);
            for (const c of trumps) {
              const res = E.solveFollow(trumps, 'T', trump, k, [c.id]);
              if (res && res.selection && E.sameScore(res.score, base.score)) addIds(res.selection);
            }
          }
        }
      }
      add(lowCostCards(hand, s, player, trump, k));
      add(lowCostCards(hand.filter(c => !D.isTrump(c, trump)), s, player, trump, k));
      add(highPointLowCostCards(hand, s, player, trump, k));
    }
    const out = [];
    for (const cards of dedupePlays(raw)) {
      const vr = E.validateFollow(hand, leadCards, cards, trump, s.trick);
      if (!vr || !vr.ok) continue;
      const before = s.trick.plays.length;
      const after = E.computeWinner(s.trick.plays.concat([{ player, cards }]), trump);
      const beats = after.winner === player && after.index === before;
      out.push({
        cards, vr, beats,
        allTrump: cards.every(c => E.cardCategory(c, trump) === 'T'),
        points: E.sumPoints(cards)
      });
    }
    return out;
  }

  // ---------- 牌张价值/成本 ----------
  function cardCost(c, s, player, trump) {
    if (D.isTrump(c, trump)) {
      const st = D.trumpStrength(c, trump);
      let v = 100;
      if (st >= 2000) v += 130; else if (st >= 1900) v += 110; else if (st >= 1800) v += 90;
      else if (st >= 1700) v += 76; else if (st >= 1600) v += 62; else if (st >= 1500) v += 46;
      else v += (st - 1000) * 2.4;
      if (unseenHigherCount(s, player, c, trump) === 0) v += 16;
      return v;
    }
    let v = 10 + (D.sideStrength(c) - 100) * 1.45;
    if (c.rank === 'A') v += 8; else if (c.rank === 'K') v += 4; else if (c.rank === 'Q') v += 1;
    if (unseenHigherCount(s, player, c, trump) === 0) v += 6;
    return v;
  }
  function cardsCost(cards, s, player, trump) {
    return cards.reduce((a, c) => a + cardCost(c, s, player, trump), 0);
  }
  function pairBreakPenalty(hand, cards, trump) {
    const cnt = new Map();
    for (const c of hand) { const k = keyOf(c); cnt.set(k, (cnt.get(k) || 0) + 1); }
    const played = new Map();
    for (const c of cards) { const k = keyOf(c); played.set(k, (played.get(k) || 0) + 1); }
    let p = 0;
    for (const [k, n] of cnt) {
      if (n < 2) continue;
      const pc = played.get(k) || 0;
      if (pc > 0 && pc < n) p += 7; // 拆对子出单张
    }
    return p;
  }

  // ---------- 跟牌决策 ----------
  function playLikelyUnbeatable(game, player, best, trump) {
    const s = game.state;
    const cards = best.cards;
    const cat = E.cardCategory(cards[0], trump);
    const top = highestCard(cards, trump);
    if (cat === 'T') return unseenHigherCount(s, player, top, trump) === 0;
    // 副牌：同花色最高且桌上没有可毙的主牌（或已无未现主牌）才安全
    const topSide = unseenHigherCount(s, player, top, trump) === 0;
    if (!topSide) return false;
    const ut = unseenTrumps(s, player, trump);
    // 对手是否缺门未知；保守：还有未见主牌就不算绝对安全（但若自身主牌极多可降低风险）
    return ut === 0;
  }

  function fallbackFollow(game, player, ctx, leadCards, trump) {
    const hand = game.state.hands[player];
    const k = leadCards.length;
    if (ctx.kind === 'partial') {
      const forced = ctx.own.slice();
      const rest = hand.filter(c => !ctx.ownIds.has(c.id));
      return forced.concat(lowCostCards(rest, game.state, player, trump, k - forced.length)).map(c => c.id);
    }
    if (ctx.kind === 'void') {
      return lowCostCards(hand, game.state, player, trump, k).map(c => c.id);
    }
    if (ctx.kind === 'full') {
      const res = E.solveFollow(ctx.own, ctx.cat, trump, k, []);
      if (res && res.selection && res.selection.length === k) return res.selection.slice();
    }
    return hand.slice(0, k).map(c => c.id);
  }

  function chooseFollow(game, player, rng) {
    const s = game.state, hand = s.hands[player], trump = s.trumpSuit, trick = s.trick;
    const leadCards = trick.plays[0].cards;
    const ctx = E.followContext(hand, leadCards, trump);
    const cands = generateFollowCandidates(game, player, leadCards, trump, ctx);
    if (!cands.length) return fallbackFollow(game, player, ctx, leadCards, trump);

    const best = E.computeWinner(trick.plays, trump);
    const bestIsTeammate = sameTeam(player, best.winner, s.dealer);
    const isLast = trick.plays.length === 3;
    const pointsOnTable = cardPoints(trick.plays.flatMap(p => p.cards));
    const leadCat = E.cardCategory(leadCards[0], trump);
    const handLeft = hand.length - leadCards.length;

    for (const c of cands) {
      c.cost = cardsCost(c.cards, s, player, trump) + pairBreakPenalty(hand, c.cards, trump);
      c.isRuff = c.beats && leadCat !== 'T' && ctx.kind === 'void' && c.allTrump;
    }
    const beats = cands.filter(c => c.beats);
    const nonBeats = cands.filter(c => !c.beats);
    function pickPool(pool, scoreFn) {
      let bestC = null, bv = -Infinity;
      for (const c of pool) { const v = scoreFn(c); if (v > bv) { bv = v; bestC = c; } }
      return bestC;
    }

    if (bestIsTeammate) {
      // 队友当前最大：不顶队友，尽量给队友上分或保存实力
      const pool = nonBeats.length ? nonBeats : cands;
      const safe = isLast || playLikelyUnbeatable(game, player, best, trump);
      if (safe) {
        const chosen = pickPool(pool, c => c.points * (isLast ? 8 : 5) - c.cost * 0.15 - (c.beats ? 200 : 0) + rng() * 0.8);
        return chosen.cards.map(c => c.id);
      }
      const chosen = pickPool(pool, c => -c.points * 4.5 - c.cost * 0.6 - (c.beats ? 200 : 0) + rng() * 0.8);
      return chosen.cards.map(c => c.id);
    }

    // 对手当前最大：评估是否抢
    if (beats.length) {
      const winValue = pointsOnTable * 3.2 + (isLast ? 30 : 12) + (handLeft <= 6 ? 10 : 0) + (ctx.kind === 'void' ? 3 : 0);
      let bestChoice = null, bestSc = -Infinity;
      for (const c of beats) {
        let penalty = c.cost * (isLast ? 0.62 : 0.85);
        if (c.isRuff) {
          if (!isLast && pointsOnTable < 10) penalty += 20;
          if (pointsOnTable === 0 && !isLast) penalty += 14;
        }
        if (pointsOnTable === 0 && c.cost > 165 && !isLast) penalty += 18; // 别用大主牌抢零分
        const sc = winValue - penalty + rng() * 1.5;
        if (sc > bestSc) { bestSc = sc; bestChoice = c; }
      }
      const mustBeat = (isLast && (pointsOnTable >= 10 || handLeft <= 6)) || pointsOnTable >= 15;
      if (bestChoice && (bestSc > 0 || mustBeat)) {
        return bestChoice.cards.map(c => c.id);
      }
    }

    // 不抢：跟低、少送分，尽量不浪费大牌
    const pool = nonBeats.length ? nonBeats : cands;
    const chosen = pickPool(pool, c => -c.points * 3.2 - c.cost * 0.55 - (c.beats ? 200 : 0) + rng() * 0.8);
    return chosen.cards.map(c => c.id);
  }

  // ---------- 首出决策 ----------
  function chooseLead(game, player, rng) {
    const s = game.state;
    const hand = s.hands[player];
    const trump = s.trumpSuit;
    const cands = E.generateLeadPlays(hand, trump);
    if (!cands.length) return [];
    const dealerLead = isDealerPlayer(s, player);
    const myTrumps = hand.filter(c => D.isTrump(c, trump)).length;
    const ut = unseenTrumps(s, player, trump);
    let best = cands[0], bestScore = -Infinity;

    for (const cards of cands) {
      const cat = E.cardCategory(cards[0], trump);
      const isTrump = cat === 'T';
      const type = E.playTypeOf(cards, trump);
      const pts = E.sumPoints(cards);
      const topCard = highestCard(cards, trump);
      const higher = unseenHigherCount(s, player, topCard, trump);
      const top = higher === 0;
      let sc = 0;
      sc += top ? 14 : -Math.min(10, higher * 2);

      if (type === 'tractor') sc += 5;
      else if (type === 'pair') sc += 3;

      if (isTrump) {
        if (dealerLead) sc += 2 + (myTrumps >= 6 ? 3 : 0) + (top ? 3 : 0);
        else sc -= (myTrumps <= 3 ? 3 : 1); // 闲家尽量不主动送主牌
      } else {
        const suitLen = hand.filter(c => E.cardCategory(c, trump) === cat).length;
        sc += Math.min(6, suitLen * 0.75);
        if (top && ut > 0) sc -= 2.0; // 副牌最大也怕被毙
      }

      if (pts > 0) sc -= top ? 0 : pts * 1.5;
      else sc += 1.5;

      // 闲家首出倾向：从小牌长套出，让队友有机会盖/接分
      if (!dealerLead && type === 'single' && !isTrump) {
        const idx = C.RANKS.indexOf(cards[0].rank);
        sc += (12 - idx) * 0.25 + (top ? 0 : 1.5);
      }
      if (dealerLead) {
        if (top) sc += 4;
        // 庄家尽量出能控场的牌，不轻易从小牌送
        if (!top && type === 'single') sc -= 2;
      }
      if (hand.length <= 6 && top) sc += 8;
      if (hand.length <= 3 && pts > 0 && top) sc += 3;
      sc += rng() * 1.2;

      if (sc > bestScore) { bestScore = sc; best = cards; }
    }
    return best.map(c => c.id);
  }

  function botPlay(game, player, rng = Math.random) {
    const s = game.state;
    if (s.phase !== 'playing') return null;
    const res = s.trick.plays.length === 0 ? chooseLead(game, player, rng) : chooseFollow(game, player, rng);
    if (!res || !res.length) return null;
    return res.map(x => (x && typeof x === 'object') ? x.id : x);
  }

  return {
    botBid, chooseTrump, chooseBury, chooseTrumpAndBury, botPlay, chooseLead, chooseFollow,
    // 供离线评估/测试使用
    evaluateHand, evaluateBestDealStrength, pickBury, unseenHigherCount, unseenTrumps
  };
});
