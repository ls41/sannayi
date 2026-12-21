/* 三拿一 · 规则引擎 v0.3（浏览器 / Node 通用）
 * 阶段：bidding 叫分 → trump 定主 → bury 埋底 → playing 出牌 → handEnd 结算
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./constants'), require('./deck'), require('./patterns'), require('./bidding'));
  } else {
    root.SNY_ENGINE = factory(root.SNY_CONST, root.SNY_DECK, root.SNY_PATTERNS, root.SNY_BIDDING);
  }
})(typeof self !== 'undefined' ? self : this, function (C, D, P, B) {
  'use strict';
  const R = C.RULES;

  function keyOf(card) { return card.suit + ':' + card.rank; }
  function cardCategory(card, trumpSuit) {
    return D.isTrump(card, trumpSuit) ? 'T' : card.suit;
  }
  function catStrength(card, cat, trumpSuit) {
    return cat === 'T' ? D.trumpStrength(card, trumpSuit) : D.sideStrength(card);
  }
  function sumPoints(cards) {
    return cards.reduce((s, c) => s + D.cardPoints(c), 0);
  }

  /** 手牌排序：主牌统一放在最左边，按主牌牌力从大到小（同牌力按花色 S,H,C,D,J）；
   *  其余非主牌按固定花色顺序 黑桃→红桃→梅花→方块，同花色内点数从大到小。
   *  未定主时「机动主」作为主牌组放最左。
   */
  function sortHand(cards, trumpSuit) {
    const suitOrder = { S: 0, H: 1, C: 2, D: 3, J: 4 };
    const isT = c => D.isTrump(c, trumpSuit);
    return cards.slice().sort((a, b) => {
      const ta = isT(a), tb = isT(b);
      if (ta !== tb) return ta ? -1 : 1;
      if (ta) {
        const sa = D.trumpStrength(a, trumpSuit), sb = D.trumpStrength(b, trumpSuit);
        if (sa !== sb) return sb - sa;
        const ga = suitOrder[a.suit] ?? 9, gb = suitOrder[b.suit] ?? 9;
        if (ga !== gb) return ga - gb;
        return a.id - b.id;
      }
      const ga = suitOrder[a.suit] ?? 9, gb = suitOrder[b.suit] ?? 9;
      if (ga !== gb) return ga - gb;
      const ra = D.sideStrength(a), rb = D.sideStrength(b);
      if (ra !== rb) return rb - ra;
      return a.id - b.id;
    });
  }

  // ---------- 牌型分解 ----------
  /** 同一牌系的牌按“对子单元”分组：{units, bySlot} */
  function buildUnits(cards, cat, trumpSuit) {
    const map = new Map();
    for (const c of cards) {
      if (cardCategory(c, trumpSuit) !== cat) continue;
      const k = keyOf(c);
      if (!map.has(k)) map.set(k, { key: k, cards: [], slot: null, strength: null });
      map.get(k).cards.push(c);
    }
    const units = [];
    const bySlot = new Map();
    for (const u of map.values()) {
      const c0 = u.cards[0];
      u.slot = cat === 'T' ? P.trumpSlot(c0, trumpSuit) : P.sideSlot(c0);
      u.strength = catStrength(c0, cat, trumpSuit);
      units.push(u);
      if (!bySlot.has(u.slot)) bySlot.set(u.slot, []);
      bySlot.get(u.slot).push(u);
    }
    return { units, bySlot };
  }

  /** 将同牌系的牌分解成组：拖拉机（尽量长）、对子、单张 */
  function decompose(cards, trumpSuit) {
    if (!cards || cards.length === 0) return null;
    const cat = cardCategory(cards[0], trumpSuit);
    if (cards.some(c => cardCategory(c, trumpSuit) !== cat)) return null;
    const { units, bySlot } = buildUnits(cards, cat, trumpSuit);
    const groups = [];
    const pairSlots = [];
    const extraPairs = [];
    const singles = [];
    for (const u of units) {
      if (u.cards.length === 2) {
        // 同一槽位多个对子（副2不同花色）：一个留给连对，其余按独立对子
        if (!pairSlots.some(x => x.slot === u.slot)) pairSlots.push({ slot: u.slot, unit: u });
        else extraPairs.push(u);
      } else {
        singles.push(u.cards[0]);
      }
    }
    pairSlots.sort((a, b) => a.slot - b.slot);
    // 连续槽位找出拖拉机
    let i = 0;
    while (i < pairSlots.length) {
      let j = i;
      while (j + 1 < pairSlots.length && pairSlots[j + 1].slot === pairSlots[j].slot + 1) j++;
      const len = j - i + 1;
      if (len >= 2) {
        const cs = [];
        for (let k = i; k <= j; k++) cs.push(...pairSlots[k].unit.cards);
        groups.push({
          type: 'tractor', len, cards: cs,
          strength: Math.max(...cs.map(c => catStrength(c, cat, trumpSuit))),
          topSlot: pairSlots[i].slot
        });
      } else {
        const cs = pairSlots[i].unit.cards.slice();
        groups.push({
          type: 'pair', len: 1, cards: cs,
          strength: catStrength(cs[0], cat, trumpSuit),
          topSlot: pairSlots[i].slot
        });
      }
      i = j + 1;
    }
    for (const u of extraPairs) {
      groups.push({
        type: 'pair', len: 1, cards: u.cards.slice(),
        strength: u.strength, topSlot: u.slot
      });
    }
    for (const c of singles) {
      groups.push({ type: 'single', len: 1, cards: [c], strength: catStrength(c, cat, trumpSuit), topSlot: null });
    }
    // 排序：拖拉机（长→短）→ 对子 → 单张；同级按牌力降序
    const order = { tractor: 0, pair: 1, single: 2 };
    groups.sort((a, b) => {
      if (order[a.type] !== order[b.type]) return order[a.type] - order[b.type];
      if (a.type === 'tractor' && a.len !== b.len) return b.len - a.len;
      return b.strength - a.strength;
    });
    return { cat, groups };
  }

  /** 结构签名：用于甩牌被毙时判断结构完全一致 */
  function structureSignature(cards, trumpSuit) {
    const dec = decompose(cards, trumpSuit);
    if (!dec) return null;
    const sig = [];
    for (const g of dec.groups) {
      if (g.type === 'tractor') sig.push('T' + g.len);
      else if (g.type === 'pair') sig.push('P');
      else sig.push('S');
    }
    sig.sort();
    return sig.join('|');
  }

  /** 一组牌能否被某手牌（同牌系、同结构、更大）管住 */
  function groupBeatableByHand(group, cat, trumpSuit, hand) {
    const cards = hand.filter(c => cardCategory(c, trumpSuit) === cat);
    if (cards.length < group.cards.length) return false;
    if (group.type === 'single') {
      return cards.some(c => catStrength(c, cat, trumpSuit) > group.strength);
    }
    const { bySlot } = buildUnits(cards, cat, trumpSuit);
    if (group.type === 'pair') {
      for (const list of bySlot.values()) {
        for (const u of list) {
          if (u.cards.length === 2 && u.strength > group.strength) return true;
        }
      }
      return false;
    }
    // tractor: 找同长度、更高顶对
    const pairSlots = [];
    for (const [slot, list] of bySlot) {
      const u = list.find(x => x.cards.length === 2);
      if (u) pairSlots.push({ slot, strength: u.strength });
    }
    pairSlots.sort((a, b) => a.slot - b.slot);
    const L = group.len;
    for (let i = 0; i + L <= pairSlots.length; i++) {
      let ok = true;
      for (let k = 1; k < L; k++) {
        if (pairSlots[i + k].slot !== pairSlots[i].slot + k) { ok = false; break; }
      }
      if (!ok) continue;
      if (pairSlots[i].strength > group.strength) return true;
    }
    return false;
  }

  function makePlayTypeLabel(type, len) {
    if (type === 'single') return '单张';
    if (type === 'pair') return '对子';
    if (type === 'tractor') return '拖拉机(' + len + '连对)';
    if (type === 'throw') return '甩牌';
    return '牌';
  }

  /** 校验首出牌（hand 不参与校验；otherHands 用于甩牌校验） */
  function validateLead(hand, cards, trumpSuit, otherHands) {
    if (!cards || cards.length === 0) return { ok: false, reason: '请选择要出的牌' };
    if (new Set(cards.map(c => c.id)).size !== cards.length) return { ok: false, reason: '牌重复' };
    const cat = cardCategory(cards[0], trumpSuit);
    if (cards.some(c => cardCategory(c, trumpSuit) !== cat)) {
      return { ok: false, reason: '首出必须是同一花色（或全部为主牌）' };
    }
    if (cards.length === 1) return { ok: true, playType: 'single', len: 1, label: '单张' };
    if (cards.length === 2 && P.isPair(cards)) return { ok: true, playType: 'pair', len: 1, label: '对子' };
    if (P.isTractor(cards, trumpSuit)) {
      return { ok: true, playType: 'tractor', len: cards.length / 2, label: makePlayTypeLabel('tractor', cards.length / 2) };
    }
    // 甩牌：每个组都不能被其他玩家同花色同结构管住
    const dec = decompose(cards, trumpSuit);
    if (!dec) return { ok: false, reason: '牌型不合法' };
    for (const g of dec.groups) {
      for (const oh of (otherHands || [])) {
        if (groupBeatableByHand(g, cat, trumpSuit, oh)) {
          return { ok: false, reason: '甩牌不成立：有同花色更大的牌能管上' };
        }
      }
    }
    return { ok: true, playType: 'throw', len: cards.length, label: '甩牌' };
  }

  function playTypeOf(cards, trumpSuit) {
    if (cards.length === 1) return 'single';
    if (cards.length === 2 && P.isPair(cards)) return 'pair';
    if (P.isTractor(cards, trumpSuit)) return 'tractor';
    return 'throw';
  }
  function comboTopStrength(cards, cat, trumpSuit) {
    let m = -1;
    for (const c of cards) m = Math.max(m, catStrength(c, cat, trumpSuit));
    return m;
  }
  function throwKey(cards, trumpSuit) {
    const dec = decompose(cards, trumpSuit);
    if (!dec) return null;
    const typeWeight = { tractor: 100000, pair: 50000, single: 0 };
    const arr = dec.groups.map(g => typeWeight[g.type] + g.strength);
    arr.sort((a, b) => b - a);
    return arr;
  }
  function compareKeys(a, b) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const x = a[i] || 0, y = b[i] || 0;
      if (x !== y) return x - y;
    }
    return 0;
  }

  /** 计算一圈当前赢家（plays 按出牌顺序） */
  function computeWinner(plays, trumpSuit) {
    const lead = plays[0].cards;
    const leadCat = cardCategory(lead[0], trumpSuit);
    const lt = playTypeOf(lead, trumpSuit);
    const leadLen = lt === 'tractor' ? lead.length / 2 : lead.length;
    let bestIdx = 0;
    let bestIsTrump = leadCat === 'T';
    let bestStrength = lt === 'throw' ? -1 : comboTopStrength(lead, leadCat, trumpSuit);
    let bestThrowKey = lt === 'throw' ? throwKey(lead, trumpSuit) : null;
    const leadSig = lt === 'throw' ? structureSignature(lead, trumpSuit) : null;

    for (let i = 1; i < plays.length; i++) {
      const cs = plays[i].cards;
      if (cs.length !== lead.length) continue;
      const csCat = cardCategory(cs[0], trumpSuit);
      if (cs.some(c => cardCategory(c, trumpSuit) !== csCat)) continue; // 混合垫牌不能赢
      if (lt === 'throw') {
        if (leadCat === 'T' || csCat !== 'T') continue;
        if (structureSignature(cs, trumpSuit) !== leadSig) continue;
        const k = throwKey(cs, trumpSuit);
        if (!bestIsTrump || compareKeys(k, bestThrowKey) > 0) {
          bestIdx = i; bestIsTrump = true; bestThrowKey = k;
        }
        continue;
      }
      const ct = playTypeOf(cs, trumpSuit);
      if (ct !== lt) continue;
      if (lt === 'tractor' && cs.length / 2 !== leadLen) continue;
      if (csCat !== 'T' && csCat !== leadCat) continue;
      const s = comboTopStrength(cs, csCat, trumpSuit);
      const isT = csCat === 'T';
      if ((isT && !bestIsTrump) || (isT === bestIsTrump && s > bestStrength)) {
        bestIdx = i; bestIsTrump = isT; bestStrength = s;
      }
    }
    return {
      index: bestIdx, winner: plays[bestIdx].player, cards: plays[bestIdx].cards,
      type: lt, leadCat, leadLen
    };
  }

  // ---------- 跟牌求解（结构最大化 DP） ----------
  function buildSlotGroups(cards, cat, trumpSuit) {
    const { bySlot } = buildUnits(cards, cat, trumpSuit);
    const slots = [...bySlot.keys()].sort((a, b) => a - b);
    return slots.map(slot => ({ slot, units: bySlot.get(slot) }));
  }

  function cartesianOptions(slotGroup, forcedIdSet) {
    const unitOpts = slotGroup.units.map(u => {
      const forced = u.cards.filter(c => forcedIdSet.has(c.id));
      const min = forced.length;
      const max = u.cards.length;
      if (min > max) return [];
      const arr = [];
      for (let cnt = min; cnt <= max; cnt++) arr.push({ unit: u, cnt, forced });
      return arr;
    });
    const combos = [];
    function rec(i, picks, addCount, pairsAdded) {
      if (i === unitOpts.length) {
        combos.push({ addCount, pairsAdded, hasPair: pairsAdded > 0, picks: picks.slice() });
        return;
      }
      for (const o of unitOpts[i]) {
        picks.push(o);
        rec(i + 1, picks, addCount + o.cnt, pairsAdded + (o.unit.cards.length === 2 && o.cnt === 2 ? 1 : 0));
        picks.pop();
      }
    }
    rec(0, [], 0, 0);
    // 同一 (addCount,pairsAdded,hasPair) 去重（保留第一个）
    const seen = new Set();
    const uniq = [];
    for (const o of combos) {
      const k = o.addCount + '|' + o.pairsAdded;
      if (seen.has(k)) continue;
      seen.add(k); uniq.push(o);
    }
    return uniq;
  }

  /** 从同牌系手牌中选出 k 张，按“拖拉机对数 → 对子数”最大化；forcedIds 必须包含 */
  function solveFollow(own, cat, trumpSuit, k, forcedIds) {
    const forcedSet = forcedIds instanceof Set ? forcedIds : new Set(forcedIds || []);
    const ownIds = new Set(own.map(c => c.id));
    for (const id of forcedSet) if (!ownIds.has(id)) return null;
    const slotGroups = buildSlotGroups(own, cat, trumpSuit);
    const slotOptions = slotGroups.map(sg => ({ slot: sg.slot, opts: cartesianOptions(sg, forcedSet) }));
    const memo = new Map();
    function solve(idx, count, runLen) {
      if (count > k) return null;
      if (idx === slotOptions.length) {
        return count === k ? { tp: 0, total: 0 } : null;
      }
      const key = idx + '|' + count + '|' + runLen;
      if (memo.has(key)) return memo.get(key);
      const sg = slotOptions[idx];
      const prevSlot = idx > 0 ? slotOptions[idx - 1].slot : null;
      let best = null;
      for (const opt of sg.opts) {
        if (opt.addCount + count > k) continue;
        let newRun = 0;
        if (opt.hasPair) {
          if (idx > 0 && runLen > 0 && sg.slot === prevSlot + 1) newRun = runLen + 1;
          else newRun = 1;
        }
        const incTp = newRun === 2 ? 2 : (newRun > 2 ? 1 : 0);
        const sub = solve(idx + 1, count + opt.addCount, newRun);
        if (!sub) continue;
        const tp = incTp + sub.tp;
        const total = opt.pairsAdded + sub.total;
        if (!best || tp > best.tp || (tp === best.tp && total > best.total)) {
          best = { tp, total, opt, newRun };
        }
      }
      memo.set(key, best);
      return best;
    }
    const best = solve(0, 0, 0);
    if (!best) return null;
    // 回溯选择具体牌
    const selection = [];
    function expand(opt) {
      const ids = [];
      for (const pick of opt.picks) {
        const forced = pick.forced;
        const rest = pick.unit.cards.filter(c => !forcedSet.has(c.id));
        const takeRest = pick.cnt - forced.length;
        ids.push(...forced.map(c => c.id), ...rest.slice(0, takeRest).map(c => c.id));
      }
      return ids;
    }
    function build(idx, count, runLen, res) {
      if (idx === slotOptions.length) return;
      selection.push(...expand(res.opt));
      build(idx + 1, count + res.opt.addCount, res.newRun, memo.get((idx + 1) + '|' + (count + res.opt.addCount) + '|' + res.newRun));
    }
    build(0, 0, 0, best);
    return { score: { tp: best.tp, total: best.total }, selection };
  }

  function sameScore(a, b) {
    return !!a && !!b && a.tp === b.tp && a.total === b.total;
  }

  /** 跟牌上下文：内部用 */
  function followContext(hand, leadCards, trumpSuit) {
    const cat = cardCategory(leadCards[0], trumpSuit);
    const k = leadCards.length;
    const own = hand.filter(c => cardCategory(c, trumpSuit) === cat);
    const ownIds = new Set(own.map(c => c.id));
    if (own.length === 0) return { kind: 'void', cat, k, own, ownIds };
    if (own.length < k) return { kind: 'partial', cat, k, own, ownIds, forcedIds: own.map(c => c.id) };
    const base = solveFollow(own, cat, trumpSuit, k, []);
    return { kind: 'full', cat, k, own, ownIds, base };
  }

  /** 校验跟牌 */
  function validateFollow(hand, leadCards, selected, trumpSuit, trick) {
    if (!selected || selected.length !== leadCards.length) {
      return { ok: false, reason: '需要出 ' + leadCards.length + ' 张牌' };
    }
    if (new Set(selected.map(c => c.id)).size !== selected.length) return { ok: false, reason: '牌重复' };
    const ctx = followContext(hand, leadCards, trumpSuit);
    const ids = new Set(selected.map(c => c.id));
    if (ids.size !== selected.length) return { ok: false, reason: '牌重复' };
    if (ctx.kind === 'void') {
      const allTrump = selected.every(c => cardCategory(c, trumpSuit) === 'T');
      let isBie = false;
      if (ctx.cat !== 'T' && allTrump) {
        const lt = playTypeOf(leadCards, trumpSuit);
        if (lt === 'throw') {
          isBie = structureSignature(selected, trumpSuit) === structureSignature(leadCards, trumpSuit);
        } else {
          const st = playTypeOf(selected, trumpSuit);
          const sameLen = lt === 'tractor' ? selected.length === leadCards.length : true;
          isBie = st === lt && sameLen;
        }
      }
      return { ok: true, playType: playTypeOf(selected, trumpSuit), label: isBie ? '毙牌' : '垫牌', isBie };
    }
    if (ctx.kind === 'partial') {
      const missing = ctx.own.filter(c => !ids.has(c.id));
      if (missing.length > 0) return { ok: false, reason: '必须先出完该花色的 ' + ctx.own.length + ' 张牌' };
      return { ok: true, playType: playTypeOf(selected, trumpSuit), label: '跟牌（非缺门）' };
    }
    // full
    if (selected.some(c => !ctx.ownIds.has(c.id))) {
      return { ok: false, reason: '有首出花色时必须跟该花色' };
    }
    const res = solveFollow(ctx.own, ctx.cat, trumpSuit, ctx.k, selected.map(c => c.id));
    if (!res || !sameScore(res.score, ctx.base.score)) {
      return { ok: false, reason: '跟牌不符合规则：有对子/拖拉机必须优先跟' };
    }
    return { ok: true, playType: playTypeOf(selected, trumpSuit), label: makePlayTypeLabel(playTypeOf(selected, trumpSuit), selected.length / 2) };
  }

  function leadInfoFromCards(cards, trumpSuit) {
    const t = playTypeOf(cards, trumpSuit);
    return { type: t, len: t === 'tractor' ? cards.length / 2 : cards.length, count: cards.length, label: makePlayTypeLabel(t, t === 'tractor' ? cards.length / 2 : cards.length) };
  }

  // ---------- 首出候选（供 bot / 提示） ----------
  function generateLeadPlays(hand, trumpSuit) {
    const plays = [];
    const seen = new Set();
    function add(cards) {
      const k = cards.map(c => c.id).sort((a, b) => a - b).join(',');
      if (seen.has(k)) return;
      seen.add(k); plays.push(cards);
    }
    for (const c of hand) add([c]);
    // pairs
    const byKey = new Map();
    for (const c of hand) {
      const k = keyOf(c);
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(c);
    }
    for (const list of byKey.values()) if (list.length === 2) add(list.slice());
    // tractors per category
    const cats = new Set(hand.map(c => cardCategory(c, trumpSuit)));
    for (const cat of cats) {
      const catCards = hand.filter(c => cardCategory(c, trumpSuit) === cat);
      const { bySlot } = buildUnits(catCards, cat, trumpSuit);
      const pairSlots = [];
      for (const [slot, list] of bySlot) {
        const u = list.find(x => x.cards.length === 2);
        if (u) pairSlots.push({ slot, unit: u });
      }
      pairSlots.sort((a, b) => a.slot - b.slot);
      let i = 0;
      while (i < pairSlots.length) {
        let j = i;
        while (j + 1 < pairSlots.length && pairSlots[j + 1].slot === pairSlots[j].slot + 1) j++;
        const runLen = j - i + 1;
        if (runLen >= 2) {
          for (let a = i; a <= j; a++) {
            for (let b = a + 1; b <= j; b++) {
              const cs = [];
              for (let t = a; t <= b; t++) cs.push(...pairSlots[t].unit.cards);
              add(cs);
            }
          }
        }
        i = j + 1;
      }
    }
    return plays;
  }

  // ---------- Game 类 ----------
  class Game {
    constructor(opts = {}) {
      this.rng = opts.rng || Math.random;
      this.names = opts.names || null; // 可选：各座位显示名（联机用）
      this.startPlayer = opts.startPlayer !== undefined ? opts.startPlayer : Math.floor(this.rng() * 4);
      this.handNo = 0;
      this.nextHand(true);
    }

    nextHand(first = false) {
      this.handNo++;
      if (!first) this.startPlayer = nextPlayer(this.startPlayer); // 逆时针轮转首叫
      const deck = D.shuffle(D.createDeck(), this.rng);
      const { hands, bottom } = D.deal(deck);
      this.state = {
        handNo: this.handNo,
        phase: 'bidding',
        hands,
        bottom,
        dealer: null,
        call: null,
        trumpSuit: undefined,
        bid: {
          start: this.startPlayer,
          order: [0, 1, 2, 3].map(i => (this.startPlayer + 4 - i) % 4), // 逆时针：0→3→2→1
          turn: this.startPlayer,
          actions: [],
          currentHigh: null,
          highPlayer: null,
          passStreak: 0
        },
        trick: null,
        lastTrick: null,
        tricksPlayed: 0,
        farmerScore: 0,
        farmerPointCards: [],
        playedCards: [],
        koudi: null,
        result: null,
        events: [],
        lastEvent: ''
      };
      this.event('第 ' + this.handNo + ' 局开始，每人 25 张，' +
        this.playerName(this.startPlayer) + ' 先叫分');
      return this.state;
    }

    playerName(p) {
      if (this.names && this.names[p]) return this.names[p];
      return p === 0 ? '你' : '机器人' + p;
    }
    event(text) { this.state.events.push(text); this.state.lastEvent = text; }

    getTurn() {
      const s = this.state;
      if (s.phase === 'bidding') return s.bid.turn;
      if (s.phase === 'trump' || s.phase === 'bury') return s.dealer;
      if (s.phase === 'playing') return s.trick.turn;
      return null;
    }

    legalBidMin(player) {
      const s = this.state;
      const hand = s.hands[player];
      const minFloor = B.minBidForHand(hand);
      const cur = s.bid.currentHigh;
      return Math.max(minFloor, cur === null ? R.BID_START : cur + R.BID_STEP);
    }

    bid(player, amount) {
      const s = this.state;
      if (s.phase !== 'bidding') return { ok: false, reason: '当前不在叫分阶段' };
      if (s.bid.turn !== player) return { ok: false, reason: '还没轮到你叫分' };
      if (amount === null) {
        s.bid.actions.push({ player, amount: null });
        s.bid.passStreak = (s.bid.passStreak || 0) + 1;
        this.event(this.playerName(player) + ' 不叫');
      } else {
        if (!B.isLegalBid(s.hands[player], amount, s.bid.currentHigh)) {
          return { ok: false, reason: '叫分不合法' };
        }
        s.bid.actions.push({ player, amount });
        s.bid.currentHigh = amount;
        s.bid.highPlayer = player;
        s.bid.passStreak = 0;
        this.event(this.playerName(player) + ' 叫 ' + amount + ' 分');
      }
      const hasBid = s.bid.highPlayer !== null;
      // 有人叫分后：连续 3 家不叫（其余三家均放弃加价）才结束
      // 尚无人叫分：连续 4 家不叫则重新发牌
      if ((hasBid && s.bid.passStreak >= 3) || (!hasBid && s.bid.passStreak >= 4)) {
        if (!hasBid) {
          this.event('四家都不叫，重新发牌');
          this.nextHand(false);
          return { ok: true, allPass: true };
        }
        s.dealer = s.bid.highPlayer;
        s.call = s.bid.currentHigh;
        // 先定主，定主之后才拿/看 8 张底牌
        s.phase = 'trump';
        s.bid.turn = null;
        this.event(this.playerName(s.dealer) + ' 以 ' + s.call + ' 分成为庄家，请先定主（定主后才可看底牌）');
        return { ok: true, dealer: s.dealer };
      }
      // 继续逆时针轮转：所有人（包括此前不叫的）在别人加价后仍有叫分机会
      s.bid.turn = nextPlayer(player);
      return { ok: true };
    }

    chooseTrump(player, suit) {
      const s = this.state;
      if (s.phase !== 'trump') return { ok: false, reason: '当前不在定主阶段' };
      if (player !== s.dealer) return { ok: false, reason: '只有庄家可以定主' };
      if (suit !== null && !C.SUITS.includes(suit)) return { ok: false, reason: '主花色不合法' };
      if (!Array.isArray(s.bottom) || s.bottom.length !== R.BOTTOM_SIZE) {
        return { ok: false, reason: '底牌数量异常' };
      }
      s.trumpSuit = suit;
      // 定主之后才把 8 张底牌发给庄家查看
      s.hands[player] = s.hands[player].concat(s.bottom);
      s.bottom = [];
      s.phase = 'bury';
      this.event('庄家定主：' + (suit === null ? '无主' : '主牌 ' + C.SUIT_NAMES[suit]) + '，拿到底牌 8 张');
      return { ok: true };
    }

    bury(player, cardIds) {
      const s = this.state;
      if (s.phase !== 'bury') return { ok: false, reason: '当前不在埋底阶段' };
      if (player !== s.dealer) return { ok: false, reason: '只有庄家可以埋底' };
      if (!Array.isArray(cardIds) || cardIds.length !== R.BOTTOM_SIZE || new Set(cardIds).size !== R.BOTTOM_SIZE) {
        return { ok: false, reason: '必须埋 8 张牌' };
      }
      const hand = s.hands[player];
      const idMap = new Map(hand.map(c => [c.id, c]));
      if (cardIds.some(id => !idMap.has(id))) return { ok: false, reason: '牌不在手中' };
      const buryCards = cardIds.map(id => idMap.get(id));
      const burySet = new Set(cardIds);
      s.hands[player] = hand.filter(c => !burySet.has(c.id));
      s.bottom = buryCards;
      s.phase = 'playing';
      s.trick = { leader: player, plays: [], turn: player };
      s.tricksPlayed = 0;
      s.farmerScore = 0;
      s.farmerPointCards = [];
      s.lastTrick = null;
      this.event('庄家埋底完成，' + this.playerName(player) + ' 首攻');
      return { ok: true };
    }

    /** 当前出牌信息（含 selectedIds 下的可选牌） */
    getTurnInfo(player, selectedIds = []) {
      const s = this.state;
      const hand = s.hands[player];
      const selected = new Set(selectedIds);
      if (s.phase === 'playing' && s.trick && s.trick.plays.length === 0) {
        return {
          mode: 'lead', k: null, cat: null, lead: null,
          selectableIds: hand.map(c => c.id),
          forcedIds: [],
          hint: '你先出牌：可选单张、对子、拖拉机或甩牌'
        };
      }
      if (s.phase === 'playing' && s.trick && s.trick.plays.length > 0) {
        const lead = s.trick.plays[0].cards;
        const ctx = followContext(hand, lead, s.trumpSuit);
        const k = lead.length;
        const info = leadInfoFromCards(lead, s.trumpSuit);
        if (ctx.kind === 'void') {
          const selectable = selected.size >= k ? [] : hand.filter(c => !selected.has(c.id)).map(c => c.id);
          return {
            mode: 'follow', k, cat: ctx.cat, lead: info, kind: 'void',
            selectableIds: selectable, forcedIds: [],
            hint: '你缺门：可出任意 ' + k + ' 张；用主牌按相同结构可毙牌'
          };
        }
        if (ctx.kind === 'partial') {
          const missingForced = ctx.forcedIds.filter(id => !selected.has(id));
          let selectable = [];
          if (selected.size < k) {
            selectable = [...missingForced, ...hand.filter(c => !ctx.ownIds.has(c.id) && !selected.has(c.id)).map(c => c.id)];
          }
          return {
            mode: 'follow', k, cat: ctx.cat, lead: info, kind: 'partial',
            selectableIds: [...new Set(selectable)], forcedIds: ctx.forcedIds,
            hint: '该花色只有 ' + ctx.own.length + ' 张：必须全部出完，再补 ' + (k - ctx.own.length) + ' 张其他牌（本圈不能赢）'
          };
        }
        // full
        let selectable = [];
        if (selected.size < k) {
          for (const c of ctx.own) {
            if (selected.has(c.id)) continue;
            const forced = new Set(selected); forced.add(c.id);
            const res = solveFollow(ctx.own, ctx.cat, s.trumpSuit, k, forced);
            if (res && sameScore(res.score, ctx.base.score)) selectable.push(c.id);
          }
        }
        return {
          mode: 'follow', k, cat: ctx.cat, lead: info, kind: 'full',
          selectableIds: selectable, forcedIds: [],
          hint: '需要跟 ' + k + ' 张（' + info.label + '）：有对子/拖拉机必须优先跟；灰色牌不可选'
        };
      }
      return { mode: 'none', selectableIds: [], forcedIds: [], hint: '' };
    }

    /** 校验当前选择 */
    validateSelection(player, cardIds) {
      const s = this.state;
      const hand = s.hands[player];
      const idMap = new Map(hand.map(c => [c.id, c]));
      const cards = [];
      for (const id of cardIds) {
        if (!idMap.has(id)) return { ok: false, reason: '牌不在手中' };
        cards.push(idMap.get(id));
      }
      if (s.phase === 'playing' && s.trick.plays.length === 0) {
        const otherHands = s.hands.filter((_, i) => i !== player);
        const res = validateLead(hand, cards, s.trumpSuit, otherHands);
        return res;
      }
      if (s.phase === 'playing' && s.trick.plays.length > 0) {
        return validateFollow(hand, s.trick.plays[0].cards, cards, s.trumpSuit, s.trick);
      }
      return { ok: false, reason: '当前不能出牌' };
    }

    play(player, cardIds) {
      const s = this.state;
      if (s.phase !== 'playing') return { ok: false, reason: '当前不在出牌阶段' };
      if (s.trick.turn !== player) return { ok: false, reason: '还没轮到你出牌' };
      const vr = this.validateSelection(player, cardIds);
      if (!vr.ok) return vr;
      const hand = s.hands[player];
      const idMap = new Map(hand.map(c => [c.id, c]));
      const cards = cardIds.map(id => idMap.get(id));
      // 聊天气泡动作分类：跟牌 / 上分 / 毙了 / 盖毙 / 填了 / 出牌 / 甩牌
      let msg = '出牌', tone = 'lead';
      if (s.trick.plays.length === 0) {
        if (vr.playType === 'throw') { msg = '甩牌'; tone = 'lead'; }
      } else {
        const leadCards = s.trick.plays[0].cards;
        const leadCat = cardCategory(leadCards[0], s.trumpSuit);
        const ctx = followContext(hand, leadCards, s.trumpSuit);
        const before = computeWinner(s.trick.plays, s.trumpSuit);
        const after = computeWinner(s.trick.plays.concat([{ player, cards }]), s.trumpSuit);
        const iNowBest = after.winner === player && after.index === s.trick.plays.length;
        const allTrump = cards.every(c => cardCategory(c, s.trumpSuit) === 'T');
        const isRuff = leadCat !== 'T' && ctx.kind === 'void' && allTrump && iNowBest;
        const prevWasRuff = leadCat !== 'T' && before.index > 0 && before.cards &&
          before.cards.every(c => cardCategory(c, s.trumpSuit) === 'T');
        const pts = sumPoints(cards);
        if (isRuff) { msg = prevWasRuff ? '盖毙' : '毙了'; tone = 'ruff'; }
        else if (ctx.kind !== 'full') { msg = '填了'; tone = 'fill'; }
        else if (pts > 0) { msg = '上分'; tone = 'points'; }
        else { msg = '跟牌'; tone = 'follow'; }
      }
      const set = new Set(cardIds);
      s.hands[player] = hand.filter(c => !set.has(c.id));
      if (!Array.isArray(s.playedCards)) s.playedCards = [];
      s.playedCards.push(...cards);
      s.trick.plays.push({ player, cards, type: vr.playType, label: vr.label, msg, tone });
      this.event(this.playerName(player) + ' ' + msg + '（' + vr.label + '）：' + cards.map(D.cardLabel).join(' '));
      if (s.trick.plays.length === 4) {
        const winnerInfo = computeWinner(s.trick.plays, s.trumpSuit);
        const points = sumPoints(s.trick.plays.flatMap(p => p.cards));
        if (winnerInfo.winner !== s.dealer) {
          s.farmerScore += points;
          for (const p of s.trick.plays) {
            for (const c of p.cards) {
              if (D.cardPoints(c) > 0) s.farmerPointCards.push(c);
            }
          }
        }
        s.lastTrick = {
          plays: s.trick.plays.slice(),
          winner: winnerInfo.winner,
          points,
          leadType: winnerInfo.type
        };
        s.tricksPlayed++;
        this.event(this.playerName(winnerInfo.winner) + ' 赢下此圈' +
          (points > 0 ? '，' + (winnerInfo.winner === s.dealer ? '庄家' : '闲家') + ' 收 ' + points + ' 分' : ''));
        if (s.hands.every(h => h.length === 0)) {
          const result = this.finishHand();
          return { ok: true, trickEnd: true, winner: winnerInfo.winner, points, handEnd: true, result };
        }
        s.trick = { leader: winnerInfo.winner, plays: [], turn: winnerInfo.winner };
        return { ok: true, trickEnd: true, winner: winnerInfo.winner, points };
      } else {
        s.trick.turn = (player + 3) % 4; // 逆时针
        return { ok: true };
      }
    }

    finishHand() {
      const s = this.state;
      const bottomPoints = sumPoints(s.bottom);
      let koudi = null;
      if (s.lastTrick && s.lastTrick.winner !== s.dealer) {
        koudi = { bottomPoints, mult: R.KOU_DI_MULTIPLIER, score: bottomPoints * R.KOU_DI_MULTIPLIER };
        s.farmerScore += koudi.score;
        for (const c of s.bottom) {
          if (D.cardPoints(c) > 0) s.farmerPointCards.push(c);
        }
      }
      s.koudi = koudi;
      const takeLine = R.TAKE_BASE - s.call;
      const farmersWin = s.farmerScore >= takeLine;
      s.result = {
        dealer: s.dealer,
        call: s.call,
        trumpSuit: s.trumpSuit,
        farmerScore: s.farmerScore,
        takeLine,
        koudi,
        bottomPoints,
        bottom: s.bottom.slice(),
        lastWinner: s.lastTrick ? s.lastTrick.winner : null,
        farmersWin,
        lastTrick: s.lastTrick
      };
      s.phase = 'handEnd';
      s.trick = null;
      this.event(farmersWin
        ? '闲家拿下！闲家总分 ' + s.farmerScore + ' ≥ 过关线 ' + takeLine
        : '庄家守成！闲家总分 ' + s.farmerScore + ' < 过关线 ' + takeLine);
      return s.result;
    }
  }

  const nextPlayer = (p) => (p + 3) % 4; // 逆时针下一家
  return {
    Game, sortHand, nextPlayer,
    cardCategory, catStrength, sumPoints,
    buildUnits, decompose, structureSignature,
    validateLead, validateFollow, playTypeOf, comboTopStrength, throwKey, compareKeys,
    computeWinner, solveFollow, followContext, sameScore,
    generateLeadPlays, leadInfoFromCards, makePlayTypeLabel
  };
});
