const socket = io();
const $ = id => document.getElementById(id);

let state = null;
let myId = null;
let tradeMode = "bank";
let activeDevUI = null;
let activeLogCategory = "all";
let autoJoinAttempted = false;
let isMuted = localStorage.getItem("catan_muted") === "true";

let prevTracker = {
  turn: null,
  lastRoll: null,
  phase: null,
  pieceCount: 0,
  robberHexId: null
};

// Web Audio API 効果音ジェネレーター（ミュート対応）
let audioCtx = null;
function playTone(freq, type, duration, delay = 0, gainVal = 0.12) {
  if (isMuted) return;
  try {
    if (!audioCtx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      audioCtx = new AudioContext();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime + delay);

    gain.gain.setValueAtTime(gainVal, audioCtx.currentTime + delay);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + delay + duration);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(audioCtx.currentTime + delay);
    osc.stop(audioCtx.currentTime + delay + duration);
  } catch (e) {}
}

const sfx = {
  dice: () => {
    playTone(320, "triangle", 0.06, 0.00, 0.10);
    playTone(460, "triangle", 0.06, 0.06, 0.10);
    playTone(380, "triangle", 0.06, 0.12, 0.10);
    playTone(580, "sine", 0.14, 0.18, 0.14);
  },
  seven: () => {
    playTone(220, "sawtooth", 0.18, 0.00, 0.12);
    playTone(165, "sawtooth", 0.28, 0.18, 0.14);
  },
  build: () => {
    playTone(330, "triangle", 0.08, 0.00, 0.15);
    playTone(523, "sine", 0.14, 0.06, 0.15);
  },
  myTurn: () => {
    playTone(587, "sine", 0.10, 0.00, 0.10);
    playTone(880, "sine", 0.18, 0.09, 0.10);
  },
  win: () => {
    playTone(523, "triangle", 0.14, 0.00, 0.15);
    playTone(659, "triangle", 0.14, 0.14, 0.15);
    playTone(784, "triangle", 0.14, 0.28, 0.15);
    playTone(1046, "triangle", 0.40, 0.42, 0.18);
  }
};

function updateMuteButton() {
  const btn = $("muteBtn");
  if (!btn) return;
  btn.textContent = isMuted ? "🔇 消音中" : "🔊 音ON";
  btn.classList.toggle("muted", isMuted);
}
updateMuteButton();

if ($("muteBtn")) {
  $("muteBtn").onclick = () => {
    isMuted = !isMuted;
    localStorage.setItem("catan_muted", String(isMuted));
    updateMuteButton();
    if (!isMuted) sfx.myTurn();
  };
}

const PROBABILITY_DOTS = {
  2: 1, 12: 1,
  3: 2, 11: 2,
  4: 3, 10: 3,
  5: 4, 9: 4,
  6: 5, 8: 5
};

const PROBABILITY_PERCENT = {
  2: "2.8%", 12: "2.8%",
  3: "5.6%", 11: "5.6%",
  4: "8.3%", 10: "8.3%",
  5: "11.1%", 9: "11.1%",
  6: "13.9%", 8: "13.9%",
  7: "16.7%"
};

const MAX_SETTLEMENTS = 5;
const MAX_CITIES = 4;
const MAX_ROADS = 15;

const RESOURCES = ["wood", "brick", "wheat", "sheep", "ore"];

const resourceNames = {
  wood: "🌲 木材",
  brick: "🧱 レンガ",
  wheat: "🌾 小麦",
  sheep: "🐑 羊毛",
  ore: "⛏️ 鉱石"
};

const icons = {
  wood: "🌲",
  brick: "🧱",
  wheat: "🌾",
  sheep: "🐑",
  ore: "⛏️",
  desert: "🏜️"
};

const devCardNames = {
  knight: "⚔️ 騎士",
  road_building: "🛣️ 街道建設",
  year_of_plenty: "🎁 発見",
  monopoly: "💰 独占",
  victory_point: "👑 勝利点(+1)"
};

const LOG_CAT_LABELS = {
  dice: "🎲ダイス",
  trade: "🤝交換",
  build: "🏗️建設",
  robber: "♟️盗賊",
  dev: "🃏発展",
  system: "📢進行"
};

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}

function formatBundleText(bundle) {
  const parts = [];
  for (const r of RESOURCES) {
    const n = Number(bundle?.[r]) || 0;
    if (n > 0) parts.push(`${icons[r]}${n}`);
  }
  return parts.length > 0 ? parts.join(" ") : "0枚（なし）";
}

function checkInviteUrlOnLoad() {
  const params = new URLSearchParams(window.location.search);
  const inviteCode = (params.get("room") || "").trim().toUpperCase();
  const savedName = localStorage.getItem("catan_player_name") || "Player";
  if ($("playerName") && savedName) $("playerName").value = savedName;

  if (inviteCode && inviteCode.length === 5 && $("roomCodeInput")) {
    $("roomCodeInput").value = inviteCode;
    if (!autoJoinAttempted) {
      autoJoinAttempted = true;
      socket.emit("joinRoom", { name: savedName, code: inviteCode });
    }
  }
}

socket.on("connect", () => {
  myId = socket.id;
  checkInviteUrlOnLoad();
});

