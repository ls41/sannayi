/* 三拿一 · Bot（叫分 / 定主埋底 / 出牌策略） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./constants'), require('./deck'), require('./patterns'), require('./bidding'), require('./engine'));
  } else {
    root.SNY_BOT = factory(root.SNY_CONST, root.SNY_DECK, root.SNY_PATTERNS, root.SNY_BIDDING, root.SNY_ENGINE);
  }
})(typeof self !== 'undefined' ? self : this, function (C, D, P, B, E) {
  'use strict';

  function minBy(arr, fn) {
    let best = null, bv = Infinity;
    for (const x of arr) {
      const v = fn(x);
      if (v < bv) { bv = v; best = x; }
    }
    return best;
  }

  function countPairs(hand) {
    const map = new Map();
    for (const c of hand) {
      const k = c.suit + ':' + c.rank;
      map.set(k, (map.get(k) || 0) + 1);
    }
    let n = 0;
    for (const v of map.values()) if (v >= 2) n++;
    return n;
  }

  /** Bot 叫分：只保下限，根据机动主/对子/大牌估算意愿 */
  function botBid(game, player, rng = Math.random) {
    const s = game.state;
    const hand = s.hands[player];
    const m = B.mobilityTrumpCount(hand);
    const minLegal = game.legalBidMin(player);
    const pairs = countPairs(hand);
    const high = hand.filter(c => c.rank === 'A' || c.rank === 'K' || c.rank === '5' || c.rank === '10').length;
    let bonus = pairs * 1.0 + high * 0.35 + rng() * 4;
    // 无机动主偶尔抬轿子
    if (m === 0 && rng() < 0.05) bonus += 14;
    const limit = 72 + m * 5 + bonus;
    if (minLegal <= limit) return minLegal;
    return null;
  }

  function evalTrump(hand, suit, rng) {
    const trumps = hand.filter(c => D.isTrump(c, suit));
    let score = trumps.length * 2.2;
    for (const c of trumps) {
      const st = D.trumpStrength(c, suit);
      if (st >= 2000) score += 6;
      else if (st >= 1900) score += 4.5;
      else if (st >= 1800) score += 3.5;
      else if (st >= 1700) score += 3;
      else if (st >= 1600) score += 2;
      else if (st >= 1500) score += 1.3;
      else score += Math.max(0, (st - 1000) / 130);
    }
    return score + rng() * 0.6;
  }

  /** 庄家 Bot：选主（可无主）+ 选 8 张埋底 */
  function chooseTrumpAndBury(game, player, rng = Math.random) {
    const hand = game.state.hands[player];
    let bestSuit = 'S', bestScore = -Infinity;
    for (const suit of C.SUITS) {
      const sc = evalTrump(hand, suit, rng);
      if (sc > bestScore) { bestScore = sc; bestSuit = suit; }
    }
    const noScore = evalTrump(hand, null, rng) + (B.mobilityTrumpCount(hand) >= 5 ? 1.5 : 0);
    if (noScore > bestScore) bestSuit = null;

    const trump = bestSuit;
    const suitCounts = {};
    for (const c of hand) {
      if (!D.isTrump(c, trump)) suitCounts[c.suit] = (suitCounts[c.suit] || 0) + 1;
    }
    function keepValue(c) {
      if (D.isTrump(c, trump)) {
        let v = 1000 + D.trumpStrength(c, trump) / 10;
        if (D.isCenterFive(c, trump)) v += 500;
        return v;
      }
      return D.sideStrength(c) * 0.35 + D.cardPoints(c) * 2.2 + (suitCounts[c.suit] || 0) * 3.2;
    }
    const sorted = hand.slice().sort((a, b) => keepValue(a) - keepValue(b) + (rng() - 0.5) * 0.01);
    const buryIds = sorted.slice(0, C.RULES.BOTTOM_SIZE).map(c => c.id);
    return { trumpSuit: bestSuit, buryIds };
  }

  function cardValueForDiscard(c, trumpSuit) {
    const isT = D.isTrump(c, trumpSuit);
    const cat = isT ? 'T' : c.suit;
    const st = isT ? D.trumpStrength(c, trumpSuit) : D.sideStrength(c);
    const norm = isT ? Math.max(0, (st - 1000) / 100) : st / 10;
    return D.cardPoints(c) * 4 + (isT ? 6 : 0) + norm * 0.35;
  }

  function chooseLead(game, player, rng) {
    const s = game.state;
    const hand = s.hands[player];
    const trump = s.trumpSuit;
    const cands = E.generateLeadPlays(hand, trump);
    if (!cands.length) return [];
    function cost(cards) {
      const cat = E.cardCategory(cards[0], trump);
      const isT = cat === 'T';
      const type = E.playTypeOf(cards, trump);
      const pts = E.sumPoints(cards);
      const st = E.comboTopStrength(cards, cat, trump);
      const norm = isT ? Math.max(0, (st - 1000) / 100) : st / 10;
      let v = pts * 3 + norm * 0.4 + (isT ? 7 : 0);
      if (type === 'tractor') v -= 3 + cards.length * 0.4;
      else if (type === 'pair') v -= 1.5;
      // 手里牌少时更积极出强牌
      if (hand.length <= 6) v -= norm * 0.3;
      return v + rng() * 2.5;
    }
    let best = cands[0], bc = cost(cands[0]);
    for (let i = 1; i < cands.length; i++) {
      const c = cost(cands[i]);
      if (c < bc) { bc = c; best = cands[i]; }
    }
    return best.map(c => c.id);
  }

  /** 从候选牌中找能管住当前最佳的“最小”同结构牌；无法则 null */
  function findBeatingPlay(hand, leadCards, best, trumpSuit, ctx) {
    const leadCat = E.cardCategory(leadCards[0], trumpSuit);
    const lt = E.playTypeOf(leadCards, trumpSuit);
    if (lt === 'throw') return null; // bot 暂不主动毙甩牌，交给默认跟牌
    const bestCat = E.cardCategory(best.cards[0], trumpSuit);
    const bestIsTrump = bestCat === 'T';
    const bestStrength = E.comboTopStrength(best.cards, bestCat, trumpSuit);
    const k = leadCards.length;
    const L = lt === 'tractor' ? leadCards.length / 2 : 1;
    let pool = null;
    let poolCat = null;

    if (ctx.kind === 'full') {
      pool = ctx.own; poolCat = ctx.cat;
      if (poolCat !== 'T' && bestIsTrump) return null; // 不能压主牌毙牌
      if (poolCat === 'T' && !bestIsTrump) {
        // 任何同结构主牌都可以压；下面按牌力比较仍成立（trump strength > side? 这里统一用 beats 函数判断类别）
      }
    } else if (ctx.kind === 'void') {
      if (leadCat === 'T') return null;
      pool = hand.filter(c => D.isTrump(c, trumpSuit));
      poolCat = 'T';
    } else {
      return null;
    }
    if (pool.length < k) return null;

    function beatsStrength(strength, cat) {
      if (cat === 'T') {
        if (!bestIsTrump) return true;
        return strength > bestStrength;
      }
      if (bestIsTrump) return false;
      return cat === bestCat && strength > bestStrength;
    }

    if (lt === 'single') {
      const cands = pool.filter(c => beatsStrength(E.catStrength(c, poolCat, trumpSuit), poolCat));
      if (!cands.length) return null;
      const c = minBy(cands, c => E.catStrength(c, poolCat, trumpSuit));
      return [c];
    }
    if (lt === 'pair') {
      const byKey = new Map();
      for (const c of pool) {
        const key = c.suit + ':' + c.rank;
        if (!byKey.has(key)) byKey.set(key, []);
        byKey.get(key).push(c);
      }
      const pairs = [...byKey.values()].filter(a => a.length === 2)
        .filter(a => beatsStrength(E.comboTopStrength(a, poolCat, trumpSuit), poolCat));
      if (!pairs.length) return null;
      return minBy(pairs, a => E.comboTopStrength(a, poolCat, trumpSuit)).slice();
    }
    if (lt === 'tractor') {
      const plays = E.generateLeadPlays(pool, trumpSuit).filter(cs =>
        E.playTypeOf(cs, trumpSuit) === 'tractor' && cs.length / 2 === L
      ).filter(cs => beatsStrength(E.comboTopStrength(cs, poolCat, trumpSuit), poolCat));
      if (!plays.length) return null;
      return minBy(plays, cs => E.comboTopStrength(cs, poolCat, trumpSuit)).slice();
    }
    return null;
  }

  function defaultFollow(game, player, ctx, leadCards, trump) {
    const s = game.state;
    const hand = s.hands[player];
    const k = leadCards.length;
    const lt = E.playTypeOf(leadCards, trump);
    if (ctx.kind === 'partial') {
      const forced = ctx.own.slice();
      const need = k - forced.length;
      const rest = hand.filter(c => !ctx.ownIds.has(c.id))
        .sort((a, b) => cardValueForDiscard(a, trump) - cardValueForDiscard(b, trump));
      return forced.concat(rest.slice(0, need)).map(c => c.id);
    }
    if (ctx.kind === 'void') {
      const sorted = hand.slice().sort((a, b) => cardValueForDiscard(a, trump) - cardValueForDiscard(b, trump));
      return sorted.slice(0, k).map(c => c.id);
    }
    // full
    if (lt === 'single') {
      const c = minBy(ctx.own, c => E.catStrength(c, ctx.cat, trump));
      return [c.id];
    }
    if (lt === 'pair') {
      const byKey = new Map();
      for (const c of ctx.own) {
        const key = c.suit + ':' + c.rank;
        if (!byKey.has(key)) byKey.set(key, []);
        byKey.get(key).push(c);
      }
      const pairs = [...byKey.values()].filter(a => a.length === 2);
      if (pairs.length) {
        const p = minBy(pairs, a => E.comboTopStrength(a, ctx.cat, trump));
        return p.map(c => c.id);
      }
      const sorted = ctx.own.slice().sort((a, b) => E.catStrength(a, ctx.cat, trump) - E.catStrength(b, ctx.cat, trump));
      return sorted.slice(0, 2).map(c => c.id);
    }
    const res = E.solveFollow(ctx.own, ctx.cat, trump, k, []);
    if (res && res.selection.length === k) return res.selection;
    // 理论上不会到这里
    return ctx.own.slice(0, k).map(c => c.id);
  }

  /** Bot 选择跟牌 */
  function chooseFollow(game, player, rng) {
    const s = game.state;
    const hand = s.hands[player];
    const trump = s.trumpSuit;
    const trick = s.trick;
    const leadCards = trick.plays[0].cards;
    const ctx = E.followContext(hand, leadCards, trump);
    const best = E.computeWinner(trick.plays, trump);
    const sameTeam = (a, b) => (a === s.dealer) === (b === s.dealer);
    const pointsOnTable = E.sumPoints(trick.plays.flatMap(p => p.cards));
    const isLast = trick.plays.length === 3;
    const bestIsTeammate = sameTeam(player, best.winner);

    if (!bestIsTeammate) {
      const beat = findBeatingPlay(hand, leadCards, best, trump, ctx);
      if (beat) {
        // 没分且不是最后一家时，偶尔不浪费主牌
        const beatCat = E.cardCategory(beat[0], trump);
        const beatIsTrump = beatCat === 'T';
        const leadCat = E.cardCategory(leadCards[0], trump);
        if (leadCat !== 'T' && beatIsTrump && pointsOnTable === 0 && !isLast && rng() < 0.35) {
          // 放弃管这一圈
        } else {
          return beat;
        }
      }
    }
    return defaultFollow(game, player, ctx, leadCards, trump);
  }

  function botPlay(game, player, rng = Math.random) {
    const s = game.state;
    if (s.phase !== 'playing') return null;
    const res = s.trick.plays.length === 0 ? chooseLead(game, player, rng) : chooseFollow(game, player, rng);
    if (!res) return null;
    return res.map(x => (x && typeof x === 'object') ? x.id : x);
  }

  return { botBid, chooseTrumpAndBury, botPlay, chooseLead, chooseFollow };
});
