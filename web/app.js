/* 三拿一 · 前端控制（1 人类 + 3 Bot） */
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

  const $ = (id) => document.getElementById(id);
  const handEl = $('hand');
  const handWrap = $('handWrap');
  const controlPanel = $('controlPanel');
  const resultModal = $('resultModal');
  const rulesModal = $('rulesModal');
  const resultCard = $('resultCard');

  let game = null;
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

  function playerName(p) { return p === 0 ? '你' : '机器人' + p; }
  function suitText(suit) { return suit === null ? '无主' : C.SUIT_NAMES[suit]; }

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }

  function cardFaceHTML(c) {
    const isJoker = c.suit === 'J';
    let rankText = c.rank;
    if (c.rank === C.JOKER_BIG) rankText = '大';
    else if (c.rank === C.JOKER_SMALL) rankText = '小';
    const suitSym = isJoker ? '王' : C.SUIT_NAMES[c.suit];
    const tenCls = c.rank === '10' ? ' ten' : '';
    return `<span class="corner"><span class="rank${tenCls}">${rankText}</span><span class="suit">${suitSym}</span></span>` +
      `<span class="center-suit">${isJoker ? '王' : C.SUIT_NAMES[c.suit]}</span>`;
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

  function cardHTML(c, trumpSuit) {
    return `<div class="card ${cardClass(c, trumpSuit)}" data-id="${c.id}">${cardFaceHTML(c)}</div>`;
  }

  function miniCardsHTML(cards, trumpSuit) {
    if (!cards || !cards.length) return '';
    return `<div class="mini-cards">${cards.map(c => cardHTML(c, trumpSuit)).join('')}</div>`;
  }

  function isHumanPlayingTurn() {
    const s = game.state;
    return s.phase === 'playing' && s.trick && s.trick.turn === 0;
  }
  function isHumanBury() {
    const s = game.state;
    return s.phase === 'bury' && s.dealer === 0;
  }
  function isHumanInteractive() { return isHumanPlayingTurn() || isHumanBury(); }

  // ---------- 状态准备 ----------
  function prepareHumanTurn() {
    const s = game.state;
    selected = new Set();
    locked = new Set();
    drag = null;
    bidValue = null;
    turnInfo = null;
    selectable = new Set();
    if (s.phase === 'bidding') {
      if (s.bid.turn === 0) bidValue = game.legalBidMin(0);
    } else if (s.phase === 'bury' && s.dealer === 0) {
      selectable = new Set(s.hands[0].map(c => c.id));
    } else if (s.phase === 'playing' && s.trick && s.trick.turn === 0) {
      turnInfo = game.getTurnInfo(0, []);
      selected = new Set(turnInfo.forcedIds);
      locked = new Set(turnInfo.forcedIds);
      selectable = new Set(turnInfo.selectableIds);
    }
  }

  function refreshSelectable() {
    const s = game.state;
    if (isHumanPlayingTurn()) {
      turnInfo = game.getTurnInfo(0, [...selected]);
      selectable = new Set(turnInfo.selectableIds);
    } else if (isHumanBury()) {
      if (selected.size >= R.BOTTOM_SIZE) selectable = new Set();
      else selectable = new Set(s.hands[0].filter(c => !selected.has(c.id)).map(c => c.id));
    } else {
      selectable = new Set();
    }
  }

  function canSelect(id) {
    const s = game.state;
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
    const cardW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-w')) || 48;
    let step = 0;
    if (n > 1) step = Math.min(26, Math.max(8, (wrapW - cardW) / (n - 1)));
    handEl.style.setProperty('--step', step + 'px');
  }

  function renderHand() {
    const s = game.state;
    const sorted = E.sortHand(s.hands[0], s.trumpSuit);
    handCards = sorted;
    handEl.innerHTML = sorted.map(c => cardHTML(c, s.trumpSuit)).join('');
    layoutHand();
    updateHandClasses();
  }

  function renderMeta() {
    const s = game.state;
    $('handNo').textContent = `第 ${s.handNo} 局 · 你 ${stats.humanWins} 胜`;
    const tb = $('trumpBadge');
    if (s.trumpSuit === undefined) tb.textContent = '主牌 —';
    else if (s.trumpSuit === null) tb.textContent = '无主';
    else tb.textContent = `主 ${C.SUIT_NAMES[s.trumpSuit]}（中心5 ${C.SUIT_NAMES[s.trumpSuit]}5）`;
    tb.classList.toggle('gold', s.trumpSuit !== undefined);

    const bb = $('bidBadge');
    if (s.call != null) bb.textContent = `庄家 ${playerName(s.dealer)} · 叫 ${s.call}`;
    else if (s.phase === 'bidding' && s.bid.currentHigh != null) bb.textContent = `当前最高 ${s.bid.currentHigh}`;
    else bb.textContent = '叫分 —';

    $('targetBadge').textContent = s.call != null ? `过关线 ${R.TAKE_BASE - s.call}` : '过关线 —';
    $('scoreBadge').textContent = s.call != null
      ? `闲家分 ${s.farmerScore} / ${R.TAKE_BASE - s.call}`
      : `闲家分 ${s.farmerScore}`;

    const role = $('myRole');
    role.className = 'role-badge';
    if (s.dealer == null) { role.textContent = ''; role.style.display = 'none'; }
    else {
      role.style.display = 'inline-block';
      role.textContent = s.dealer === 0 ? '庄家' : '闲家';
      role.classList.add(s.dealer === 0 ? 'dealer' : 'farmer');
    }
    $('myMobility').textContent = `机动主 ${B.mobilityTrumpCount(s.hands[0])} 个`;
    $('myWinStat').textContent = `胜场 ${stats.humanWins}/${stats.hands}`;
  }

  function renderSeats() {
    const s = game.state;
    const activeTurn = game.getTurn();
    for (const p of [1, 2, 3]) {
      const el = $('seat' + p);
      const posLabel = p === 1 ? '左家' : p === 2 ? '对家' : '右家';
      const roleHTML = s.dealer == null
        ? ''
        : `<div class="seat-role ${p === s.dealer ? 'dealer' : 'farmer'}">${p === s.dealer ? '庄家' : '闲家'}</div>`;
      let bidText = '';
      if (s.phase === 'bidding') {
        const act = s.bid.actions.find(a => a.player === p);
        if (act) bidText = act.amount === null ? '不叫' : `叫 ${act.amount}`;
        else if (s.bid.turn === p) bidText = '叫分中…';
      } else if (s.phase === 'trump' && s.dealer === p) bidText = '定主中…';
      else if (s.phase === 'bury' && s.dealer === p) bidText = '埋底中…';
      const count = s.hands[p].length;
      const backs = '<i></i>'.repeat(Math.min(5, Math.max(1, Math.ceil(count / 5))));
      el.classList.toggle('active', activeTurn === p);
      el.innerHTML =
        `<div class="seat-name">${playerName(p)}</div>` +
        `<div style="font-size:9px;color:rgba(244,241,230,.45)">${posLabel}</div>` +
        roleHTML +
        `<div class="seat-backs">${backs}</div>` +
        `<div class="seat-count">剩余 ${count} 张</div>` +
        `<div class="seat-bid">${bidText}</div>`;
    }
  }

  function renderTrick() {
    const s = game.state;
    for (const p of [0, 1, 2, 3]) $('play' + p).innerHTML = '';
    if (s.phase === 'playing' && s.trick) {
      for (const play of s.trick.plays) {
        const slot = $('play' + play.player);
        slot.innerHTML = `<span class="play-label">${play.label || ''}</span>` +
          miniCardsHTML(play.cards, s.trumpSuit);
      }
    }
    const ci = $('centerInfo');
    if (s.phase === 'bidding') {
      ci.textContent = s.bid.currentHigh == null
        ? `叫分中 · 尚无人叫分 · 轮到 ${playerName(s.bid.turn)}`
        : `叫分中 · 当前最高 ${s.bid.currentHigh} · 轮到 ${playerName(s.bid.turn)}`;
    } else if (s.phase === 'trump') {
      ci.textContent = `庄家 ${playerName(s.dealer)} 正在定主…`;
    } else if (s.phase === 'bury') {
      ci.textContent = `庄家 ${playerName(s.dealer)} 正在埋底…`;
    } else if (s.phase === 'playing' && s.trick) {
      if (s.trick.plays.length === 0) ci.textContent = `第 ${s.tricksPlayed + 1} 圈 · 轮到 ${playerName(s.trick.turn)} 出牌`;
      else ci.textContent = `第 ${s.tricksPlayed + 1} 圈 · 已出 ${s.trick.plays.length}/4 · 轮到 ${playerName(s.trick.turn)}`;
    } else if (s.phase === 'handEnd') {
      ci.textContent = '本局结束';
    }
    $('eventLine').textContent = s.lastEvent || '';
  }

  function renderControlPanel() {
    const s = game.state;
    const hand = s.hands[0];

    if (s.phase === 'bidding') {
      if (s.bid.turn !== 0) {
        controlPanel.innerHTML = `<div class="wait-line">等待 ${playerName(s.bid.turn)} 叫分…</div>`;
        return;
      }
      const minBid = game.legalBidMin(0);
      if (bidValue == null || bidValue < minBid) bidValue = minBid;
      const m = B.mobilityTrumpCount(hand);
      const cur = s.bid.currentHigh;
      controlPanel.innerHTML =
        `<div class="bid-info">轮到你叫分 · 机动主 <b>${m}</b> 个 · 个人最低 <b>${minBid}</b>` +
        (cur != null ? ` · 当前最高 <b>${cur}</b>` : '') + `<br>` +
        (m <= 4 ? '机动主只保下限，没有机动主也可以叫 85 抬轿子' : '每次叫分至少 +5 分') +
        `</div>` +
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
      if (s.dealer !== 0) {
        controlPanel.innerHTML = `<div class="wait-line">等待庄家 ${playerName(s.dealer)} 定主…</div>`;
        return;
      }
      const suitBtns = C.SUITS.map(su =>
        `<button class="suit-btn ${su === 'H' || su === 'D' ? 'red' : ''}" data-act="trump" data-trump="${su}">` +
        `${C.SUIT_NAMES[su]} ${({ S: '黑桃', H: '红桃', D: '方块', C: '梅花' })[su]}<span class="sub">中心5 ${C.SUIT_NAMES[su]}5</span></button>`
      ).join('');
      controlPanel.innerHTML =
        `<div class="bid-info">你是庄家（叫 <b>${s.call}</b> 分），已拿 8 张底牌（共 33 张），请选择主牌花色</div>` +
        `<div class="suit-row">${suitBtns}<button class="suit-btn" data-act="trump" data-trump="null">无主<span class="sub">只有机动主</span></button></div>`;
      return;
    }

    if (s.phase === 'bury') {
      if (s.dealer !== 0) {
        controlPanel.innerHTML = `<div class="wait-line">等待庄家 ${playerName(s.dealer)} 埋底…</div>`;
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
      if (s.trick.turn !== 0) {
        controlPanel.innerHTML = `<div class="wait-line">等待 ${playerName(s.trick.turn)} 出牌…</div>`;
        return;
      }
      const info = turnInfo || game.getTurnInfo(0, [...selected]);
      const k = info.mode === 'lead' ? null : info.k;
      const vr = game.validateSelection(0, [...selected]);
      let status = '';
      if (selected.size > 0) {
        status = vr.ok ? ` · <b>${vr.label}</b>` : ` · <span class="bad">${vr.reason}</span>`;
      } else if (info.mode === 'follow') {
        status = ` · 需要出 ${k} 张（${info.lead ? info.lead.label : ''}）`;
      }
      const canPlay = info.mode === 'lead'
        ? (selected.size > 0 && vr.ok)
        : (selected.size === info.k && vr.ok);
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
    renderMeta();
    renderSeats();
    renderTrick();
    renderHand();
    renderControlPanel();
  }

  // ---------- 弹窗 ----------
  function showResult(res) {
    const humanIsDealer = res.dealer === 0;
    const humanWon = res.farmersWin ? !humanIsDealer : humanIsDealer;
    const titleCls = res.farmersWin ? 'farmer' : 'dealer';
    const title = res.farmersWin ? '闲家拿下！' : '庄家守成！';
    const trickPoints = res.farmerScore - (res.koudi ? res.koudi.score : 0);
    const koudiHTML = res.koudi
      ? `底牌分 ${res.koudi.bottomPoints} × 2 = <b>${res.koudi.score}</b>`
      : '庄家赢最后一圈，未剿底';
    resultCard.innerHTML =
      `<div class="result-title ${titleCls}">${title}</div>` +
      `<div class="result-sub">你是${humanIsDealer ? '庄家' : '闲家'} · ${humanWon ? '本局胜' : '本局负'} · 主 ${suitText(res.trumpSuit)}</div>` +
      `<div class="result-rows">` +
        `<div class="row"><span>庄家</span><b>${playerName(res.dealer)} · 叫 ${res.call} 分</b></div>` +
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

  // ---------- Bot 调度 ----------
  function scheduleBots() {
    clearTimeout(botTimer);
    const s = game.state;
    if (s.phase === 'bidding') {
      const p = s.bid.turn;
      if (p !== 0) {
        botTimer = setTimeout(() => {
          if (game.state !== s || s.phase !== 'bidding' || s.bid.turn !== p) return;
          const amt = Bot.botBid(game, p, Math.random);
          const r = game.bid(p, amt);
          if (!r.ok) { console.error('bot bid fail', r); }
          afterStateChange();
        }, 650 * DELAY);
      }
    } else if (s.phase === 'trump') {
      const p = s.dealer;
      if (p !== 0) {
        botTimer = setTimeout(() => {
          if (game.state !== s || s.phase !== 'trump' || s.dealer !== p) return;
          const tt = Bot.chooseTrumpAndBury(game, p, Math.random);
          const r = game.chooseTrump(p, tt.trumpSuit);
          if (!r.ok) console.error(r);
          // 短暂展示定主结果再埋底
          prepareHumanTurn();
          renderAll();
          botTimer = setTimeout(() => {
            const r2 = game.bury(p, tt.buryIds);
            if (!r2.ok) console.error(r2);
            afterStateChange();
          }, 500 * DELAY);
        }, 650 * DELAY);
      }
    } else if (s.phase === 'playing') {
      const p = s.trick.turn;
      if (p !== 0) {
        botTimer = setTimeout(() => {
          if (game.state !== s || s.phase !== 'playing' || s.trick.turn !== p) return;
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
    const s = game.state;
    if (s.phase === 'handEnd') {
      if (lastCountedHand !== s.handNo) {
        lastCountedHand = s.handNo;
        stats.hands++;
        const humanIsDealer = s.result.dealer === 0;
        const humanWon = s.result.farmersWin ? !humanIsDealer : humanIsDealer;
        if (humanWon) stats.humanWins++;
      }
      prepareHumanTurn();
      renderAll();
      showResult(s.result);
      return;
    }
    prepareHumanTurn();
    renderAll();
    scheduleBots();
  }

  // ---------- 事件 ----------
  controlPanel.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    const act = btn.dataset.act;
    const s = game.state;
    if (act === 'pass') {
      const r = game.bid(0, null);
      if (!r.ok) return toast(r.reason);
      if (r.allPass) toast('四家都不叫，重新发牌');
      afterStateChange();
    } else if (act === 'bid-minus' || act === 'bid-plus') {
      const minBid = game.legalBidMin(0);
      bidValue = Math.max(minBid, (bidValue || minBid) + (act === 'bid-plus' ? R.BID_STEP : -R.BID_STEP));
      renderControlPanel();
    } else if (act === 'bid-confirm') {
      const r = game.bid(0, bidValue);
      if (!r.ok) return toast(r.reason);
      afterStateChange();
    } else if (act === 'trump') {
      const v = btn.dataset.trump;
      const suit = v === 'null' ? null : v;
      const r = game.chooseTrump(0, suit);
      if (!r.ok) return toast(r.reason);
      afterStateChange();
    } else if (act === 'bury') {
      if (selected.size !== R.BOTTOM_SIZE) return toast('请选择 8 张牌埋底');
      const r = game.bury(0, [...selected]);
      if (!r.ok) return toast(r.reason);
      selected.clear(); locked.clear();
      afterStateChange();
    } else if (act === 'hint') {
      if (!isHumanPlayingTurn()) return;
      const ids = s.trick.plays.length === 0
        ? Bot.chooseLead(game, 0, Math.random)
        : Bot.botPlay(game, 0, Math.random);
      if (ids && ids.length) {
        selected = new Set(ids);
        updateSelection();
      }
    } else if (act === 'clear') {
      if (isHumanBury()) selected.clear();
      else selected = new Set(locked);
      updateSelection();
    } else if (act === 'play') {
      if (!isHumanPlayingTurn()) return;
      const r = game.play(0, [...selected]);
      if (!r.ok) return toast(r.reason);
      selected.clear(); locked.clear();
      afterStateChange();
    }
  });

  // 滑动/点击选牌
  handWrap.addEventListener('pointerdown', (e) => {
    if (!isHumanInteractive()) return;
    const cardEl = e.target.closest('.card');
    if (!cardEl) return;
    const id = Number(cardEl.dataset.id);
    if (selected.has(id)) {
      if (locked.has(id)) return;
    } else if (!canSelect(id)) {
      return;
    }
    drag = { pointerId: e.pointerId, mode: selected.has(id) ? 'deselect' : 'select', visited: new Set([id]) };
    handWrap.classList.add('dragging');
    try { handWrap.setPointerCapture(e.pointerId); } catch (_) {}
    applyDragCard(id);
    e.preventDefault();
  });

  handWrap.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const cardEl = el && el.closest ? el.closest('.card') : null;
    if (!cardEl || !handWrap.contains(cardEl)) return;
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
      if (selected.has(id) && !locked.has(id)) {
        selected.delete(id);
        updateSelection();
      }
    } else {
      if (canSelect(id)) {
        selected.add(id);
        updateSelection();
      }
    }
  }

  // 弹窗事件
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.close;
      $(id).classList.remove('open');
    });
  });
  rulesModal.addEventListener('click', (e) => { if (e.target === rulesModal) rulesModal.classList.remove('open'); });

  resultCard.addEventListener('click', (e) => {
    const btn = e.target.closest('#btnNextHand');
    if (!btn) return;
    resultModal.classList.remove('open');
    game.nextHand(false);
    afterStateChange();
  });

  $('btnRules').addEventListener('click', () => rulesModal.classList.add('open'));
  $('btnNew').addEventListener('click', () => {
    if (game && game.state.phase !== 'handEnd') {
      if (!window.confirm('确定重新开局？当前这局会作废。')) return;
    }
    startGame(true);
  });

  window.addEventListener('resize', () => { if (game) layoutHand(); });

  // ---------- 启动 ----------
  function startGame(resetStats) {
    clearTimeout(botTimer);
    if (resetStats) {
      stats = { hands: 0, humanWins: 0 };
      lastCountedHand = 0;
    }
    game = new E.Game({ rng: Math.random });
    selected.clear(); locked.clear(); selectable.clear(); turnInfo = null;
    bidValue = null; drag = null;
    resultModal.classList.remove('open');
    afterStateChange();
  }

  // 调试/自动化钩子
  window.__SNY = {
    get game() { return game; },
    get selected() { return [...selected]; },
    get selectable() { return [...selectable]; },
    Bot, E, B, D, C,
    forceRender: renderAll
  };

  startGame(true);
})();