socket.on("joined", data => {
  state = data;
  $("lobby").hidden = true;
  $("game").hidden = false;

  const url = new URL(window.location.href);
  url.searchParams.set("room", data.code);
  window.history.replaceState({}, "", url.toString());

  render();
});

socket.on("update", data => {
  const totalPieces =
    Object.keys(data.settlements || {}).length +
    Object.keys(data.cities || {}).length +
    Object.keys(data.roads || {}).length;

  const currentRobberHex = (data.board || []).find(h => h.robber)?.id ?? null;

  if (data.started) {
    if (data.phase === "gameover" && prevTracker.phase !== "gameover") {
      sfx.win();
    } else if (data.lastRoll !== null && data.lastRoll !== prevTracker.lastRoll) {
      if (data.lastRoll === 7) sfx.seven();
      else sfx.dice();
    } else if (
      prevTracker.robberHexId !== null &&
      currentRobberHex !== null &&
      currentRobberHex !== prevTracker.robberHexId
    ) {
      sfx.seven();
    } else if (totalPieces > prevTracker.pieceCount) {
      sfx.build();
    } else if (
      data.turn !== prevTracker.turn &&
      data.players[data.turn]?.id === myId &&
      data.phase === "main"
    ) {
      sfx.myTurn();
    }
  }

  prevTracker = {
    turn: data.turn,
    lastRoll: data.lastRoll,
    phase: data.phase,
    pieceCount: totalPieces,
    robberHexId: currentRobberHex
  };

  state = data;
  $("error").textContent = "";
  render();
});

socket.on("errorMessage", message => {
  $("error").textContent = message;
  $("gameMessage").textContent = message;
});

function getMyTradeRate(giveResource) {
  if (!state || !myId) return 4;
  let rate = 4;
  for (const harbor of state.harbors || []) {
    const hasHarbor = harbor.vertices.some(vId => state.settlements[vId] === myId);
    if (!hasHarbor) continue;
    if (harbor.type === "3:1" && rate > 3) rate = 3;
    else if (harbor.type === giveResource) rate = 2;
  }
  return rate;
}

function computeHighlightSets(me, isMyTurn, mySettlementCount, myCityCount, myRoadCount) {
  const buildableVertices = new Set();
  const upgradableVertices = new Set();
  const buildableEdges = new Set();

  if (!state || !me || !isMyTurn) {
    return { buildableVertices, upgradableVertices, buildableEdges };
  }

  const settlements = state.settlements || {};
  const cities = state.cities || {};
  const roads = state.roads || {};
  const edges = state.edges || [];

  const canPlaceSettlementAt = (vId, ignoreRoad) => {
    if (settlements[vId]) return false;
    for (const e of edges) {
      if (e.from === vId && settlements[e.to]) return false;
      if (e.to === vId && settlements[e.from]) return false;
    }
    if (ignoreRoad) return true;
    return edges.some(e => (e.from === vId || e.to === vId) && roads[e.id] === myId);
  };

  const canPlaceRoadAt = (edge, mustVertex = null) => {
    if (roads[edge.id]) return false;
    if (mustVertex !== null) {
      return edge.from === mustVertex || edge.to === mustVertex;
    }
    if (settlements[edge.from] === myId || settlements[edge.to] === myId) return true;
    return [edge.from, edge.to].some(vId => {
      const occupant = settlements[vId];
      if (occupant && occupant !== myId) return false;
      return edges.some(other =>
        other.id !== edge.id &&
        roads[other.id] === myId &&
        (other.from === vId || other.to === vId)
      );
    });
  };

  if (state.phase === "setup") {
    if (state.setupSubStep === "settlement") {
      for (let vId = 0; vId < 54; vId++) {
        if (canPlaceSettlementAt(vId, true)) buildableVertices.add(vId);
      }
    } else if (state.setupSubStep === "road") {
      edges.forEach(e => {
        if (canPlaceRoadAt(e, state.lastSetupVertex)) buildableEdges.add(e.id);
      });
    }
    return { buildableVertices, upgradableVertices, buildableEdges };
  }

  if (state.phase === "free_roads" && myRoadCount < MAX_ROADS) {
    edges.forEach(e => {
      if (canPlaceRoadAt(e, null)) buildableEdges.add(e.id);
    });
    return { buildableVertices, upgradableVertices, buildableEdges };
  }

  if (state.phase === "main" && state.lastRoll !== null) {
    const r = me.resources;
    if (mySettlementCount < MAX_SETTLEMENTS && r.wood >= 1 && r.brick >= 1 && r.wheat >= 1 && r.sheep >= 1) {
      for (let vId = 0; vId < 54; vId++) {
        if (canPlaceSettlementAt(vId, false)) buildableVertices.add(vId);
      }
    }
    if (myCityCount < MAX_CITIES && r.wheat >= 2 && r.ore >= 3) {
      for (let vId = 0; vId < 54; vId++) {
        if (settlements[vId] === myId && !cities[vId]) upgradableVertices.add(vId);
      }
    }
    if (myRoadCount < MAX_ROADS && r.wood >= 1 && r.brick >= 1) {
      edges.forEach(e => {
        if (canPlaceRoadAt(e, null)) buildableEdges.add(e.id);
      });
    }
  }

  return { buildableVertices, upgradableVertices, buildableEdges };
}

