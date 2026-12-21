/* 三拿一 · 前端控制（单人/房主/客户端 + 房间号） */
(function () {
  'use strict';
  const C = window.SNY_CONST;
  const D = window.SNY_DECK;
  const P = window.SNY_PATTERNS;
  const B = window.SNY_BIDDING;
  const E = window.SNY_ENGINE;
  const Bot = window.SNY_BOT;
  const R = C.RULES;
  const DELAY = (window.__SNY_DELAY_SCALE__ === undefined ? 1 : window.__SNY_DELAY_SCALE__);
  const PARAMS = new URLSearchParams(location.search);
  const BROKER = PARAMS.get('broker') || localStorage.getItem('sny_broker') || 'wss://broker.emqx.io:8084/mqtt';

  const $ = (id) => document.getElementById(id);
  const handEl = $('hand'), handWrap = $('handWrap'), controlPanel = $('controlPanel');
  const resultModal = $('resultModal'), rulesModal = $('rulesModal'), resultCard = $('resultCard');
  const entryModal = $('entryModal'), roomModal = $('roomModal');

  // 会话状态
  let mode = 'none';                 // none | pending | local | host | client
  let game = null;
  let MY = 0;                        // 自己座位
  let myName = localStorage.getItem('sny_name') || '玩家';
  let seatNames = [myName, '机器人1', '机器人2', '机器人3'];
  let myPid = '';
  let roomCode = '';
  let hostPid = '';
  let roomNet = null;
  let humanInfo = {};                // host: seat -> {pid,name}
  let pidSeat = {};                  // host: pid -> seat
  let lobbyStarted = false;
  let hostVersion = 0;
  let lastStateV = 0;
  let pendingTimer = null, joinTimer = null;
  let lastSeats = [];
  let entryBusy = false;
  let actionPending = false;

  // UI 状态
  let selected = new Set();
  let locked = new Set();
  let selectable = new Set();
  let turnInfo = null;
  let handCards = [];
  let bidValue = null;
  let botTimer = null;
  let drag = null;
  let toastTimer = null;
  let stats = { hands: 0, humanWins: 0 };
  let lastCountedHand = 0;

  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function cleanName(v) {
    const s = String(v == null ? '' : v).trim().slice(0, 8);
    return s || '玩家';
  }
  function nameOf(p) {
    if (seatNames[p]) return seatNames[p];
    if (p === MY) return myName;
    return p === 0 ? '玩家' : '机器人' + p;
  }
  function suitText(suit) { return suit === null ? '无主' : C.SUIT_NAMES[suit]; }
  function suitGlyphHTML(suit) { return `<span class="suit-glyph suit-${suit}">${C.SUIT_NAMES[suit]}</span>`; }
  function colorizeSuits(text) {
    return esc(text).replace(/[♠♥♦♣]/g, ch => {
      const suit = Object.keys(C.SUIT_NAMES).find(k => C.SUIT_NAMES[k] === ch);
      return suit ? `<span class="suit-glyph suit-${suit}">${ch}</span>` : ch;
    });
  }
  function isBotSeat(p) {
    if (mode === 'local') return p !== 0;
    if (mode === 'host') return !humanInfo[p];
    return false;
  }
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1900);
  }

  // ---------- 牌面 ----------
  function cardFaceHTML(c) {
    const isJoker = c.suit === 'J';
    let rankText = c.rank;
    if (c.rank === C.JOKER_BIG) rankText = '大';
    else if (c.rank === C.JOKER_SMALL) rankText = '小';
    const suitSym = isJoker ? '王' : C.SUIT_NAMES[c.suit];
    const suitCls = isJoker ? '' : ` suit-glyph suit-${c.suit}`;
    const tenCls = c.rank === '10' ? ' ten' : '';
    return `<span class="corner"><span class="rank${tenCls}">${rankText}</span><span class="suit${suitCls}">${suitSym}</span></span>` +
      `<span class="center-suit${suitCls}">${suitSym}</span>`;
  }
  function cardClass(c, trumpSuit) {
    const cls = [];
    if (c.suit === 'H' || c.suit === 'D') cls.push('red');
    if (c.rank === C.JOKER_BIG) cls.push('joker', 'big');
    if (c.rank === C.JOKER_SMALL) cls.push('joker', 'small');
    if (trumpSuit !== undefined) {
      if (D.isTrump(c, trumpSuit)) cls.push('trump');
      if (D.isCenterFive(c, trumpSuit)) cls.push('center-five');
    }
    return cls.join(' ');
  }
  function cardHTML(c, trumpSuit, extraClass = '') {
    const star = D.isTrump(c, trumpSuit) ? `<span class="trump-star" title="主牌 / 机动主">★</span>` : '';
    return `<div class="card ${cardClass(c, trumpSuit)}${extraClass ? ' ' + extraClass : ''}" data-id="${c.id}">${cardFaceHTML(c)}${star}</div>`;
  }
  function miniCardsHTML(cards, trumpSuit) {
    if (!cards || !cards.length) return '';
    return `<div class="mini-cards">${cards.map(c => cardHTML(c, trumpSuit)).join('')}</div>`;
  }

  // ---------- 人类回合/选牌 ----------
  function isHumanPlayingTurn() {
    if (!game) return false;
    const s = game.state;
    return s.phase === 'playing' && s.trick && s.trick.turn === MY;
  }
  function isHumanBury() {
    if (!game) return false;
    return game.state.phase === 'bury' && game.state.dealer === MY;
  }
  function isHumanInteractive() { return isHumanPlayingTurn() || isHumanBury(); }

  function prepareHumanTurn() {
    selected = new Set(); locked = new Set(); drag = null; bidValue = null; turnInfo = null; selectable = new Set();
    if (!game) return;
    const s = game.state;
    if (s.phase === 'bidding') {
      if (s.bid.turn === MY) bidValue = game.legalBidMin(MY);
    } else if (s.phase === 'bury' && s.dealer === MY) {
      selectable = new Set((s.hands[MY] || []).map(c => c.id));
    } else if (s.phase === 'playing' && s.trick && s.trick.turn === MY) {
      turnInfo = game.getTurnInfo(MY, []);
      selected = new Set(turnInfo.forcedIds);
      locked = new Set(turnInfo.forcedIds);
      selectable = new Set(turnInfo.selectableIds);
    }
  }
  function refreshSelectable() {
    if (!game) { selectable = new Set(); return; }
    const s = game.state;
    if (isHumanPlayingTurn()) {
      turnInfo = game.getTurnInfo(MY, [...selected]);
      selectable = new Set(turnInfo.selectableIds);
    } else if (isHumanBury()) {
      if (selected.size >= R.BOTTOM_SIZE) selectable = new Set();
      else selectable = new Set((s.hands[MY] || []).filter(c => !selected.has(c.id)).map(c => c.id));
    } else selectable = new Set();
  }
  function canSelect(id) {
    if (!isHumanInteractive()) return false;
    if (selected.has(id)) return false;
    if (isHumanBury()) return selected.size < R.BOTTOM_SIZE && selectable.has(id);
    if (isHumanPlayingTurn()) {
      if (!selectable.has(id)) return false;
      if (turnInfo && turnInfo.k && selected.size >= turnInfo.k) return false;
      return true;
    }
    return false;
  }
  function updateSelection() {
    refreshSelectable();
    updateHandClasses();
    renderControlPanel();
  }
  function updateHandClasses() {
    const interactive = isHumanInteractive();
    handEl.querySelectorAll('.card').forEach(el => {
      const id = Number(el.dataset.id);
      const sel = selected.has(id);
      el.classList.toggle('selected', sel);
      el.classList.toggle('locked', locked.has(id));
      el.classList.toggle('disabled', interactive && !sel && !selectable.has(id));
    });
  }

  // ---------- 渲染 ----------
  function layoutHand() {
    const n = handCards.length;
    const wrapW = handWrap.clientWidth - 6;
    const cardW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-w')) || 46;
    const sepCount = handEl.querySelectorAll('.card.suit-sep').length;
    const gap = parseFloat(getComputedStyle(handEl).getPropertyValue('--suit-gap')) || 10;
    let step = 0;
    if (n > 1) {
      const usable = wrapW - cardW - sepCount * gap;
      step = Math.min(26, Math.max(8, usable / (n - 1)));
    }
    handEl.style.setProperty('--step', step + 'px');
  }
  function renderHand() {
    if (!game) { handCards = []; handEl.innerHTML = ''; return; }
    const s = game.state;
    const myHand = s.hands[MY] || [];
    const sorted = E.sortHand(myHand, s.trumpSuit);
    handCards = sorted;
    const sepEnabled = s.trumpSuit !== undefined; // 定主（含无主）后，花色组之间留空白
    let prevGroup = null;
    const html = sorted.map(c => {
      // 主牌统一一组（T），其余按印刷花色 S/H/C/D 分组
      const g = D.isTrump(c, s.trumpSuit) ? 'T' : c.suit;
      const isNewGroup = prevGroup !== null && g !== prevGroup;
      prevGroup = g;
      const extra = (sepEnabled && isNewGroup) ? 'suit-sep' : '';
      return cardHTML(c, s.trumpSuit, extra);
    }).join('');
    handEl.innerHTML = html;
    layoutHand();
    updateHandClasses();
  }

  function lackForSeat(s, p) {
    if (!s || s.trumpSuit === undefined) return false;
    if (s.lackTrump && s.lackTrump[p] !== undefined) return !!s.lackTrump[p];
    const h = s.hands[p];
    return !!(h && h.length > 0 && !h.some(c => D.isTrump(c, s.trumpSuit)));
  }

  function sortCapturedCards(cards) {
    // 花色顺序：♠ ♥ ♦ ♣（与 C.SUITS 一致）；同花色内按点数从高到低：K → 10 → 5
    const suitOrder = { S: 0, H: 1, D: 2, C: 3 };
    const rankOrder = { K: 0, '10': 1, '5': 2 };
    return cards.slice().sort((a, b) => {
      const sa = suitOrder[a.suit] ?? 9, sb = suitOrder[b.suit] ?? 9;
      if (sa !== sb) return sa - sb;
      const ra = rankOrder[a.rank] ?? 9, rb = rankOrder[b.rank] ?? 9;
      if (ra !== rb) return ra - rb;
      return 0;
    });
  }
  function renderCaptured(s) {
    const el = $('capturedRow');
    const totalEl = $('capTotal');
    const tokensEl = $('capTokens');
    const cards = (s && s.farmerPointCards) ? s.farmerPointCards : [];
    const sorted = sortCapturedCards(cards);
    const score = (s && s.farmerScore != null) ? s.farmerScore : 0;
    if (totalEl) totalEl.textContent = `闲家 ${score} 分`;
    if (tokensEl) {
      let prevSuit = null;
      tokensEl.innerHTML = sorted.map(c => {
        const red = c.suit === 'H' || c.suit === 'D';
        const start = (prevSuit !== null && prevSuit !== c.suit) ? ' suit-start' : '';
        prevSuit = c.suit;
        return `<span class="cap-token${red ? ' red' : ''}${start}"><span class="cap-suit suit-glyph suit-${c.suit}">${C.SUIT_NAMES[c.suit]}</span><span class="cap-rank">${c.rank}</span></span>`;
      }).join('');
    }
    el.title = '闲家已吃到的分牌：' + score + ' 分';
  }

  function renderMeta() {
    if (!game) { $('handNo').textContent = ''; return; }
    const s = game.state;
    $('handNo').textContent = `第 ${s.handNo} 局 · 你 ${stats.humanWins} 胜`;
    const tb = $('trumpBadge');
    if (s.trumpSuit === undefined) tb.textContent = '主 —';
    else if (s.trumpSuit === null) tb.textContent = '无主';
    else tb.innerHTML = `主 ${suitGlyphHTML(s.trumpSuit)}`;
    tb.classList.toggle('gold', s.trumpSuit !== undefined);

    const bb = $('bidBadge');
    if (s.call != null) bb.textContent = `庄 ${nameOf(s.dealer)} ${s.call}`;
    else if (s.phase === 'bidding' && s.bid.currentHigh != null) bb.textContent = `最高 ${s.bid.currentHigh}`;
    else bb.textContent = '叫分 —';
    $('targetBadge').textContent = s.call != null ? `线 ${R.TAKE_BASE - s.call}` : '过关线 —';

    const role = $('myRole');
    role.className = 'role-badge';
    if (s.dealer == null || s.dealer !== MY) { role.textContent = ''; role.style.display = 'none'; }
    else {
      role.style.display = 'inline-block';
      role.textContent = '庄';
      role.classList.add('dealer');
    }
    const lack = $('myLack');
    lack.style.display = lackForSeat(s, MY) ? 'inline-block' : 'none';
    $('myName').textContent = nameOf(MY);
    renderCaptured(s);
  }

  function renderSeats() {
    if (!game) return;
    const s = game.state;
    const activeTurn = game.getTurn();
    // 自己总在底部；其余座位按逆时针视觉排布：左=(MY+1)%4, 对=(MY+2)%4, 右=(MY+3)%4
    const slots = [
      { id: 'seat1', seat: (MY + 1) % 4 },
      { id: 'seat2', seat: (MY + 2) % 4 },
      { id: 'seat3', seat: (MY + 3) % 4 }
    ];
    for (const { id, seat: p } of slots) {
      const el = $(id);
      const isDealer = s.dealer === p;
      const lack = lackForSeat(s, p);
      el.classList.toggle('active', activeTurn === p);
      el.innerHTML = `<div class="seat-name">${esc(nameOf(p))}</div>` +
        (isDealer ? `<span class="seat-dealer" title="庄家">庄</span>` : '') +
        (lack ? `<span class="lack-badge" title="缺主（无主牌）">缺</span>` : '');
    }
  }

  function trickSlot(seat) { return (seat - MY + 4) % 4; }

  function renderTrick() {
    if (!game) return;
    const s = game.state;
    for (let i = 0; i < 4; i++) $('play' + i).innerHTML = '';
    let plays = [];
    let showingLast = false;
    if (s.phase === 'playing' && s.trick) {
      if (s.trick.plays.length > 0) plays = s.trick.plays;
      else if (s.lastTrick) { plays = s.lastTrick.plays; showingLast = true; }
      let bestPlayer = null;
      if (plays.length) {
        if (showingLast && s.lastTrick) bestPlayer = s.lastTrick.winner;
        else { try { bestPlayer = E.computeWinner(plays, s.trumpSuit).winner; } catch (e) {} }
      }
      for (const play of plays) {
        const slot = $('play' + trickSlot(play.player));
        const bubble = play.msg ? `<span class="bubble tone-${play.tone || 'follow'}">${esc(play.msg)}</span>` : '';
        const badge = (play.player === bestPlayer) ? `<span class="max-badge" title="当前最大">大</span>` : '';
        slot.innerHTML = bubble + badge +
          `<span class="play-label">${esc(play.label || '')}</span>` +
          miniCardsHTML(play.cards, s.trumpSuit);
      }
    } else if (s.phase === 'bidding' || s.phase === 'trump' || s.phase === 'bury') {
      // 非出牌阶段也用气泡提示动作：叫分 / 叫主
      const bubbles = [null, null, null, null];
      if (s.phase === 'bidding') {
        for (const a of (s.bid.actions || [])) {
          bubbles[a.player] = a.amount == null
            ? { html: '不叫', tone: 'fill' }
            : { html: `叫 ${a.amount} 分`, tone: 'bid' };
        }
      } else if (s.phase === 'trump') {
        bubbles[s.dealer] = { html: '叫主…', tone: 'trump' };
      } else if (s.phase === 'bury') {
        bubbles[s.dealer] = { html: s.trumpSuit === null ? '叫主 无主' : `叫主 ${suitGlyphHTML(s.trumpSuit)}`, tone: 'trump' };
      }
      for (let p = 0; p < 4; p++) {
        if (!bubbles[p]) continue;
        const slot = $('play' + trickSlot(p));
        slot.innerHTML = `<span class="bubble tone-${bubbles[p].tone}">${bubbles[p].html}</span>`;
      }
    }
    const ci = $('centerInfo');
    if (s.phase === 'bidding') {
      ci.textContent = s.bid.currentHigh == null
        ? `叫分中 · 尚无人叫分 · 轮到 ${nameOf(s.bid.turn)}`
        : `叫分中 · 当前最高 ${s.bid.currentHigh} · 轮到 ${nameOf(s.bid.turn)}`;
    } else if (s.phase === 'trump') {
      ci.textContent = `庄家 ${nameOf(s.dealer)} 正在定主…`;
    } else if (s.phase === 'bury') {
      ci.textContent = `庄家 ${nameOf(s.dealer)} 正在埋底…`;
    } else if (s.phase === 'playing' && s.trick) {
      if (showingLast) {
        ci.textContent = `上一圈 ${nameOf(s.lastTrick.winner)} 赢${s.lastTrick.points ? '（' + s.lastTrick.points + '分）' : ''} · 轮到 ${nameOf(s.trick.turn)} 出牌`;
      } else if (s.trick.plays.length === 0) {
        ci.textContent = `第 ${s.tricksPlayed + 1} 圈 · 轮到 ${nameOf(s.trick.turn)} 出牌`;
      } else {
        ci.textContent = `第 ${s.tricksPlayed + 1} 圈 · 已出 ${s.trick.plays.length}/4 · 轮到 ${nameOf(s.trick.turn)}`;
      }
    } else if (s.phase === 'handEnd') ci.textContent = '本局结束';
    $('eventLine').innerHTML = colorizeSuits(s.lastEvent || '');
  }

  function renderControlPanel() {
    if (!game) { controlPanel.innerHTML = ''; return; }
    const s = game.state;
    const myHand = s.hands[MY] || [];
    if (mode === 'client' && actionPending && s.phase !== 'handEnd') {
      controlPanel.innerHTML = `<div class="wait-line">等待房主确认…</div>`;
      return;
    }

    if (s.phase === 'bidding') {
      if (s.bid.turn !== MY) {
        controlPanel.innerHTML = `<div class="wait-line">等待 ${esc(nameOf(s.bid.turn))} 叫分…</div>`;
        return;
      }
      const minBid = game.legalBidMin(MY);
      if (bidValue == null || bidValue < minBid) bidValue = minBid;
      const m = B.mobilityTrumpCount(myHand);
      const cur = s.bid.currentHigh;
      const note = cur == null
        ? '机动主只保下限，没有机动主也可以叫 85 抬轿子'
        : '轮流叫分，每次至少 +5 分；无人加价才结束';
      controlPanel.innerHTML =
        `<div class="bid-info">轮到你叫分 · 机动主 <b>${m}</b> 个 · 个人最低 <b>${minBid}</b>${cur != null ? ' · 当前最高 <b>' + cur + '</b>' : ''}<br>${note}</div>` +
        `<div class="bid-row">` +
          `<button data-act="pass">不叫</button>` +
          `<div class="stepper">` +
            `<button data-act="bid-minus" ${bidValue <= minBid ? 'disabled' : ''}>−</button>` +
            `<span class="bid-val">${bidValue}</span>` +
            `<button data-act="bid-plus">+</button>` +
          `</div>` +
          `<button data-act="bid-confirm" class="primary">叫 ${bidValue}</button>` +
        `</div>`;
      return;
    }

    if (s.phase === 'trump') {
      if (s.dealer !== MY) {
        controlPanel.innerHTML = `<div class="wait-line">等待庄家 ${esc(nameOf(s.dealer))} 定主…</div>`;
        return;
      }
      const suitBtns = C.SUITS.map(su =>
        `<button class="suit-btn" data-act="trump" data-trump="${su}">` +
        `<span class="suit-big suit-glyph suit-${su}">${C.SUIT_NAMES[su]}</span>${({ S: '黑桃', H: '红桃', D: '方块', C: '梅花' })[su]}<span class="sub">中心5 ${C.SUIT_NAMES[su]}5</span></button>`
      ).join('');
      controlPanel.innerHTML =
        `<div class="bid-info">你是庄家（叫 <b>${s.call}</b> 分）：请先选主牌花色；定主后才拿 8 张底牌（共 33 张）并埋底</div>` +
        `<div class="suit-row">${suitBtns}<button class="suit-btn" data-act="trump" data-trump="null">无主<span class="sub">只有机动主</span></button></div>`;
      return;
    }

    if (s.phase === 'bury') {
      if (s.dealer !== MY) {
        controlPanel.innerHTML = `<div class="wait-line">等待庄家 ${esc(nameOf(s.dealer))} 埋底…</div>`;
        return;
      }
      const n = selected.size;
      controlPanel.innerHTML =
        `<div class="select-line">请选择 <b>8</b> 张埋底（已选 ${n}/8）</div>` +
        `<div class="hint-line">点击或滑动手牌选牌；选满 8 张后埋底开局</div>` +
        `<div class="btn-row">` +
          `<button data-act="clear">清空</button>` +
          `<button data-act="bury" class="primary" ${n === 8 ? '' : 'disabled'}>埋底开局</button>` +
        `</div>`;
      return;
    }

    if (s.phase === 'playing') {
      if (s.trick.turn !== MY) {
        controlPanel.innerHTML = `<div class="wait-line">等待 ${esc(nameOf(s.trick.turn))} 出牌…</div>`;
        return;
      }
      const info = turnInfo || game.getTurnInfo(MY, [...selected]);
      const k = info.mode === 'lead' ? null : info.k;
      const vr = game.validateSelection(MY, [...selected]);
      let status = '';
      if (selected.size > 0) {
        status = vr.ok ? ` · <b>${esc(vr.label)}</b>` : ` · <span class="bad">${esc(vr.reason)}</span>`;
      } else if (info.mode === 'follow') {
        status = ` · 需要出 ${k} 张（${info.lead ? info.lead.label : ''}）`;
      }
      const canPlay = info.mode === 'lead'
        ? (selected.size > 0 && (mode === 'client' || vr.ok))
        : (selected.size === info.k && (mode === 'client' || vr.ok));
      controlPanel.innerHTML =
        `<div class="select-line">已选 ${selected.size}${k ? '/' + k : ''} 张${status}</div>` +
        `<div class="hint-line">${info.hint || ''}</div>` +
        `<div class="btn-row">` +
          `<button data-act="hint">提示</button>` +
          `<button data-act="clear">重选</button>` +
          `<button data-act="play" class="primary" ${canPlay ? '' : 'disabled'}>出牌</button>` +
        `</div>`;
      return;
    }

    controlPanel.innerHTML = `<div class="wait-line">本局已结束</div>`;
  }

  function renderAll() {
    if (!game) return;
    renderMeta();
    renderSeats();
    renderTrick();
    renderHand();
    renderControlPanel();
  }

  function showResult(res) {
    if (!res) return;
    const humanIsDealer = res.dealer === MY;
    const humanWon = res.farmersWin ? !humanIsDealer : humanIsDealer;
    const titleCls = res.farmersWin ? 'farmer' : 'dealer';
    const title = res.farmersWin ? '闲家拿下！' : '庄家守成！';
    const trickPoints = res.farmerScore - (res.koudi ? res.koudi.score : 0);
    const koudiHTML = res.koudi
      ? `底牌分 ${res.koudi.bottomPoints} × 2 = <b>${res.koudi.score}</b>`
      : '庄家赢最后一圈，未剿底';
    resultCard.innerHTML =
      `<div class="result-title ${titleCls}">${title}</div>` +
      `<div class="result-sub">你是${humanIsDealer ? '庄家' : '闲家'} · ${humanWon ? '本局胜' : '本局负'} · 主 ${res.trumpSuit === null ? '无主' : suitGlyphHTML(res.trumpSuit)}</div>` +
      `<div class="result-rows">` +
        `<div class="row"><span>庄家</span><b>${esc(nameOf(res.dealer))} · 叫 ${res.call} 分</b></div>` +
        `<div class="row"><span>闲家赢圈</span><b>${trickPoints} 分</b></div>` +
        `<div class="row"><span>剿底</span><b>${koudiHTML}</b></div>` +
        `<div class="row"><span>闲家总分</span><b>${res.farmerScore}</b></div>` +
        `<div class="row"><span>过关线</span><b>${R.TAKE_BASE} − ${res.call} = ${res.takeLine}</b></div>` +
      `</div>` +
      `<div class="bottom-label">底牌</div>` +
      miniCardsHTML(res.bottom, res.trumpSuit) +
      `<div class="result-actions"><button id="btnNextHand">下一局</button></div>`;
    resultModal.classList.add('open');
  }

  function noteHandEnd(s) {
    if (!s || s.phase !== 'handEnd' || !s.result) return;
    if (lastCountedHand === s.handNo) return;
    lastCountedHand = s.handNo;
    stats.hands++;
    const humanIsDealer = s.result.dealer === MY;
    const humanWon = s.result.farmersWin ? !humanIsDealer : humanIsDealer;
    if (humanWon) stats.humanWins++;
  }

  // ---------- Bot 调度（仅 local / host） ----------
  function scheduleBots() {
    clearTimeout(botTimer);
    if (!game || (mode !== 'local' && mode !== 'host')) return;
    const s = game.state;
    if (s.phase === 'bidding') {
      const p = s.bid.turn;
      if (isBotSeat(p)) {
        botTimer = setTimeout(() => {
          if (!game || game.state !== s || s.phase !== 'bidding' || s.bid.turn !== p) return;
          const amt = Bot.botBid(game, p, Math.random);
          const r = game.bid(p, amt);
          if (!r.ok) console.error('bot bid fail', r);
          afterStateChange();
        }, 650 * DELAY);
      }
    } else if (s.phase === 'trump') {
      const p = s.dealer;
      if (isBotSeat(p)) {
        botTimer = setTimeout(() => {
          if (!game || game.state !== s || s.phase !== 'trump' || s.dealer !== p) return;
          const trumpSuit = Bot.chooseTrump(game, p, Math.random);
          const r = game.chooseTrump(p, trumpSuit);
          if (!r.ok) console.error(r);
          prepareHumanTurn(); renderAll(); publishStateToClients();
          botTimer = setTimeout(() => {
            if (!game || game.state !== s || s.phase !== 'bury' || s.dealer !== p) return;
            const buryIds = Bot.chooseBury(game, p, Math.random);
            const r2 = game.bury(p, buryIds);
            if (!r2.ok) console.error(r2);
            afterStateChange();
          }, 500 * DELAY);
        }, 650 * DELAY);
      }
    } else if (s.phase === 'playing') {
      const p = s.trick.turn;
      if (isBotSeat(p)) {
        botTimer = setTimeout(() => {
          if (!game || game.state !== s || s.phase !== 'playing' || s.trick.turn !== p) return;
          const ids = Bot.botPlay(game, p, Math.random);
          const r = game.play(p, ids);
          if (!r.ok) {
            console.error('bot play fail', r, ids);
            toast('机器人出牌异常：' + r.reason);
          }
          afterStateChange();
        }, 700 * DELAY);
      }
    }
  }

  function afterStateChange() {
    clearTimeout(botTimer);
    if (!game) return;
    const s = game.state;
    if (s.phase !== 'handEnd') resultModal.classList.remove('open');
    if (s.phase === 'handEnd') {
      noteHandEnd(s);
      prepareHumanTurn();
      renderAll();
      showResult(s.result);
      publishStateToClients();
      return;
    }
    prepareHumanTurn();
    renderAll();
    scheduleBots();
    publishStateToClients();
  }

  // ---------- 动作 ----------
  function applyGameAction(seat, kind, payload) {
    let r = { ok: false, reason: '无法操作' };
    try {
      if (kind === 'bid') r = game.bid(seat, payload.amount);
      else if (kind === 'trump') r = game.chooseTrump(seat, payload.suit);
      else if (kind === 'bury') r = game.bury(seat, payload.ids);
      else if (kind === 'play') r = game.play(seat, payload.ids);
      else if (kind === 'next') {
        if (game.state.phase === 'handEnd') { game.nextHand(false); r = { ok: true }; }
        else r = { ok: false, reason: '还没结束本局' };
      }
    } catch (e) { r = { ok: false, reason: e && e.message ? e.message : '操作失败' }; }
    if (r.ok && kind === 'bid' && r.allPass) toast('四家都不叫，重新发牌');
    return r;
  }

  function dispatchAction(kind, payload) {
    if (!game) return false;
    if (mode === 'client') {
      if (!roomNet) { toast('未连接房间'); return false; }
      actionPending = true;
      roomNet.send(Object.assign({ t: 'act', from: myPid, seat: MY, kind }, payload || {}));
      renderControlPanel();
      return true;
    }
    const r = applyGameAction(MY, kind, payload || {});
    if (!r.ok) { toast(r.reason || '操作失败'); return false; }
    if (kind === 'bury' || kind === 'play') { selected.clear(); locked.clear(); }
    afterStateChange();
    return true;
  }

  // ---------- 房间协议 ----------
  function seatsPayload() {
    const arr = [];
    for (let p = 0; p < 4; p++) {
      const h = humanInfo[p];
      const nm = seatNames[p] || (h ? h.name : '空位');
      arr.push({ seat: p, name: nm, human: !!h, bot: !h && lobbyStarted, pid: h ? h.pid : null });
    }
    return arr;
  }
  function findSeatByPid(seats, pid) {
    if (!Array.isArray(seats)) return null;
    const x = seats.find(s => s && s.pid === pid);
    return x ? x.seat : null;
  }
  function adoptSeats(seats) {
    if (!Array.isArray(seats)) return;
    lastSeats = seats;
    for (const s of seats) {
      if (s && s.seat >= 0 && s.seat < 4 && s.name) seatNames[s.seat] = s.name;
    }
    if (roomModal.classList.contains('open')) updateRoomModal();
  }
  function makeClientState(s, seat) {
    const pub = JSON.parse(JSON.stringify(s));
    pub.hands = s.hands.map((h, i) => i === seat ? h.slice() : []);
    pub.bottom = s.phase === 'handEnd' ? s.bottom.slice() : [];
    pub.lackTrump = (s.trumpSuit === undefined) ? [false, false, false, false]
      : s.hands.map(h => h.length > 0 && !h.some(c => D.isTrump(c, s.trumpSuit)));
    pub.events = (s.events || []).slice(-12);
    return pub;
  }
  function publishStateToClients() {
    if (mode !== 'host' || !roomNet || !game || !lobbyStarted) return;
    hostVersion++;
    const s = game.state;
    const seats = seatsPayload();
    for (let p = 1; p < 4; p++) {
      const h = humanInfo[p];
      if (!h) continue;
      roomNet.send({
        t: 'state', from: myPid, host: myPid, to: h.pid, seat: p,
        v: hostVersion, room: roomCode, seats,
        state: makeClientState(s, p)
      });
    }
  }
  function publishLobby() {
    if (mode !== 'host' || !roomNet || lobbyStarted) return;
    hostVersion++;
    roomNet.send({
      t: 'lobby', from: myPid, host: myPid, room: roomCode,
      v: hostVersion, started: false, seats: seatsPayload()
    });
  }
  function sendStateToSeat(seat) {
    if (mode !== 'host' || !game || !roomNet) return;
    const h = humanInfo[seat];
    if (!h) return;
    hostVersion++;
    roomNet.send({
      t: 'state', from: myPid, host: myPid, to: h.pid, seat,
      v: hostVersion, room: roomCode, seats: seatsPayload(),
      state: makeClientState(game.state, seat)
    });
  }

  function stopJoinLoop() {
    if (joinTimer) { clearInterval(joinTimer); joinTimer = null; }
  }
  function ensureJoinLoop() {
    if (mode !== 'client' || !roomNet) return;
    if (joinTimer) return;
    joinTimer = setInterval(() => {
      if (mode === 'client' && MY < 0 && roomNet) {
        roomNet.send({ t: 'join', from: myPid, name: myName });
      }
    }, 1500);
  }
  function becomeClient(hp) {
    clearTimeout(pendingTimer); pendingTimer = null;
    mode = 'client'; hostPid = hp || ''; MY = -1; humanInfo = {}; pidSeat = {};
    mySeatReset();
    stopJoinLoop(); ensureJoinLoop();
    if (roomNet) roomNet.send({ t: 'join', from: myPid, name: myName });
    entryModal.classList.remove('open');
    roomModal.classList.add('open');
    updateRoomModal();
  }
  function mySeatReset() { MY = -1; }
  function becomeHost() {
    clearTimeout(pendingTimer); pendingTimer = null;
    stopJoinLoop();
    mode = 'host'; hostPid = myPid; MY = 0;
    lobbyStarted = false; hostVersion = 0; lastStateV = 0;
    humanInfo = {}; pidSeat = {};
    humanInfo[0] = { pid: myPid, name: myName }; pidSeat[myPid] = 0;
    seatNames = [myName, '空位', '空位', '空位'];
    entryModal.classList.remove('open');
    roomModal.classList.add('open');
    btnRoomShow();
    updateRoomModal();
    publishLobby();
  }
  function hostFallback() {
    pendingTimer = null;
    if (mode !== 'pending') return;
    becomeHost();
  }
  function updateRoomModal() {
    if (!roomModal.classList.contains('open')) return;
    if (!roomCode) return;
    $('roomCodeText').textContent = roomCode;
    const seats = (mode === 'host') ? seatsPayload() : (lastSeats && lastSeats.length ? lastSeats : seatNames.map((n, i) => ({ seat: i, name: n || '空位', human: false })));
    $('roomSeatList').innerHTML = [0, 1, 2, 3].map(p => {
      const row = seats.find(x => x && x.seat === p) || { name: seatNames[p] || '空位', human: false };
      const nm = row.name || '空位';
      const isMe = (mode === 'host' && p === 0) || (mode === 'client' && p === MY);
      let tag = '';
      if (row.human) tag = isMe ? '你' : '玩家';
      else if (row.bot || (mode === 'host' && lobbyStarted)) tag = '机器人';
      else tag = '空位 · 开局补机器人';
      return `<div class="room-seat ${row.human ? 'human' : 'empty'}"><span class="name">${esc(nm)}${isMe ? '（你）' : ''}</span><span class="tag">${tag}</span></div>`;
    }).join('');
    let status = '';
    let actions = '';
    if (mode === 'host') {
      if (!lobbyStarted) {
        status = '等待玩家加入，可随时开始（空位由机器人补齐）';
        actions = `<button data-room-act="start" class="primary">开始游戏</button><button data-room-act="copy" class="ghost-btn">复制房间号</button>`;
      } else {
        status = '对局进行中';
      }
    } else if (mode === 'client') {
      status = MY >= 0 ? '已加入房间' + (game && game.state && game.state.phase !== 'lobby' ? ' · 对局进行中' : '，等待房主开始…') : '正在加入房间…';
    } else if (mode === 'pending') status = '正在连接房间…';
    $('roomStatus').textContent = status;
    $('roomActions').innerHTML = actions;
  }

  function startRealGame(resetStats) {
    clearTimeout(botTimer);
    if (resetStats) { stats = { hands: 0, humanWins: 0 }; lastCountedHand = 0; }
    seatNames[MY] = myName;
    game = new E.Game({ rng: Math.random, names: seatNames.slice() });
    selected.clear(); locked.clear(); selectable.clear(); turnInfo = null;
    bidValue = null; drag = null;
    resultModal.classList.remove('open');
    afterStateChange();
  }
  function startLocalGame() {
    cleanupRoom();
    mode = 'local'; MY = 0; hostPid = ''; roomCode = ''; lobbyStarted = true;
    humanInfo = { 0: { pid: 'local', name: myName } }; pidSeat = {};
    seatNames = [myName, '机器人1', '机器人2', '机器人3'];
    btnRoomHide();
    entryModal.classList.remove('open');
    roomModal.classList.remove('open');
    startRealGame(true);
  }
  function startHostGame(resetStats) {
    if (mode !== 'host') return;
    let bi = 1;
    for (let p = 0; p < 4; p++) {
      if (humanInfo[p]) seatNames[p] = p === 0 ? myName : cleanName(humanInfo[p].name);
      else { seatNames[p] = '机器人' + (bi++); }
    }
    lobbyStarted = true;
    roomModal.classList.remove('open');
    entryModal.classList.remove('open');
    btnRoomShow();
    startRealGame(resetStats);
  }
  function cleanupRoom() {
    clearTimeout(pendingTimer); pendingTimer = null;
    stopJoinLoop();
    if (roomNet) { try { roomNet.close(); } catch (e) {} roomNet = null; }
  }
  function btnRoomShow() {
    const b = $('btnRoom');
    b.style.display = 'inline-block';
    b.textContent = '房 ' + roomCode;
  }
  function btnRoomHide() { $('btnRoom').style.display = 'none'; }

  function leaveRoom(silent) {
    if (!silent && (mode === 'host' || mode === 'client') && game && game.state && game.state.phase !== 'handEnd') {
      if (!window.confirm('确定离开房间？')) return;
    }
    cleanupRoom();
    actionPending = false;
    mode = 'none'; game = null; MY = 0; myPid = ''; roomCode = ''; hostPid = '';
    humanInfo = {}; pidSeat = {}; lobbyStarted = false; lastSeats = []; lastStateV = 0;
    seatNames = [myName, '机器人1', '机器人2', '机器人3'];
    selected.clear(); locked.clear(); selectable.clear(); turnInfo = null;
    clearTimeout(botTimer);
    resultModal.classList.remove('open');
    roomModal.classList.remove('open');
    btnRoomHide();
    $('hand').innerHTML = ''; controlPanel.innerHTML = '';
    $('capturedRow').innerHTML = '';
    $('handNo').textContent = '';
    entryModal.classList.add('open');
    $('btnEnterRoom').disabled = false;
    entryBusy = false;
    $('entryStatus').textContent = '已离开房间。';
  }

  function saveName() {
    myName = cleanName($('entryName').value);
    localStorage.setItem('sny_name', myName);
    $('entryName').value = myName;
  }

  function enterRoom(code) {
    if (entryBusy) return;
    saveName();
    roomCode = code;
    myPid = 'p' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
    mode = 'pending'; MY = -1; hostPid = ''; lobbyStarted = false; humanInfo = {}; pidSeat = {};
    lastSeats = []; lastStateV = 0; hostVersion = 0;
    seatNames = [myName, '空位', '空位', '空位'];
    if (roomNet) { try { roomNet.close(); } catch (e) {} }
    clearTimeout(pendingTimer); pendingTimer = null;
    stopJoinLoop();
    btnRoomShow();
    $('btnEnterRoom').disabled = true;
    entryBusy = true;
    $('entryStatus').textContent = `正在连接房间 ${esc(code)}…`;
    roomNet = window.createSnyNet({
      room: roomCode, broker: BROKER, pid: myPid,
      onMsg: onNetMsg,
      onStatus: (st) => {
        if (!roomNet) return;
        if (st === 'on') {
          $('entryStatus').textContent = `已连接，正在进入房间 ${esc(roomCode)}…`;
          if (mode === 'pending' && !pendingTimer) {
            roomNet.send({ t: 'hello', from: myPid, name: myName });
            pendingTimer = setTimeout(hostFallback, 1800);
          } else if (mode === 'client') {
            roomNet.send({ t: 'join', from: myPid, name: myName });
          } else if (mode === 'host') {
            if (!lobbyStarted) publishLobby(); else publishStateToClients();
          }
        } else if (st === 'error') {
          $('entryStatus').textContent = '网络连接异常，请稍后重试或换网络。';
        } else if (st === 'off' && mode === 'pending') {
          $('entryStatus').textContent = '网络重连中…';
        }
      }
    });
    roomNet.send({ t: 'hello', from: myPid, name: myName });
  }

  function onNetMsg(m) {
    if (!m || typeof m !== 'object') return;
    if (m.from && m.from === myPid) return;
    // 自己的定向消息之外，仅跟踪房主存在
    if (m.to && m.to !== myPid) {
      if (mode === 'host' && m.host && m.host !== myPid) handleOtherHost(m.host, true, m.seats);
      else if (mode === 'pending' && (m.t === 'state' || m.t === 'lobby') && m.host) handleOtherHost(m.host, m.t === 'state' || !!m.started, m.seats);
      return;
    }
    if (m.t === 'lobby') {
      if (mode === 'host') { if (m.host && m.host !== myPid) handleOtherHost(m.host, !!m.started, m.seats); return; }
      if (mode === 'pending') {
        clearTimeout(pendingTimer); pendingTimer = null;
        becomeClient(m.host || m.from);
      }
      if (mode === 'client') {
        hostPid = m.host || m.from || hostPid;
        adoptSeats(m.seats);
        const meSeat = findSeatByPid(lastSeats, myPid);
        if (meSeat != null) {
          MY = meSeat; stopJoinLoop();
          roomModal.classList.add('open'); updateRoomModal();
        } else {
          ensureJoinLoop();
          if (!roomModal.classList.contains('open')) { roomModal.classList.add('open'); }
          updateRoomModal();
        }
      }
      return;
    }
    if (m.t === 'state') {
      if (m.to === myPid) {
        if (mode !== 'client') {
          clearTimeout(pendingTimer); pendingTimer = null;
          mode = 'client'; hostPid = m.host || m.from || '';
          humanInfo = {}; pidSeat = {}; stopJoinLoop();
        }
        if (m.v != null && m.v < lastStateV) return;
        lastStateV = m.v != null ? m.v : lastStateV + 1;
        hostPid = m.host || hostPid;
        adoptSeats(m.seats);
        MY = m.seat;
        seatNames[MY] = seatNames[MY] || myName;
        if (!seatNames[MY] || seatNames[MY] === '空位') seatNames[MY] = myName;
        entryModal.classList.remove('open');
        roomModal.classList.remove('open');
        btnRoomShow();
        entryBusy = false; $('btnEnterRoom').disabled = false;
        applyClientState(m.state);
        return;
      }
      if (m.host && m.host !== myPid && (mode === 'host' || mode === 'pending')) handleOtherHost(m.host, true, m.seats);
      return;
    }
    if (m.t === 'reject') {
      if (m.to === myPid) {
        cleanupRoom();
        mode = 'none'; game = null; MY = 0; btnRoomHide();
        entryModal.classList.add('open'); roomModal.classList.remove('open');
        entryBusy = false; $('btnEnterRoom').disabled = false;
        $('entryStatus').textContent = m.reason || '无法加入该房间';
      }
      return;
    }
    if (m.t === 'error') {
      if (m.to === myPid) {
        actionPending = false;
        toast(m.reason || '操作失败');
        if (game) renderControlPanel();
      }
      return;
    }
    if (m.t === 'hello' || m.t === 'join' || m.t === 'sync') {
      if (mode === 'host') handleJoin(m.from, m.name);
      return;
    }
    if (m.t === 'act') {
      if (mode === 'host') handleRemoteAct(m);
      return;
    }
  }

  function applyClientState(st) {
    if (!st) return;
    actionPending = false;
    const proxy = Object.create(E.Game.prototype);
    proxy.rng = Math.random; proxy.names = null; proxy.state = st; proxy.handNo = st.handNo;
    game = proxy;
    lastCountedHand = lastCountedHand; // stats 独立
    noteHandEnd(st);
    prepareHumanTurn();
    renderAll();
    if (st.phase === 'handEnd' && st.result) showResult(st.result);
    else resultModal.classList.remove('open');
    if (roomModal.classList.contains('open')) updateRoomModal();
  }

  function handleOtherHost(otherHost, otherStarted, seats) {
    if (!otherHost || otherHost === myPid) return;
    if (mode === 'pending') {
      clearTimeout(pendingTimer); pendingTimer = null;
      becomeClient(otherHost); adoptSeats(seats);
      return;
    }
    if (mode !== 'host') return;
    const myStarted = lobbyStarted;
    const otherCount = (seats || []).filter(s => s && s.human).length;
    const myCount = Object.keys(humanInfo).length;
    let lose = false;
    if (!myStarted && otherStarted) lose = true;
    else if (myStarted && !otherStarted) lose = false;
    else if (myStarted && otherStarted) lose = (otherHost < myPid);
    else lose = (otherCount > myCount) || (otherCount === myCount && otherHost < myPid);
    if (lose) {
      mode = 'client'; hostPid = otherHost; MY = -1;
      clearTimeout(pendingTimer); pendingTimer = null;
      humanInfo = {}; pidSeat = {};
      ensureJoinLoop();
      if (roomNet) roomNet.send({ t: 'join', from: myPid, name: myName });
      adoptSeats(seats);
      if (game) { game = null; }
      entryModal.classList.remove('open');
      roomModal.classList.add('open');
      updateRoomModal();
    } else if (!myStarted) {
      publishLobby();
    }
  }

  function handleJoin(pid, nm) {
    if (mode !== 'host' || !pid || pid === myPid) return;
    const name = cleanName(nm);
    if (lobbyStarted) {
      const seat = pidSeat[pid];
      if (seat !== undefined) sendStateToSeat(seat);
      else if (roomNet) roomNet.send({ t: 'reject', from: myPid, to: pid, reason: '对局已开始，请换房间或稍后再来' });
      return;
    }
    if (pidSeat[pid] !== undefined) { publishLobby(); return; }
    let free = -1;
    for (const p of [1, 2, 3]) if (!humanInfo[p]) { free = p; break; }
    if (free < 0) {
      if (roomNet) roomNet.send({ t: 'reject', from: myPid, to: pid, reason: '房间已满（4 人）' });
      return;
    }
    humanInfo[free] = { pid, name }; pidSeat[pid] = free; seatNames[free] = name;
    publishLobby();
    if (roomModal.classList.contains('open')) updateRoomModal();
  }

  function handleRemoteAct(m) {
    if (mode !== 'host') return;
    const seat = pidSeat[m.from];
    if (seat === undefined || m.seat !== seat) return;
    const kind = m.kind;
    const payload = {};
    if (kind === 'bid') payload.amount = m.amount === undefined ? null : m.amount;
    else if (kind === 'trump') payload.suit = m.suit === undefined ? null : m.suit;
    else if (kind === 'bury') payload.ids = m.ids || [];
    else if (kind === 'play') payload.ids = m.ids || [];
    else if (kind === 'next') { /* no payload */ }
    else return;
    const r = applyGameAction(seat, kind, payload);
    if (!r.ok) {
      if (roomNet) roomNet.send({ t: 'error', from: myPid, to: m.from, reason: r.reason || '操作失败' });
      return;
    }
    afterStateChange();
  }

  // ---------- 事件 ----------
  controlPanel.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled || !game) return;
    const act = btn.dataset.act;
    const s = game.state;
    if (act === 'pass') {
      if (mode === 'client') { dispatchAction('bid', { amount: null }); return; }
      const r = applyGameAction(MY, 'bid', { amount: null });
      if (!r.ok) return toast(r.reason);
      if (r.allPass) toast('四家都不叫，重新发牌');
      afterStateChange();
    } else if (act === 'bid-minus' || act === 'bid-plus') {
      const minBid = game.legalBidMin(MY);
      bidValue = Math.max(minBid, (bidValue || minBid) + (act === 'bid-plus' ? R.BID_STEP : -R.BID_STEP));
      renderControlPanel();
    } else if (act === 'bid-confirm') {
      if (mode === 'client') { dispatchAction('bid', { amount: bidValue }); return; }
      const r = applyGameAction(MY, 'bid', { amount: bidValue });
      if (!r.ok) return toast(r.reason);
      afterStateChange();
    } else if (act === 'trump') {
      const v = btn.dataset.trump;
      const suit = v === 'null' ? null : v;
      dispatchAction('trump', { suit });
    } else if (act === 'bury') {
      if (selected.size !== R.BOTTOM_SIZE) return toast('请选择 8 张牌埋底');
      const ids = [...selected];
      if (mode === 'client') { dispatchAction('bury', { ids }); selected.clear(); locked.clear(); updateHandClasses(); return; }
      const r = applyGameAction(MY, 'bury', { ids });
      if (!r.ok) return toast(r.reason);
      selected.clear(); locked.clear();
      afterStateChange();
    } else if (act === 'hint') {
      if (!isHumanPlayingTurn()) return;
      const ids = s.trick.plays.length === 0
        ? Bot.chooseLead(game, MY, Math.random)
        : Bot.botPlay(game, MY, Math.random);
      if (ids && ids.length) { selected = new Set(ids); updateSelection(); }
    } else if (act === 'clear') {
      if (isHumanBury()) selected.clear(); else selected = new Set(locked);
      updateSelection();
    } else if (act === 'play') {
      if (!isHumanPlayingTurn()) return;
      const ids = [...selected];
      if (mode === 'client') { dispatchAction('play', { ids }); selected.clear(); locked.clear(); updateHandClasses(); return; }
      const r = applyGameAction(MY, 'play', { ids });
      if (!r.ok) return toast(r.reason);
      selected.clear(); locked.clear();
      afterStateChange();
    }
  });

  // 滑动/点击选牌：按坐标从后往前找牌，避免选中抬起牌挡住下一张/无法二次点击取消
  function cardAtPoint(x, y) {
    const els = handEl.querySelectorAll('.card');
    for (let i = els.length - 1; i >= 0; i--) {
      const r = els[i].getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return els[i];
    }
    return null;
  }
  handWrap.addEventListener('pointerdown', (e) => {
    if (!isHumanInteractive()) return;
    const cardEl = cardAtPoint(e.clientX, e.clientY);
    if (!cardEl) return;
    const id = Number(cardEl.dataset.id);
    if (selected.has(id)) {
      if (locked.has(id)) return;
    } else if (!canSelect(id)) return;
    drag = { pointerId: e.pointerId, mode: selected.has(id) ? 'deselect' : 'select', visited: new Set([id]) };
    handWrap.classList.add('dragging');
    try { handWrap.setPointerCapture(e.pointerId); } catch (_) {}
    applyDragCard(id);
    e.preventDefault();
  });
  handWrap.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const cardEl = cardAtPoint(e.clientX, e.clientY);
    if (!cardEl) return;
    const id = Number(cardEl.dataset.id);
    if (drag.visited.has(id)) return;
    drag.visited.add(id);
    applyDragCard(id);
    e.preventDefault();
  });
  function endDrag(e) {
    if (drag && (!e || e.pointerId === drag.pointerId)) {
      drag = null;
      handWrap.classList.remove('dragging');
    }
  }
  handWrap.addEventListener('pointerup', endDrag);
  handWrap.addEventListener('pointercancel', endDrag);
  handWrap.addEventListener('lostpointercapture', endDrag);
  function applyDragCard(id) {
    if (!drag) return;
    if (drag.mode === 'deselect') {
      if (selected.has(id) && !locked.has(id)) { selected.delete(id); updateSelection(); }
    } else if (canSelect(id)) { selected.add(id); updateSelection(); }
  }

  // 弹窗事件
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => { const id = btn.dataset.close; $(id).classList.remove('open'); });
  });
  rulesModal.addEventListener('click', (e) => { if (e.target === rulesModal) rulesModal.classList.remove('open'); });
  roomModal.addEventListener('click', (e) => { if (e.target === roomModal && mode === 'client') roomModal.classList.remove('open'); });

  resultCard.addEventListener('click', (e) => {
    const btn = e.target.closest('#btnNextHand');
    if (!btn) return;
    resultModal.classList.remove('open');
    if (mode === 'client') { dispatchAction('next', {}); return; }
    if (!game) return;
    if (game.state.phase === 'handEnd') { game.nextHand(false); afterStateChange(); }
  });

  $('btnRules').addEventListener('click', () => rulesModal.classList.add('open'));
  $('btnNew').addEventListener('click', () => {
    if (mode === 'client') { toast('仅房主可以重开'); return; }
    if (mode === 'local' || (mode === 'host' && lobbyStarted)) {
      if (game && game.state.phase !== 'handEnd') {
        if (!window.confirm('确定重新开局？当前这局会作废。')) return;
      }
      startRealGame(true);
    } else if (mode === 'none') {
      entryModal.classList.add('open');
    }
  });

  $('btnSolo').addEventListener('click', () => { enterFullscreenLandscape(); startLocalGame(); });

  $('btnEnterRoom').addEventListener('click', () => {
    enterFullscreenLandscape();
    saveName();
    let code = String($('entryRoom').value || '').replace(/[^0-9A-Za-z]/g, '').slice(0, 6);
    if (!code) {
      code = String(Math.floor(1000 + Math.random() * 9000));
      $('entryRoom').value = code;
    }
    if (code.length < 4) {
      $('entryStatus').textContent = '房间号需 4-6 位数字或字母。';
      return;
    }
    enterRoom(code);
  });
  $('entryName').addEventListener('change', () => { saveName(); });

  $('btnRoom').addEventListener('click', () => {
    if (mode === 'host' || mode === 'client') { roomModal.classList.add('open'); updateRoomModal(); }
  });
  $('roomActions').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-room-act]');
    if (!btn) return;
    if (btn.dataset.roomAct === 'start') { enterFullscreenLandscape(); startHostGame(true); }
    else if (btn.dataset.roomAct === 'copy') {
      if (navigator.clipboard) navigator.clipboard.writeText(roomCode).then(() => toast('房间号已复制：' + roomCode)).catch(() => toast('房间号：' + roomCode));
      else toast('房间号：' + roomCode);
    }
  });
  $('btnLeaveRoom').addEventListener('click', () => leaveRoom());

  // ---------- 全屏 / 横屏 ----------
  let userExitedFs = false;
  let autoFsTried = false;
  function isFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function updateFullscreenBtn() {
    const b = $('btnFullscreen');
    if (b) b.textContent = isFullscreen() ? '退出全屏' : '全屏';
  }
  async function lockLandscape() {
    try {
      if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape');
    } catch (e) { /* 桌面/不支持横屏锁的浏览器忽略 */ }
  }
  function enterFullscreenLandscape() {
    if (isFullscreen()) { lockLandscape(); updateFullscreenBtn(); return; }
    const el = document.documentElement;
    try {
      let p = null;
      if (el.requestFullscreen) p = el.requestFullscreen({ navigationUI: 'hide' });
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      if (p && p.then) {
        p.then(() => { lockLandscape(); updateFullscreenBtn(); if (game) layoutHand(); }).catch(() => { updateFullscreenBtn(); });
      } else {
        setTimeout(() => { lockLandscape(); updateFullscreenBtn(); if (game) layoutHand(); }, 200);
      }
    } catch (e) { updateFullscreenBtn(); }
  }
  function exitFullscreenMode() {
    userExitedFs = true;
    try {
      const p = document.exitFullscreen ? document.exitFullscreen() : (document.webkitExitFullscreen && document.webkitExitFullscreen());
      if (p && p.catch) p.catch(() => {});
    } catch (e) {}
    setTimeout(updateFullscreenBtn, 120);
  }
  function toggleFullscreen() {
    if (isFullscreen()) exitFullscreenMode();
    else { userExitedFs = false; enterFullscreenLandscape(); }
  }
  document.addEventListener('fullscreenchange', () => {
    updateFullscreenBtn();
    if (isFullscreen()) lockLandscape();
    if (game) layoutHand();
  });
  document.addEventListener('webkitfullscreenchange', updateFullscreenBtn);
  // 首次触摸/点击自动尝试进入全屏（需用户手势，浏览器才允许）
  document.addEventListener('pointerdown', () => {
    if (!autoFsTried && !isFullscreen() && !userExitedFs) {
      autoFsTried = true;
      enterFullscreenLandscape();
    }
  }, { capture: true, passive: true });
  $('btnFullscreen').addEventListener('click', toggleFullscreen);
  $('btnRotateFs').addEventListener('click', () => { userExitedFs = false; enterFullscreenLandscape(); });
  updateFullscreenBtn();
  // 普通窗口尺寸变化时重算手牌堆叠
  window.addEventListener('resize', () => { if (game) layoutHand(); });

  // ---------- 启动 ----------
  (function init() {
    $('entryName').value = myName;
    const qRoom = PARAMS.get('room');
    if (qRoom) $('entryRoom').value = qRoom.replace(/[^0-9A-Za-z]/g, '').slice(0, 6);
    entryModal.classList.add('open');
    roomModal.classList.remove('open');
  })();

  // 调试/自动化钩子
  window.__SNY = {
    get game() { return game; },
    get selected() { return [...selected]; },
    get selectable() { return [...selectable]; },
    get mode() { return mode; },
    get mySeat() { return MY; },
    get room() { return roomCode; },
    get pid() { return myPid; },
    get net() { return roomNet; },
    get seats() { return seatNames.slice(); },
    get fullscreen() { return isFullscreen(); },
    toggleFullscreen, enterFullscreenLandscape,
    Bot, E, B, D, C,
    forceRender: renderAll
  };
})();