function renderDiceStats() {
  const box = $("diceStatsBox");
  if (!box) return;

  if (!state || !state.started) {
    box.hidden = true;
    return;
  }

  box.hidden = false;
  const history = state.rollHistory || {};
  const nums = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const totalRolls = nums.reduce((sum, n) => sum + (history[n] || 0), 0);
  const maxCount = Math.max(1, ...nums.map(n => history[n] || 0));

  const colsHtml = nums.map(n => {
    const count = history[n] || 0;
    const heightPct = totalRolls === 0 ? 4 : Math.max(4, Math.round((count / maxCount) * 100));
    const isHot = n === 6 || n === 8;
    const isSeven = n === 7;
    const actualPct = totalRolls > 0 ? Math.round((count / totalRolls) * 100) + "%" : "-";

    return `
      <div class="diceCol" title="出目 ${n}：${count}回（実績 ${actualPct} ／ 理論確率 ${PROBABILITY_PERCENT[n]}）">
        <div class="diceBarWrap">
          <span class="diceCountLabel">${count > 0 ? count : ""}</span>
          <div class="diceBar ${isHot ? "hot" : isSeven ? "seven" : ""}" style="height:${heightPct}%"></div>
        </div>
        <span class="diceNumLabel ${isHot ? "hot" : ""}">${n}</span>
        <span class="diceProbLabel">${PROBABILITY_PERCENT[n]}</span>
      </div>
    `;
  }).join("");

  box.innerHTML = `
    <div class="diceStatsHeader">
      <span>📊 出目統計（合計 ${totalRolls}回）</span>
      <span style="font-weight:normal; color:#666;">下段：理論確率</span>
    </div>
    <div class="diceChart">${colsHtml}</div>
  `;
}

function renderLogsAndSummaries() {
  const logsEl = $("logs");
  const tradeSummaryEl = $("tradeSummaryBox");
  if (!logsEl) return;

  const rawLogs = (state.logs || []).map(item =>
    typeof item === "string"
      ? { category: "system", time: "", text: item }
      : item
  );

  // 交換カテゴリの直近履歴サマリー可視化
  if (tradeSummaryEl) {
    const tradeLogs = rawLogs.filter(l => l.category === "trade");
    if (tradeLogs.length > 0 && (activeLogCategory === "trade" || activeLogCategory === "all")) {
      const recentTrades = tradeLogs.slice(0, 3).map(l =>
        `<div class="tradeSummaryItem">${escapeHTML(l.text)}</div>`
      ).join("");
      tradeSummaryEl.hidden = false;
      tradeSummaryEl.innerHTML = `
        <div class="tradeSummaryTitle">🤝 直近の資源交換（全${tradeLogs.length}件）</div>
        ${recentTrades}
      `;
    } else {
      tradeSummaryEl.hidden = true;
    }
  }

  document.querySelectorAll(".logCatBtn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.cat === activeLogCategory);
  });

  const filtered = activeLogCategory === "all"
    ? rawLogs
    : rawLogs.filter(l => l.category === activeLogCategory);

  if (filtered.length === 0) {
    logsEl.innerHTML = `<div style="color:#777; padding:6px;">該当カテゴリのログはまだありません</div>`;
    return;
  }

  logsEl.innerHTML = filtered.map(item => {
    const cat = item.category || "system";
    const badgeLabel = LOG_CAT_LABELS[cat] || "📢進行";
    return `
      <div class="logRow">
        <span class="logCatBadge cat-${cat}">${badgeLabel}</span>
        ${item.time ? `<span class="logTime">${escapeHTML(item.time)}</span>` : ""}
        <span class="logText">${escapeHTML(item.text)}</span>
      </div>
    `;
  }).join("");
}

function render() {
  if (!state) return;

  const me = state.players.find(p => p.id === myId);
  const current = state.players[state.turn];

  const isMyTurn = current?.id === myId;
  const isHost = state.host === myId;
  const isSetup = state.phase === "setup";
  const isFreeRoads = state.phase === "free_roads";
  const isDiscard = state.phase === "robber_discard";
  const isRobber = state.phase === "robber";
  const isSteal = state.phase === "robber_steal";
  const isGameOver = state.phase === "gameover";

  const myDiscardRequired = (state.discardPending || {})[myId] || 0;
  const offer = state.tradeOffer || null;

  $("roomCode").textContent = state.code;
  $("hostControls").hidden = !isHost || state.started;

  // ゲーム開始前限定の順番決めダイス結果バナー
  const orderBanner = $("orderDiceBanner");
  if (orderBanner) {
    const results = state.orderDiceResults || [];
    if (!state.started && results.length > 0) {
      orderBanner.hidden = false;
      orderBanner.innerHTML = `
        <strong>🎲 手番順ダイス結果（開始前決定）：</strong>
        ${results.map(r => `<span class="orderChip">${r.rank}番: ${escapeHTML(r.name)} (${r.d1}+${r.d2}=<b>${r.total}</b>)</span>`).join(" ")}
      `;
    } else {
      orderBanner.hidden = true;
    }
  }

  if ($("rematchBtn")) {
    $("rematchBtn").hidden = !(isGameOver && isHost);
  }

  // 盗賊が止まっている数字の常時表示バッジ
  const robberBadge = $("robberStatusBadge");
  if (robberBadge) {
    const robberHex = (state.board || []).find(h => h.robber);
    if (state.started && robberHex) {
      robberBadge.hidden = false;
      if (robberHex.number) {
        robberBadge.textContent = `♟️ 盗賊封鎖中：【${robberHex.number}】(${icons[robberHex.resource] || ""})`;
      } else {
        robberBadge.textContent = `♟️ 盗賊位置：🏜️砂漠`;
      }
    } else {
      robberBadge.hidden = true;
    }
  }

  const longestHolder = state.players.find(p => p.id === state.longestRoadPlayer);
  const armyHolder = state.players.find(p => p.id === state.largestArmyPlayer);
  if ($("bonusBadges")) {
    const badges = [];
    if (longestHolder) badges.push(`🛣️ 最長交易路：${escapeHTML(longestHolder.name)}(${state.longestRoadLength}本)`);
    if (armyHolder) badges.push(`⚔️ 最大騎士力：${escapeHTML(armyHolder.name)}(${armyHolder.knightsPlayed}回)`);
    $("bonusBadges").textContent = badges.join(" ／ ");
  }

  const settlementCounts = {};
  const cityCounts = {};
  Object.entries(state.settlements || {}).forEach(([vId, ownerId]) => {
    if ((state.cities || {})[vId]) {
      cityCounts[ownerId] = (cityCounts[ownerId] || 0) + 1;
    } else {
      settlementCounts[ownerId] = (settlementCounts[ownerId] || 0) + 1;
    }
  });

  const roadCounts = {};
  Object.values(state.roads || {}).forEach(ownerId => {
    roadCounts[ownerId] = (roadCounts[ownerId] || 0) + 1;
  });

  const stealCandidates = state.stealCandidates || [];
  const targetPts = state.targetPoints || 10;
  if ($("targetPointsSelect") && document.activeElement !== $("targetPointsSelect")) {
    $("targetPointsSelect").value = String(targetPts);
  }

  $("players").innerHTML = state.players.map((p, i) => {
    const canSteal = isSteal && isMyTurn && stealCandidates.includes(p.id);
    const totalRes = Object.values(p.resources).reduce((a, b) => a + b, 0);
    const pendingDiscard = (state.discardPending || {})[p.id] || 0;
    const isLongest = state.longestRoadPlayer === p.id;
    const isArmy = state.largestArmyPlayer === p.id;
    const isMe = p.id === myId;

    // 発展カードの勝利点は他プレイヤーからは隠す（本人のみ秘密点を括弧表示、終局時は全公開）
    const pubPts = p.publicPoints ?? p.points ?? 0;
    const secPts = p.secretPoints || 0;
    const pointsDisplay = isGameOver
      ? `<b>${p.points || 0}</b> / ${targetPts}`
      : isMe && secPts > 0
        ? `<b>${pubPts}</b> <span class="secretVpTag" title="他プレイヤーには非公開の発展カード勝利点">(+秘密${secPts} = 計${pubPts + secPts})</span> / ${targetPts}`
        : `<b>${pubPts}</b> / ${targetPts} <small style="color:#666;">(公開点)</small>`;

    // 使用した発展カードの内訳
    const played = p.devCardsPlayed || {};
    const playedBadges = [];
    if (played.knight > 0) playedBadges.push(`⚔️騎士×${played.knight}`);
    if (played.road_building > 0) playedBadges.push(`🛣️街道×${played.road_building}`);
    if (played.year_of_plenty > 0) playedBadges.push(`🎁発見×${played.year_of_plenty}`);
    if (played.monopoly > 0) playedBadges.push(`💰独占×${played.monopoly}`);
    const playedHtml = playedBadges.length > 0
      ? playedBadges.join(" ")
      : `<span style="color:#777;">なし</span>`;

    return `
      <div class="player ${i === state.turn ? "active" : ""} ${canSteal ? "stealTarget" : ""}" style="border-left: 6px solid ${p.color || "#32734b"}">
        <b>${i + 1}. ${escapeHTML(p.name)}</b>
        ${p.disconnected ? `<span class="titleTag" style="background:#777; color:#fff;">⚠️切断中</span>` : ""}
        ${isLongest ? `<span class="titleTag" title="最長交易路 +2点">🛣️最長+2</span>` : ""}
        ${isArmy ? `<span class="titleTag" title="最大騎士力 +2点">⚔️騎士+2</span>` : ""}
        <p>${p.isCPU ? "🤖 CPU" : "👤 プレイヤー"}${p.id === state.host ? " ／ 👑 ホスト" : ""}</p>
        ${state.started ? `
          <p>🏆 勝利点：${pointsDisplay}</p>
          <p>🏠 ${settlementCounts[p.id] || 0}/5 ／ 🏰 ${cityCounts[p.id] || 0}/4 ／ 🛣️ ${roadCounts[p.id] || 0}/15 ／ 🃏手札 ${totalRes}</p>
          <p class="devUsageLine">⚔️ 騎士使用：<b>${p.knightsPlayed || 0}枚</b> ／ 使用済：${playedHtml}</p>
        ` : ""}
        ${pendingDiscard > 0 ? `<p class="burstBadge">💥 ${pendingDiscard}枚捨てる必要あり</p>` : ""}
        ${canSteal ? `<button type="button" class="stealBtn" data-target-id="${p.id}">🥷 1枚奪う</button>` : ""}
      </div>
    `;
  }).join("");

  $("players").querySelectorAll(".stealBtn").forEach(btn => {
    btn.onclick = () => {
      socket.emit("stealFromPlayer", { targetId: btn.dataset.targetId });
    };
  });

  $("turn").textContent = !state.started
    ? "ゲーム開始待ち（開始前にダイスで順番変更可）"
    : isGameOver
      ? `🏆 勝者：${state.winner}！`
      : (isSetup ? "【初期配置】" : "現在のターン：") +
        (current?.name || "不明") +
        (isMyTurn ? "（あなたの番）" : "（相手の番）");

  $("start").disabled = state.players.length < 2;
  if ($("rollOrderBtn")) {
    $("rollOrderBtn").disabled = state.players.length < 2 || state.started;
  }
  $("roll").disabled = !state.started || state.phase !== "main" || !isMyTurn || state.lastRoll !== null;
  $("endTurn").disabled = !state.started || state.phase !== "main" || !isMyTurn || state.lastRoll === null || !!offer;

  const prevRollText = state.prevRoll ? `（前の出目：${state.prevRoll}）` : "";

  $("dice").textContent = isGameOver
    ? `🎉 ${state.winner} の優勝です！`
    : isSetup
      ? "🏠 初期開拓地と街道を配置中..."
      : state.lastRoll === null
        ? `まだサイコロを振っていません ${prevRollText}`
        : `🎲 出目：${state.lastRoll} ${prevRollText}`;

  const hasReadyKnight = (me?.devCards || []).some(c => c.type === "knight" && !c.boughtThisTurn) && !state.devPlayedThisTurn;

  if (offer && offer.toId === myId) {
    const fromP = state.players.find(p => p.id === offer.fromId);
    const giveToPartner = formatBundleText(offer.getBundle);
    const getFromPartner = formatBundleText(offer.giveBundle);
    $("gameMessage").innerHTML = `
      <div class="offerBox">
        <strong>🤝 ${escapeHTML(fromP?.name || "相手")} から資源交換の提案！</strong>
        <div>あなたが渡す：<b>${giveToPartner}</b> ／ あなたがもらう：<b>${getFromPartner}</b></div>
        <button type="button" id="acceptTradeBtn">⭕ 交換する</button>
        <button type="button" id="rejectTradeBtn" class="rejectBtn">❌ 断る</button>
      </div>
    `;
    $("acceptTradeBtn").onclick = () => socket.emit("respondTrade", { accept: true });
    $("rejectTradeBtn").onclick = () => socket.emit("respondTrade", { accept: false });
  } else if (offer && offer.fromId === myId) {
    const toP = state.players.find(p => p.id === offer.toId);
    $("gameMessage").innerHTML = `
      ⏳ ${escapeHTML(toP?.name || "相手")} の返事を待っています...
      <button type="button" id="cancelTradeBtn" class="rejectBtn">取り消す</button>
    `;
    $("cancelTradeBtn").onclick = () => socket.emit("respondTrade", { accept: false });
  } else if (!state.started) {
    $("gameMessage").textContent = "参加者を待っています（「🎲 ダイスで順番決定」は開始前のみ使用できます）";
  } else if (isGameOver) {
    $("gameMessage").textContent = `ゲーム終了！${state.winner} が${targetPts}ポイント先取しました！`;
  } else if (isSetup) {
    $("gameMessage").textContent = isMyTurn
      ? (state.setupSubStep === "settlement"
          ? "【1/2】光っている頂点（丸）をクリックして初期開拓地を置いてください"
          : "【2/2】今置いた開拓地の隣の辺（線）をクリックして街道を置いてください")
      : (current?.name || "相手") + " が初期配置を行っています...";
  } else if (isFreeRoads) {
    $("gameMessage").textContent = isMyTurn
      ? `🛣️ 街道建設カード発動！無料の街道をあと ${state.freeRoadsLeft || 0}本 辺をクリックして配置してください`
      : (current?.name || "相手") + " が街道建設カードで道を引いています...";
  } else if (isDiscard) {
    if (myDiscardRequired > 0 && me) {
      const inputsHtml = Object.entries(resourceNames).map(([key, label]) => `
        <label class="discardItem">
          ${label}(${me.resources[key]}):
          <input type="number" class="discardInput" data-res="${key}" min="0" max="${me.resources[key]}" value="0">
        </label>
      `).join("");

      $("gameMessage").innerHTML = `
        <div class="discardBox">
          <strong>💥 7が出ました！手札が8枚以上のため、合計 ${myDiscardRequired}枚 捨ててください：</strong>
          <div class="discardInputs">${inputsHtml}</div>
          <button type="button" id="confirmDiscardBtn">🗑️ 選択した資源を捨てる</button>
        </div>
      `;

      $("confirmDiscardBtn").onclick = () => {
        const counts = {};
        $("gameMessage").querySelectorAll(".discardInput").forEach(input => {
          counts[input.dataset.res] = Number(input.value) || 0;
        });
        socket.emit("discardResources", { counts });
      };
    } else {
      $("gameMessage").textContent = "💥 バースト対象プレイヤーが捨てる資源を選んでいます...";
    }
  } else if (isRobber) {
    $("gameMessage").textContent = isMyTurn
      ? "♟️ 移動先の地形タイルをクリックして盗賊を動かしてください"
      : (current?.name || "相手") + " が盗賊を移動しています...";
  } else if (isSteal) {
    if (isMyTurn) {
      const buttonsHtml = stealCandidates.map(id => {
        const target = state.players.find(p => p.id === id);
        if (!target) return "";
        return `<button type="button" class="stealInlineBtn" data-target-id="${id}" style="background:${target.color}">🥷 ${escapeHTML(target.name)} から奪う</button>`;
      }).join(" ");

      $("gameMessage").innerHTML = `🎯 資源を奪う相手を選んでください： ${buttonsHtml}`;
      $("gameMessage").querySelectorAll(".stealInlineBtn").forEach(btn => {
        btn.onclick = () => {
          socket.emit("stealFromPlayer", { targetId: btn.dataset.targetId });
        };
      });
    } else {
      $("gameMessage").textContent = (current?.name || "相手") + " が誰から資源を奪うか選んでいます...";
    }
  } else {
    $("gameMessage").textContent = isMyTurn
      ? (state.lastRoll === null
          ? (hasReadyKnight
              ? "⚔️ 先に「騎士カード」で盗賊を動かすか、「🎲 サイコロ」を振ってください"
              : "あなたの番です。まず「🎲 サイコロ」を振ってください")
          : "光っている場所をクリックして建設・都市進化するか、貿易・カード使用ができます")
      : (current?.name || "相手") + " の行動を待っています";
  }

  if (me) {
    $("resources").innerHTML = Object.entries(me.resources)
      .map(([key, value]) => `
        <div class="resource">
          ${resourceNames[key] || key}：<b>${value}</b>
        </div>
      `).join("");
  }

  if ($("devDeckCount") && $("buyDevBtn") && $("myDevCards") && $("devActionArea")) {
    $("devDeckCount").textContent = state.devDeckCount || 0;
    const canBuyDev = state.started && state.phase === "main" && isMyTurn && state.lastRoll !== null && (state.devDeckCount || 0) > 0 && !offer;
    $("buyDevBtn").disabled = !canBuyDev;

    const myCards = me?.devCards || [];
    if (myCards.length === 0) {
      $("myDevCards").innerHTML = `<small style="color:#666">所持している発展カードはありません</small>`;
    } else {
      $("myDevCards").innerHTML = myCards.map((card, idx) => {
        const isVP = card.type === "victory_point";
        const isKnight = card.type === "knight";
        const timingOk = isKnight || state.lastRoll !== null;

        const canPlay =
          state.started &&
          state.phase === "main" &&
          isMyTurn &&
          !offer &&
          !isVP &&
          !card.boughtThisTurn &&
          !state.devPlayedThisTurn &&
          timingOk;

        const hintText = card.boughtThisTurn
          ? "引いたターンは使えません"
          : isVP
            ? "あなただけに秘密の勝利点+1（他プレイヤーには非表示）"
            : (!timingOk ? "サイコロを振った後に使えます" : "クリックして使用");

        return `
          <button
            type="button"
            class="devCardBtn ${isVP ? "vpCard" : ""}"
            data-card-index="${idx}"
            data-card-type="${card.type}"
            ${canPlay ? "" : "disabled"}
            title="${hintText}"
          >
            ${devCardNames[card.type] || card.type}
          </button>
        `;
      }).join("");

      $("myDevCards").querySelectorAll(".devCardBtn").forEach(btn => {
        btn.onclick = () => {
          const cardIndex = Number(btn.dataset.cardIndex);
          const cardType = btn.dataset.cardType;

          if (cardType === "year_of_plenty") {
            activeDevUI = { type: "plenty", cardIndex };
            render();
          } else if (cardType === "monopoly") {
            activeDevUI = { type: "monopoly", cardIndex };
            render();
          } else {
            activeDevUI = null;
            socket.emit("playDevCard", { cardIndex });
          }
        };
      });
    }

    if (activeDevUI && isMyTurn && state.phase === "main") {
      if (activeDevUI.type === "plenty") {
        const opts = Object.entries(resourceNames).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
        $("devActionArea").innerHTML = `
          <div class="devSubPanel">
            <span>🎁 好きな資源を2枚獲得：</span>
            <select id="plentyRes1">${opts}</select>
            <select id="plentyRes2">${opts}</select>
            <button type="button" id="confirmPlentyBtn">獲得する</button>
            <button type="button" id="cancelDevUIBtn" class="rejectBtn">戻る</button>
          </div>
        `;
        $("confirmPlentyBtn").onclick = () => {
          const idx = activeDevUI.cardIndex;
          activeDevUI = null;
          socket.emit("playDevCard", {
            cardIndex: idx,
            res1: $("plentyRes1").value,
            res2: $("plentyRes2").value
          });
        };
        $("cancelDevUIBtn").onclick = () => { activeDevUI = null; render(); };
      } else if (activeDevUI.type === "monopoly") {
        const opts = Object.entries(resourceNames).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
        $("devActionArea").innerHTML = `
          <div class="devSubPanel">
            <span>💰 全員から独占する資源：</span>
            <select id="monoRes">${opts}</select>
            <button type="button" id="confirmMonoBtn">独占する</button>
            <button type="button" id="cancelDevUIBtn" class="rejectBtn">戻る</button>
          </div>
        `;
        $("confirmMonoBtn").onclick = () => {
          const idx = activeDevUI.cardIndex;
          activeDevUI = null;
          socket.emit("playDevCard", {
            cardIndex: idx,
            resource: $("monoRes").value
          });
        };
        $("cancelDevUIBtn").onclick = () => { activeDevUI = null; render(); };
      }
    } else {
      $("devActionArea").innerHTML = "";
    }
  }

  if ($("tabBankTrade") && $("tabPlayerTrade")) {
    $("tabBankTrade").classList.toggle("active", tradeMode === "bank");
    $("tabPlayerTrade").classList.toggle("active", tradeMode === "player");
    $("bankTradePanel").hidden = tradeMode !== "bank";
    $("playerTradePanel").hidden = tradeMode !== "player";
  }

  const canTradeNow = state.started && state.phase === "main" && isMyTurn && state.lastRoll !== null && !offer;

  const giveSel = $("tradeGive");
  const tradeBtn = $("tradeBtn");
  const rateInfo = $("tradeRateInfo");
  if (giveSel && tradeBtn && rateInfo) {
    const rate = getMyTradeRate(giveSel.value);
    rateInfo.textContent = `レート：${resourceNames[giveSel.value]} ${rate}枚 → 好きな資源 1枚`;
    tradeBtn.disabled = !canTradeNow;
  }

  const targetSel = $("tradeTargetPlayer");
  const pTradeBtn = $("playerTradeBtn");
  if (targetSel && pTradeBtn) {
    const prevVal = targetSel.value;
    const others = state.players.filter(p => p.id !== myId);
    targetSel.innerHTML = others.map(p =>
      `<option value="${p.id}">${escapeHTML(p.name)}${p.isCPU ? " (CPU)" : ""}</option>`
    ).join("");
    if (others.some(p => p.id === prevVal)) {
      targetSel.value = prevVal;
    }
    pTradeBtn.disabled = !canTradeNow || others.length === 0;
  }

  // 自分の所持枚数を超えて「渡す」に入力できないよう上限更新
  if (me) {
    document.querySelectorAll(".pGiveInput").forEach(inp => {
      const r = inp.dataset.res;
      inp.max = me.resources[r] || 0;
      if (Number(inp.value) > (me.resources[r] || 0)) {
        inp.value = me.resources[r] || 0;
      }
    });
  }

  renderBoard(
    me,
    isMyTurn,
    settlementCounts[myId] || 0,
    cityCounts[myId] || 0,
    roadCounts[myId] || 0
  );

  renderDiceStats();
  renderLogsAndSummaries();
}

function renderBoard(me, isMyTurn, mySettlementCount, myCityCount, myRoadCount) {
  const board = $("board");
  if (!board) return;

  if (!state || !state.started) {
    board.innerHTML = "<p>ゲーム開始後に盤面が表示されます</p>";
    return;
  }

  if (!Array.isArray(state.board) || state.board.length === 0) {
    board.innerHTML = `<p style="color:red">盤面データがありません。</p>`;
    return;
  }

  const isRobberTurn = state.phase === "robber" && isMyTurn;
  const rowSizes = [3, 4, 5, 4, 3];
  let idx = 0;

  const rowsHtml = rowSizes.map(size => {
    const rowHexes = state.board.slice(idx, idx + size);
    idx += size;

    const hexesHtml = rowHexes.map(hex => {
      const isHotNumber = hex.number === 6 || hex.number === 8;
      const activeNumber = state.lastRoll !== null ? state.lastRoll : state.prevRoll;
      const isRolledHex = !hex.robber && hex.number !== null && hex.number === activeNumber;
      const dotCount = hex.number ? (PROBABILITY_DOTS[hex.number] || 0) : 0;
      const dotsHtml = dotCount > 0 ? `<span class="probDots">${"•".repeat(dotCount)}</span>` : "";

      // 盗賊が止まっている数字も常時見えるように表示
      const numberChipHtml = hex.number
        ? `<strong class="${isHotNumber ? "hotNumber" : ""}" title="${hex.robber ? `盗賊により数字 ${hex.number} が封鎖中` : ""}">${hex.robber ? `🚫${hex.number}` : hex.number}${dotsHtml}</strong>`
        : "";

      return `
        <div class="hex ${escapeHTML(hex.resource)} ${hex.robber ? "hasRobber" : ""} ${isRobberTurn && !hex.robber ? "robberTarget" : ""} ${isRolledHex ? "rolledHex" : ""}" data-hex-id="${hex.id}">
          <span>${icons[hex.resource] || "❓"}</span>
          ${numberChipHtml}
          ${hex.robber ? `<div class="robberPawn justMoved" title="盗賊（数字 ${hex.number || "砂漠"} を封鎖中）">♟️</div>` : ""}
        </div>
      `;
    }).join("");

    return `<div class="hexRow">${hexesHtml}</div>`;
  }).join("");

  board.innerHTML = `
    <div class="sea">
      <div class="harborLayer"></div>
      <div class="edgeLayer"></div>
      <div class="vertexLayer"></div>
      <div class="hexGrid">
        ${rowsHtml}
      </div>
    </div>
  `;

  const sea = board.querySelector(".sea");

  if (isRobberTurn) {
    sea.querySelectorAll(".hex").forEach(el => {
      el.onclick = () => {
        const hexId = Number(el.dataset.hexId);
        socket.emit("moveRobber", { hexId });
      };
    });
  }

  const { buildableVertices, upgradableVertices, buildableEdges } = computeHighlightSets(
    me,
    isMyTurn,
    mySettlementCount,
    myCityCount,
    myRoadCount
  );

  renderHarbors(sea, state.board, state.harbors || [], icons);

  renderEdges(
    sea,
    state.board,
    state.edges || [],
    state.roads || {},
    state.players || [],
    buildableEdges,
    edgeId => {
      socket.emit("buildRoad", { edgeId });
    }
  );

  renderVertices(
    sea,
    state.board,
    state.settlements || {},
    state.cities || {},
    state.players || [],
    buildableVertices,
    upgradableVertices,
    vertexId => {
      socket.emit("buildSettlement", { vertexId });
    }
  );
}

$("create").onclick = () => {
  $("error").textContent = "";
  const name = $("playerName").value.trim() || "Player";
  localStorage.setItem("catan_player_name", name);
  socket.emit("createRoom", { name });
};

$("join").onclick = () => {
  $("error").textContent = "";
  const name = $("playerName").value.trim() || "Player";
  localStorage.setItem("catan_player_name", name);
  socket.emit("joinRoom", {
    name,
    code: $("roomCodeInput").value.trim().toUpperCase()
  });
};

if ($("copyInviteBtn")) {
  $("copyInviteBtn").onclick = async () => {
    if (!state) return;
    const url = new URL(window.location.href);
    url.searchParams.set("room", state.code);
    try {
      await navigator.clipboard.writeText(url.toString());
      const btn = $("copyInviteBtn");
      btn.textContent = "✅ コピー完了！";
      setTimeout(() => { btn.textContent = "📋 招待URLコピー"; }, 2000);
    } catch {
      $("gameMessage").textContent = `招待URL：${url.toString()}`;
    }
  };
}

if ($("targetPointsSelect")) {
  $("targetPointsSelect").onchange = () => {
    socket.emit("setTargetPoints", {
      targetPoints: Number($("targetPointsSelect").value) || 10
    });
  };
}

$("addCPU").onclick = () => {
  socket.emit("addCPU", { difficulty: $("difficulty").value });
};

$("removeCPU").onclick = () => {
  socket.emit("removeCPU");
};

if ($("rollOrderBtn")) {
  $("rollOrderBtn").onclick = () => {
    socket.emit("rollTurnOrder");
  };
}

$("start").onclick = () => {
  socket.emit("startGame");
};

if ($("rematchBtn")) {
  $("rematchBtn").onclick = () => {
    socket.emit("rematchGame");
  };
}

$("roll").onclick = () => {
  socket.emit("rollDice");
};

$("endTurn").onclick = () => {
  socket.emit("endTurn");
};

if ($("buyDevBtn")) {
  $("buyDevBtn").onclick = () => {
    socket.emit("buyDevCard");
  };
}

if ($("tabBankTrade")) {
  $("tabBankTrade").onclick = () => {
    tradeMode = "bank";
    render();
  };
}

if ($("tabPlayerTrade")) {
  $("tabPlayerTrade").onclick = () => {
    tradeMode = "player";
    render();
  };
}

if ($("tradeGive")) {
  $("tradeGive").onchange = () => render();
}

if ($("tradeBtn")) {
  $("tradeBtn").onclick = () => {
    socket.emit("tradeBank", {
      give: $("tradeGive").value,
      get: $("tradeGet").value
    });
  };
}

if ($("resetTradeInputsBtn")) {
  $("resetTradeInputsBtn").onclick = () => {
    document.querySelectorAll(".pGiveInput, .pGetInput").forEach(inp => {
      inp.value = 0;
    });
  };
}

if ($("playerTradeBtn")) {
  $("playerTradeBtn").onclick = () => {
    const giveBundle = {};
    const getBundle = {};
    document.querySelectorAll(".pGiveInput").forEach(inp => {
      giveBundle[inp.dataset.res] = Math.max(0, Math.floor(Number(inp.value) || 0));
    });
    document.querySelectorAll(".pGetInput").forEach(inp => {
      getBundle[inp.dataset.res] = Math.max(0, Math.floor(Number(inp.value) || 0));
    });

    socket.emit("proposeTrade", {
      toId: $("tradeTargetPlayer").value,
      giveBundle,
      getBundle
    });
  };
}

document.querySelectorAll(".logCatBtn").forEach(btn => {
  btn.onclick = () => {
    activeLogCategory = btn.dataset.cat || "all";
    renderLogsAndSummaries();
  };
});