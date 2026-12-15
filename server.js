const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();
const socketRooms = new Map();

const RESOURCES = ["wood", "brick", "wheat", "sheep", "ore"];
const RESOURCE_LABELS = {
  wood: "🌲木材",
  brick: "🧱レンガ",
  wheat: "🌾小麦",
  sheep: "🐑羊毛",
  ore: "⛏️鉱石"
};

const MAX_SETTLEMENTS = 5;
const MAX_CITIES = 4;
const MAX_ROADS = 15;

const RESOURCE_BAG = [
  "wood", "wood", "wood", "wood",
  "brick", "brick", "brick",
  "wheat", "wheat", "wheat", "wheat",
  "sheep", "sheep", "sheep", "sheep",
  "ore", "ore", "ore",
  "desert"
];

const SPIRAL_NUMBERS = [
  5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11
];

const SPIRAL_COORDS = [
  { q: 0, r: -2 }, { q: -1, r: -1 }, { q: -2, r: 0 },
  { q: -2, r: 1 }, { q: -2, r: 2 }, { q: -1, r: 2 },
  { q: 0, r: 2 }, { q: 1, r: 1 }, { q: 2, r: 0 },
  { q: 2, r: -1 }, { q: 2, r: -2 }, { q: 1, r: -2 },
  { q: 0, r: -1 }, { q: -1, r: 0 }, { q: -1, r: 1 },
  { q: 0, r: 1 }, { q: 1, r: 0 }, { q: 1, r: -1 },
  { q: 0, r: 0 }
];

const DEV_CARD_BAG = [
  ...Array(14).fill("knight"),
  ...Array(5).fill("victory_point"),
  ...Array(2).fill("road_building"),
  ...Array(2).fill("year_of_plenty"),
  ...Array(2).fill("monopoly")
];

const PLAYER_COLORS = [
  "#e53935", // 赤
  "#1e88e5", // 青
  "#fdd835", // 黄
  "#fb8c00", // オレンジ
  "#8e24aa", // 紫
  "#43a047"  // 緑
];

function shuffle(array) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

const HARBOR_TYPES = [
  "3:1", "3:1", "3:1", "3:1",
  "wood", "brick", "wheat", "sheep", "ore"
];

function formatResBundle(bundle) {
  const parts = [];
  for (const r of RESOURCES) {
    const n = Number(bundle?.[r]) || 0;
    if (n > 0) parts.push(`${RESOURCE_LABELS[r]}×${n}`);
  }
  return parts.length > 0 ? parts.join("・") : "なし（0枚）";
}

function createBoard() {
  const positions = [];
  for (let r = -2; r <= 2; r++) {
    const qMin = Math.max(-2, -r - 2);
    const qMax = Math.min(2, -r + 2);
    for (let q = qMin; q <= qMax; q++) {
      positions.push({ q, r });
    }
  }

  const resources = shuffle(RESOURCE_BAG);
  const numberByCoord = new Map();
  let numIdx = 0;
  for (const coord of SPIRAL_COORDS) {
    const posIndex = positions.findIndex(p => p.q === coord.q && p.r === coord.r);
    const res = resources[posIndex];
    if (res === "desert") {
      numberByCoord.set(`${coord.q},${coord.r}`, null);
    } else {
      numberByCoord.set(`${coord.q},${coord.r}`, SPIRAL_NUMBERS[numIdx++]);
    }
  }

  const vertexMap = new Map();
  const edgeMap = new Map();

  const hexes = resources.map((resource, index) => {
    const { q, r } = positions[index];
    const x = Math.sqrt(3) * (q + r / 2);
    const y = 1.5 * r;

    const corners = Array.from({ length: 6 }, (_, i) => {
      const angle = (-30 + i * 60) * Math.PI / 180;
      const vx = x + Math.cos(angle);
      const vy = y + Math.sin(angle);
      const key = `${Math.round(vx * 10000)},${Math.round(vy * 10000)}`;

      if (!vertexMap.has(key)) {
        vertexMap.set(key, {
          id: vertexMap.size,
          x: vx,
          y: vy
        });
      }
      return vertexMap.get(key);
    });

    const edges = corners.map((corner, i) => {
      const next = corners[(i + 1) % 6];
      const key = [corner.id, next.id].sort((a, b) => a - b).join("-");

      if (!edgeMap.has(key)) {
        edgeMap.set(key, {
          id: edgeMap.size,
          from: corner.id,
          to: next.id
        });
      }
      return edgeMap.get(key);
    });

    return {
      id: index,
      resource,
      number: numberByCoord.get(`${q},${r}`),
      robber: resource === "desert",
      q,
      r,
      x,
      y,
      corners,
      edges
    };
  });

  const harborEdges = [];
  for (const edge of edgeMap.values()) {
    const count = hexes.filter(hex =>
      hex.edges.some(e => e.id === edge.id)
    ).length;
    if (count === 1) harborEdges.push(edge);
  }

  const allVertices = Array.from(vertexMap.values());
  harborEdges.sort((edgeA, edgeB) => {
    const a1 = allVertices.find(v => v.id === edgeA.from);
    const a2 = allVertices.find(v => v.id === edgeA.to);
    const angleA = Math.atan2((a1.y + a2.y) / 2, (a1.x + a2.x) / 2);

    const b1 = allVertices.find(v => v.id === edgeB.from);
    const b2 = allVertices.find(v => v.id === edgeB.to);
    const angleB = Math.atan2((b1.y + b2.y) / 2, (b1.x + b2.x) / 2);

    return angleA - angleB;
  });

  const harborTypes = shuffle(HARBOR_TYPES);
  const harbors = [];
  for (let i = 0; i < 9; i++) {
    const index = Math.floor(i * harborEdges.length / 9);
    const edge = harborEdges[index];
    harbors.push({
      id: i,
      type: harborTypes[i],
      edgeId: edge.id,
      vertices: [edge.from, edge.to]
    });
  }

  return {
    hexes,
    harbors,
    edges: Array.from(edgeMap.values())
  };
}

function getTotalResources(player) {
  return RESOURCES.reduce((sum, r) => sum + (player.resources[r] || 0), 0);
}

function getPieceCounts(room, playerId) {
  let settlements = 0;
  let cities = 0;
  for (const [vId, ownerId] of Object.entries(room.settlements || {})) {
    if (ownerId === playerId) {
      if ((room.cities || {})[vId]) cities++;
      else settlements++;
    }
  }
  const roads = Object.values(room.roads || {}).filter(id => id === playerId).length;
  return { settlements, cities, roads };
}

function calcPlayerLongestRoad(room, playerId) {
  const playerEdges = room.edges.filter(e => room.roads[e.id] === playerId);
  if (playerEdges.length === 0) return 0;

  let maxLen = 0;

  function dfs(currentVertex, usedEdgeIds) {
    if (usedEdgeIds.size > maxLen) {
      maxLen = usedEdgeIds.size;
    }

    const blocker = room.settlements[currentVertex];
    if (blocker && blocker !== playerId && usedEdgeIds.size > 0) {
      return;
    }

    for (const edge of playerEdges) {
      if (usedEdgeIds.has(edge.id)) continue;
      if (edge.from === currentVertex || edge.to === currentVertex) {
        const nextVertex = edge.from === currentVertex ? edge.to : edge.from;
        usedEdgeIds.add(edge.id);
        dfs(nextVertex, usedEdgeIds);
        usedEdgeIds.delete(edge.id);
      }
    }
  }

  const startVertices = new Set();
  playerEdges.forEach(e => {
    startVertices.add(e.from);
    startVertices.add(e.to);
  });

  for (const v of startVertices) {
    dfs(v, new Set());
  }

  return maxLen;
}

function updateLongestRoad(room) {
  let bestPlayerId = room.longestRoadPlayer || null;
  let bestLength = bestPlayerId ? calcPlayerLongestRoad(room, bestPlayerId) : 0;

  if (bestLength < 5) {
    bestPlayerId = null;
    bestLength = 4;
  }

  for (const p of room.players) {
    const len = calcPlayerLongestRoad(room, p.id);
    if (len >= 5 && len > bestLength) {
      bestLength = len;
      bestPlayerId = p.id;
    }
  }

  if (bestPlayerId !== room.longestRoadPlayer) {
    room.longestRoadPlayer = bestPlayerId;
    room.longestRoadLength = bestPlayerId ? bestLength : 0;
    if (bestPlayerId) {
      const holder = room.players.find(p => p.id === bestPlayerId);
      if (holder) {
        log(room, `🛣️ ${holder.name} が「最長交易路（${bestLength}本 / +2点）」を獲得しました！`, "build");
      }
    }
  } else if (bestPlayerId) {
    room.longestRoadLength = bestLength;
  }
}

function updateLargestArmy(room) {
  let bestPlayerId = room.largestArmyPlayer || null;
  let bestCount = bestPlayerId
    ? (room.players.find(p => p.id === bestPlayerId)?.knightsPlayed || 0)
    : 2;

  for (const p of room.players) {
    if (p.knightsPlayed >= 3 && p.knightsPlayed > bestCount) {
      bestCount = p.knightsPlayed;
      bestPlayerId = p.id;
    }
  }

  if (bestPlayerId !== room.largestArmyPlayer) {
    room.largestArmyPlayer = bestPlayerId;
    const holder = room.players.find(p => p.id === bestPlayerId);
    if (holder) {
      log(room, `⚔️ ${holder.name} が「最大騎士力（騎士${bestCount}回 / +2点）」を獲得しました！`, "dev");
    }
  }
}

// 公開勝利点（開拓地・都市・最長交易路・最大騎士力のみ：発展カードVPは含まない）
function getPublicPlayerPoints(room, player) {
  let points = 0;

  for (const [vId, ownerId] of Object.entries(room.settlements || {})) {
    if (ownerId === player.id) {
      points += (room.cities || {})[vId] ? 2 : 1;
    }
  }

  if (room.longestRoadPlayer === player.id) points += 2;
  if (room.largestArmyPlayer === player.id) points += 2;

  return points;
}

// 秘密の勝利点（発展カードの勝利点カード枚数）
function getSecretDevPoints(player) {
  return (player.devCards || []).filter(c => c.type === "victory_point").length;
}

// 合計勝利点（勝利判定用）
function getPlayerPoints(room, player) {
  return getPublicPlayerPoints(room, player) + getSecretDevPoints(player);
}

function handleSevenRolled(room, rollerPlayer) {
  const pending = {};

  for (const p of room.players) {
    const total = getTotalResources(p);
    if (total >= 8) {
      const discardCount = Math.floor(total / 2);
      if (p.isCPU) {
        for (let i = 0; i < discardCount; i++) {
          const available = RESOURCES.filter(r => p.resources[r] > 0);
          if (available.length === 0) break;
          const picked = available[Math.floor(Math.random() * available.length)];
          p.resources[picked]--;
        }
        log(room, `💥 バースト！${p.name} は資源が${total}枚あったため${discardCount}枚捨てました`, "robber");
      } else {
        pending[p.id] = discardCount;
        log(room, `💥 バースト！${p.name} は資源が${total}枚あるため${discardCount}枚捨ててください`, "robber");
      }
    }
  }

  if (Object.keys(pending).length > 0) {
    room.discardPending = pending;
    room.phase = "robber_discard";
    return false;
  }

  room.discardPending = {};
  room.phase = "robber";
  return true;
}

function canBuildSettlementAt(room, vertexId, playerId, isSetup = false) {
  if (room.settlements[vertexId]) return false;

  const neighbors = new Set();
  for (const edge of room.edges) {
    if (edge.from === vertexId) neighbors.add(edge.to);
    if (edge.to === vertexId) neighbors.add(edge.from);
  }

  for (const nId of neighbors) {
    if (room.settlements[nId]) return false;
  }

  if (isSetup) return true;

  return room.edges.some(edge =>
    (edge.from === vertexId || edge.to === vertexId) &&
    room.roads[edge.id] === playerId
  );
}

function canBuildRoadAt(room, edgeId, playerId, mustConnectVertexId = null) {
  if (room.roads[edgeId]) return false;
  const edge = room.edges.find(e => e.id === edgeId);
  if (!edge) return false;

  if (mustConnectVertexId !== null) {
    return edge.from === mustConnectVertexId || edge.to === mustConnectVertexId;
  }

  if (
    room.settlements[edge.from] === playerId ||
    room.settlements[edge.to] === playerId
  ) {
    return true;
  }

  return [edge.from, edge.to].some(vId => {
    const occupant = room.settlements[vId];
    if (occupant && occupant !== playerId) {
      return false;
    }
    return room.edges.some(other =>
      other.id !== edge.id &&
      room.roads[other.id] === playerId &&
      (other.from === vId || other.to === vId)
    );
  });
}

function getTradeRate(room, playerId, giveResource) {
  let rate = 4;
  for (const harbor of room.harbors) {
    const hasHarbor = harbor.vertices.some(vId => room.settlements[vId] === playerId);
    if (!hasHarbor) continue;

    if (harbor.type === "3:1" && rate > 3) {
      rate = 3;
    } else if (harbor.type === giveResource) {
      rate = 2;
    }
  }
  return rate;
}

function checkVictory(room) {
  const target = room.targetPoints || 10;
  for (const player of room.players) {
    const points = getPlayerPoints(room, player);
    if (points >= target) {
      room.phase = "gameover";
      room.winner = player.name;
      log(room, `🏆 ${player.name} が${points}ポイント（目標${target}点）に到達し、勝利しました！！`, "system");
      return true;
    }
  }
  return false;
}

function grantInitialResources(room, player, vertexId) {
  for (const hex of room.board) {
    if (hex.resource === "desert") continue;
    const isAdjacent = hex.corners.some(c => c.id === vertexId);
    if (isAdjacent) {
      player.resources[hex.resource]++;
      log(room, `${player.name} が初期資源 ${RESOURCE_LABELS[hex.resource]} を1個獲得！`, "build");
    }
  }
}

function advanceSetupTurn(room) {
  const n = room.players.length;
  room.setupStep++;
  room.setupSubStep = "settlement";
  room.lastSetupVertex = null;

  if (room.setupStep < n) {
    room.turn = room.setupStep;
  } else if (room.setupStep < n * 2) {
    room.turn = (n * 2 - 1) - room.setupStep;
  } else {
    room.phase = "main";
    room.turn = 0;
    room.lastRoll = null;
    room.prevRoll = null;
    room.devPlayedThisTurn = false;
    log(room, "🎉 初期配置完了！通常ターンを開始します", "system");
    log(room, "最初のプレイヤー：" + currentPlayer(room).name, "system");

    if (currentPlayer(room).isCPU) {
      scheduleCPU(room);
    }
    return;
  }

  const nextP = currentPlayer(room);
  log(room, `初期開拓地を配置してください：${nextP.name}`, "build");

  if (nextP.isCPU) {
    scheduleCPUSetup(room);
  }
}

function scheduleCPUSetup(room) {
  if (!room.started || room.phase !== "setup") return;
  const player = currentPlayer(room);
  if (!player || !player.isCPU) return;

  setTimeout(() => {
    if (!room.started || room.phase !== "setup" || currentPlayer(room)?.id !== player.id) return;

    const validVertices = [];
    for (let vId = 0; vId < 54; vId++) {
      if (canBuildSettlementAt(room, vId, player.id, true)) {
        validVertices.push(vId);
      }
    }

    if (validVertices.length > 0) {
      const chosenV = validVertices[Math.floor(Math.random() * validVertices.length)];
      room.settlements[chosenV] = player.id;
      log(room, `${player.name} が初期開拓地を建てました`, "build");

      if (room.setupStep >= room.players.length) {
        grantInitialResources(room, player, chosenV);
      }

      const validEdges = room.edges
        .filter(e => canBuildRoadAt(room, e.id, player.id, chosenV))
        .map(e => e.id);

      if (validEdges.length > 0) {
        const chosenE = validEdges[Math.floor(Math.random() * validEdges.length)];
        room.roads[chosenE] = player.id;
        log(room, `${player.name} が初期街道を配置しました`, "build");
      }
    }

    advanceSetupTurn(room);
    broadcast(room);
  }, 800);
}

function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do {
    code = Array.from({ length: 5 }, () =>
      chars[Math.floor(Math.random() * chars.length)]
    ).join("");
  } while (rooms.has(code));
  return code;
}

function publicState(room) {
  return {
    code: room.code,
    host: room.host,
    started: room.started,
    targetPoints: room.targetPoints || 10,
    phase: room.phase || "lobby",
    setupSubStep: room.setupSubStep || "settlement",
    freeRoadsLeft: room.freeRoadsLeft || 0,
    devDeckCount: (room.devDeck || []).length,
    devPlayedThisTurn: !!room.devPlayedThisTurn,
    longestRoadPlayer: room.longestRoadPlayer || null,
    longestRoadLength: room.longestRoadLength || 0,
    largestArmyPlayer: room.largestArmyPlayer || null,
    stealCandidates: room.stealCandidates || [],
    discardPending: room.discardPending || {},
    tradeOffer: room.tradeOffer || null,
    winner: room.winner || null,
    orderDiceResults: room.orderDiceResults || [],
    players: room.players.map((p, idx) => {
      const publicPoints = getPublicPlayerPoints(room, p);
      const secretPoints = getSecretDevPoints(p);
      return {
        id: p.id,
        name: p.name,
        color: PLAYER_COLORS[idx % PLAYER_COLORS.length],
        isCPU: p.isCPU,
        disconnected: !!p.disconnected,
        difficulty: p.difficulty,
        resources: { ...p.resources },
        devCards: (p.devCards || []).map(c => ({ ...c })),
        devCardsPlayed: {
          knight: p.devCardsPlayed?.knight || 0,
          road_building: p.devCardsPlayed?.road_building || 0,
          year_of_plenty: p.devCardsPlayed?.year_of_plenty || 0,
          monopoly: p.devCardsPlayed?.monopoly || 0
        },
        knightsPlayed: p.knightsPlayed || 0,
        publicPoints,
        secretPoints,
        points: room.phase === "gameover" ? publicPoints + secretPoints : publicPoints
      };
    }),
    board: room.board,
    harbors: room.harbors || [],
    edges: room.edges || [],
    settlements: room.settlements || {},
    cities: room.cities || {},
    roads: room.roads || {},
    turn: room.turn,
    lastRoll: room.lastRoll,
    prevRoll: room.prevRoll || null,
    rollHistory: room.rollHistory || {},
    logs: room.logs
  };
}

function broadcast(room) {
  io.to(room.code).emit("update", publicState(room));
}

function log(room, message, category = "system") {
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  room.logs.unshift({
    id: Date.now() + Math.random(),
    category,
    time,
    text: message
  });
  room.logs = room.logs.slice(0, 80);
}

function getRoom(socket) {
  const code = socketRooms.get(socket.id);
  return code ? rooms.get(code) : null;
}

function currentPlayer(room) {
  return room.players[room.turn];
}

function rollDice() {
  return Math.ceil(Math.random() * 6) + Math.ceil(Math.random() * 6);
}

function recordRoll(room, result) {
  if (!room.rollHistory) room.rollHistory = {};
  room.rollHistory[result] = (room.rollHistory[result] || 0) + 1;
}

function produceResources(room, roll) {
  for (const hex of room.board) {
    if (hex.number !== roll || hex.robber) continue;

    for (const corner of hex.corners) {
      const ownerId = room.settlements[corner.id];
      if (!ownerId) continue;

      const player = room.players.find(p => p.id === ownerId);
      if (!player) continue;

      const gain = (room.cities || {})[corner.id] ? 2 : 1;
      player.resources[hex.resource] += gain;
      log(room, `${player.name} が ${RESOURCE_LABELS[hex.resource]} を${gain}個獲得！`, "dice");
    }
  }
}

function stealOneResourceFrom(room, thiefPlayer, victimPlayer) {
  const availableRes = RESOURCES.filter(r => victimPlayer.resources[r] > 0);
  if (availableRes.length === 0) return;

  const stolen = availableRes[Math.floor(Math.random() * availableRes.length)];
  victimPlayer.resources[stolen]--;
  thiefPlayer.resources[stolen]++;
  log(room, `🥷 ${thiefPlayer.name} が ${victimPlayer.name} から資源を1枚奪いました！`, "robber");
}

function moveRobberToHex(room, hexId, moverPlayer) {
  const targetHex = room.board.find(h => h.id === hexId);
  if (!targetHex || targetHex.robber) return false;

  room.board.forEach(h => { h.robber = (h.id === hexId); });
  const numLabel = targetHex.number ? `数字「${targetHex.number}」(${RESOURCE_LABELS[targetHex.resource]})` : "砂漠";
  log(room, `♟️ ${moverPlayer.name} が盗賊を ${numLabel} に移動しました`, "robber");

  const victimIds = new Set();
  targetHex.corners.forEach(c => {
    const ownerId = room.settlements[c.id];
    if (ownerId && ownerId !== moverPlayer.id) {
      victimIds.add(ownerId);
    }
  });

  const validVictims = Array.from(victimIds)
    .map(vId => room.players.find(p => p.id === vId))
    .filter(p => p && RESOURCES.some(r => p.resources[r] > 0));

  if (validVictims.length === 0) {
    room.stealCandidates = [];
    room.phase = "main";
  } else if (validVictims.length === 1 || moverPlayer.isCPU) {
    const target = validVictims[0];
    stealOneResourceFrom(room, moverPlayer, target);
    room.stealCandidates = [];
    room.phase = "main";
  } else {
    room.stealCandidates = validVictims.map(p => p.id);
    room.phase = "robber_steal";
    log(room, `🎯 ${moverPlayer.name} は資源を奪う相手を選択してください`, "robber");
  }

  return true;
}

function finishCPUTurnAfterSeven(room, player) {
  if (!room.started || currentPlayer(room)?.id !== player.id) return;

  const candidates = room.board.filter(h => !h.robber);
  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
  if (chosen) moveRobberToHex(room, chosen.id, player);

  runCPUBuildAI(room, player);
  broadcast(room);

  setTimeout(() => {
    if (!room.started || currentPlayer(room)?.id !== player.id) return;
    nextTurn(room);
  }, 1300);
}

function runCPUBuildAI(room, player) {
  const r = player.resources;
  const counts = getPieceCounts(room, player.id);

  const knightIdx = (player.devCards || []).findIndex(c => c.type === "knight" && !c.boughtThisTurn);
  if (knightIdx !== -1 && !room.devPlayedThisTurn) {
    player.devCards.splice(knightIdx, 1);
    player.knightsPlayed++;
    player.devCardsPlayed.knight++;
    room.devPlayedThisTurn = true;
    log(room, `⚔️ ${player.name} が騎士カードを使用しました！（累計${player.knightsPlayed}枚目）`, "dev");
    updateLargestArmy(room);

    const candidates = room.board.filter(h => !h.robber);
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    if (chosen) moveRobberToHex(room, chosen.id, player);
  }

  if (counts.cities < MAX_CITIES && r.wheat >= 2 && r.ore >= 3) {
    for (const [vId, ownerId] of Object.entries(room.settlements)) {
      if (ownerId === player.id && !room.cities[vId]) {
        r.wheat -= 2; r.ore -= 3;
        room.cities[vId] = true;
        counts.cities++;
        counts.settlements--;
        log(room, `🏰 ${player.name} が開拓地を都市へアップグレードしました！`, "build");
        break;
      }
    }
  }

  if (counts.settlements < MAX_SETTLEMENTS && r.wood >= 1 && r.brick >= 1 && r.wheat >= 1 && r.sheep >= 1) {
    for (let vId = 0; vId < 54; vId++) {
      if (canBuildSettlementAt(room, vId, player.id, false)) {
        r.wood--; r.brick--; r.wheat--; r.sheep--;
        room.settlements[vId] = player.id;
        counts.settlements++;
        log(room, `🏠 ${player.name} が新しい開拓地を建てました！`, "build");
        updateLongestRoad(room);
        break;
      }
    }
  }

  if (counts.roads < MAX_ROADS && r.wood >= 1 && r.brick >= 1) {
    for (const edge of room.edges) {
      if (canBuildRoadAt(room, edge.id, player.id)) {
        r.wood--; r.brick--;
        room.roads[edge.id] = player.id;
        counts.roads++;
        log(room, `🛣️ ${player.name} が街道を建設しました！`, "build");
        updateLongestRoad(room);
        break;
      }
    }
  }

  if (r.sheep >= 1 && r.wheat >= 1 && r.ore >= 1 && room.devDeck.length > 0) {
    r.sheep--; r.wheat--; r.ore--;
    const cardType = room.devDeck.pop();
    player.devCards.push({ type: cardType, boughtThisTurn: true });
    log(room, `🃏 ${player.name} が発展カードを1枚引きました`, "dev");
  }
}

function nextTurn(room) {
  if (checkVictory(room)) {
    broadcast(room);
    return;
  }

  const prevPlayer = currentPlayer(room);
  if (prevPlayer && prevPlayer.devCards) {
    prevPlayer.devCards.forEach(c => { c.boughtThisTurn = false; });
  }

  room.turn = (room.turn + 1) % room.players.length;
  if (room.lastRoll !== null) {
    room.prevRoll = room.lastRoll;
  }
  room.lastRoll = null;
  room.devPlayedThisTurn = false;

  log(room, "次のプレイヤー：" + currentPlayer(room).name, "system");
  broadcast(room);

  if (currentPlayer(room).isCPU) {
    scheduleCPU(room);
  }
}

function scheduleCPU(room) {
  if (!room.started || room.phase !== "main" || !currentPlayer(room).isCPU) return;

  const player = currentPlayer(room);

  setTimeout(() => {
    if (!room.started || currentPlayer(room)?.id !== player.id) return;

    const result = rollDice();
    room.lastRoll = result;
    recordRoll(room, result);
    log(room, `🎲 ${player.name} がサイコロを振りました：【${result}】`, "dice");

    if (result === 7) {
      const readyToMove = handleSevenRolled(room, player);
      if (!readyToMove) {
        broadcast(room);
        return;
      }
      finishCPUTurnAfterSeven(room, player);
      return;
    }

    produceResources(room, result);
    runCPUBuildAI(room, player);
    broadcast(room);

    setTimeout(() => {
      if (!room.started || currentPlayer(room)?.id !== player.id) return;
      nextTurn(room);
    }, 1300);

  }, 1000);
}

function createPlayer(id, name, isCPU = false, difficulty = null) {
  return {
    id,
    name,
    isCPU,
    disconnected: false,
    difficulty,
    resources: Object.fromEntries(RESOURCES.map(r => [r, 0])),
    devCards: [],
    devCardsPlayed: {
      knight: 0,
      road_building: 0,
      year_of_plenty: 0,
      monopoly: 0
    },
    knightsPlayed: 0
  };
}

function initNewGame(room) {
  room.started = true;
  room.phase = "setup";
  room.setupStep = 0;
  room.setupSubStep = "settlement";
  room.lastSetupVertex = null;
  room.freeRoadsLeft = 0;
  room.devDeck = shuffle(DEV_CARD_BAG);
  room.devPlayedThisTurn = false;
  room.longestRoadPlayer = null;
  room.longestRoadLength = 0;
  room.largestArmyPlayer = null;
  room.stealCandidates = [];
  room.discardPending = {};
  room.tradeOffer = null;
  room.winner = null;
  room.turn = 0;
  room.lastRoll = null;
  room.prevRoll = null;
  room.rollHistory = {};
  room.settlements = {};
  room.cities = {};
  room.roads = {};

  room.players.forEach(p => {
    p.resources = Object.fromEntries(RESOURCES.map(r => [r, 0]));
    p.devCards = [];
    p.devCardsPlayed = {
      knight: 0,
      road_building: 0,
      year_of_plenty: 0,
      monopoly: 0
    };
    p.knightsPlayed = 0;
  });

  const boardData = createBoard();
  room.board = boardData.hexes;
  room.harbors = boardData.harbors;
  room.edges = boardData.edges;

  room.logs = [];
  log(room, `🏝️ ゲーム開始（${room.targetPoints || 10}ポイント先取）！まずは初期開拓地と街道を2セットずつ配置します`, "system");
  log(room, `初期開拓地を配置してください：${currentPlayer(room).name}`, "build");
  broadcast(room);

  if (currentPlayer(room).isCPU) {
    scheduleCPUSetup(room);
  }
}

function reassignPlayerId(room, oldId, newId) {
  const player = room.players.find(p => p.id === oldId);
  if (!player) return;

  player.id = newId;
  player.disconnected = false;

  if (room.host === oldId) room.host = newId;
  if (room.longestRoadPlayer === oldId) room.longestRoadPlayer = newId;
  if (room.largestArmyPlayer === oldId) room.largestArmyPlayer = newId;

  Object.keys(room.settlements || {}).forEach(vId => {
    if (room.settlements[vId] === oldId) room.settlements[vId] = newId;
  });
  Object.keys(room.roads || {}).forEach(eId => {
    if (room.roads[eId] === oldId) room.roads[eId] = newId;
  });

  if (room.discardPending && room.discardPending[oldId]) {
    room.discardPending[newId] = room.discardPending[oldId];
    delete room.discardPending[oldId];
  }
  if (Array.isArray(room.stealCandidates)) {
    room.stealCandidates = room.stealCandidates.map(id => (id === oldId ? newId : id));
  }
  if (room.tradeOffer) {
    if (room.tradeOffer.fromId === oldId) room.tradeOffer.fromId = newId;
    if (room.tradeOffer.toId === oldId) room.tradeOffer.toId = newId;
  }
}

function leaveRoom(socket) {
  const room = getRoom(socket);
  if (!room) return;

  socketRooms.delete(socket.id);
  socket.leave(room.code);

  const player = room.players.find(p => p.id === socket.id);
  if (!player) return;

  if (room.started) {
    player.disconnected = true;
    log(room, `⚠️ ${player.name} の接続が切れました（同じ名前で再入室すると復帰できます）`, "system");

    const anyHumanOnline = room.players.some(p => !p.isCPU && !p.disconnected);
    if (!anyHumanOnline) {
      setTimeout(() => {
        const currentRoom = rooms.get(room.code);
        if (currentRoom && !currentRoom.players.some(p => !p.isCPU && !p.disconnected)) {
          rooms.delete(room.code);
        }
      }, 5 * 60 * 1000);
    }

    broadcast(room);
    return;
  }

  room.players = room.players.filter(p => p.id !== socket.id);
  room.orderDiceResults = [];

  if (room.players.length === 0) {
    rooms.delete(room.code);
    return;
  }

  if (room.host === socket.id) {
    room.host = room.players.find(p => !p.isCPU)?.id || null;
  }

  room.turn = 0;
  broadcast(room);
}

io.on("connection", socket => {
  socket.on("createRoom", ({ name }) => {
    if (getRoom(socket)) leaveRoom(socket);

    const code = makeCode();
    const room = {
      code,
      host: socket.id,
      started: false,
      targetPoints: 10,
      phase: "lobby",
      setupStep: 0,
      setupSubStep: "settlement",
      lastSetupVertex: null,
      freeRoadsLeft: 0,
      devDeck: [],
      devPlayedThisTurn: false,
      longestRoadPlayer: null,
      longestRoadLength: 0,
      largestArmyPlayer: null,
      stealCandidates: [],
      discardPending: {},
      tradeOffer: null,
      winner: null,
      orderDiceResults: [],
      players: [
        createPlayer(socket.id, String(name || "Player").slice(0, 16))
      ],
      board: [],
      harbors: [],
      edges: [],
      settlements: {},
      cities: {},
      roads: {},
      turn: 0,
      lastRoll: null,
      prevRoll: null,
      rollHistory: {},
      logs: []
    };
    log(room, "部屋を作成しました！", "system");

    rooms.set(code, room);
    socketRooms.set(socket.id, code);
    socket.join(code);

    socket.emit("joined", publicState(room));
    broadcast(room);
  });

  socket.on("joinRoom", ({ name, code }) => {
    if (getRoom(socket)) leaveRoom(socket);

    const cleanName = String(name || "Player").trim().slice(0, 16) || "Player";
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room) return socket.emit("errorMessage", "部屋が見つかりません");

    if (room.started) {
      const existing = room.players.find(p => !p.isCPU && p.name === cleanName);
      if (existing) {
        reassignPlayerId(room, existing.id, socket.id);
        socketRooms.set(socket.id, room.code);
        socket.join(room.code);
        log(room, `🔄 ${cleanName} が再接続してゲームに復帰しました！`, "system");
        socket.emit("joined", publicState(room));
        broadcast(room);
        return;
      }
      return socket.emit("errorMessage", "ゲーム開始済みです（復帰する場合は同じプレイヤー名で参加してください）");
    }

    if (room.players.length >= 6) return socket.emit("errorMessage", "部屋は満員です");

    room.players.push(createPlayer(socket.id, cleanName));
    room.orderDiceResults = [];

    socketRooms.set(socket.id, room.code);
    socket.join(room.code);

    socket.emit("joined", publicState(room));
    broadcast(room);
  });

  socket.on("setTargetPoints", ({ targetPoints }) => {
    const room = getRoom(socket);
    if (!room || room.host !== socket.id || room.started) return;

    const pts = Math.min(20, Math.max(5, Math.floor(Number(targetPoints) || 10)));
    room.targetPoints = pts;
    log(room, `🏆 勝利条件を「${pts}ポイント」に変更しました`, "system");
    broadcast(room);
  });

  socket.on("addCPU", ({ difficulty }) => {
    const room = getRoom(socket);
    if (!room || room.host !== socket.id || room.started) return;
    if (room.players.length >= 6) return socket.emit("errorMessage", "最大6人までです");

    const count = room.players.filter(p => p.isCPU).length;
    room.players.push(createPlayer(
      "CPU_" + room.code + "_" + count,
      "CPU " + (count + 1),
      true,
      ["easy", "normal", "smart"].includes(difficulty) ? difficulty : "smart"
    ));
    room.orderDiceResults = [];

    log(room, "CPUを追加しました", "system");
    broadcast(room);
  });

  socket.on("removeCPU", () => {
    const room = getRoom(socket);
    if (!room || room.host !== socket.id || room.started) return;

    const index = room.players.map(p => p.isCPU).lastIndexOf(true);
    if (index !== -1) {
      room.players.splice(index, 1);
      room.orderDiceResults = [];
      log(room, "CPUを削除しました", "system");
    }
    broadcast(room);
  });

  // ゲーム開始前限定：ダイスで順番を決める（タイブレーク対応）
  socket.on("rollTurnOrder", () => {
    const room = getRoom(socket);
    if (!room || room.host !== socket.id || room.started) return;
    if (room.players.length < 2) return socket.emit("errorMessage", "2人以上必要です");

    const entries = room.players.map(p => ({
      player: p,
      d1: Math.ceil(Math.random() * 6),
      d2: Math.ceil(Math.random() * 6),
      tieBreaker: Math.random()
    }));

    entries.sort((a, b) => {
      const sumA = a.d1 + a.d2;
      const sumB = b.d1 + b.d2;
      if (sumB !== sumA) return sumB - sumA;
      return b.tieBreaker - a.tieBreaker;
    });

    room.players = entries.map(e => e.player);
    room.turn = 0;
    room.orderDiceResults = entries.map((e, idx) => ({
      rank: idx + 1,
      id: e.player.id,
      name: e.player.name,
      d1: e.d1,
      d2: e.d2,
      total: e.d1 + e.d2
    }));

    const summary = room.orderDiceResults
      .map(r => `${r.rank}番:${r.name}(${r.total})`)
      .join(" → ");
    log(room, `🎲 ダイスで手番順を決定しました！ ${summary}`, "dice");
    broadcast(room);
  });

  socket.on("startGame", () => {
    const room = getRoom(socket);
    if (!room || room.host !== socket.id || room.started) return;
    if (room.players.length < 2) return socket.emit("errorMessage", "2人以上必要です");

    initNewGame(room);
  });

  socket.on("rematchGame", () => {
    const room = getRoom(socket);
    if (!room || room.host !== socket.id || room.phase !== "gameover") return;

    initNewGame(room);
  });

  socket.on("buyDevCard", () => {
    const room = getRoom(socket);
    if (!room || !room.started || room.phase !== "main") return;

    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;
    if (room.lastRoll === null) return socket.emit("errorMessage", "先にサイコロを振ってください");
    if (room.devDeck.length === 0) return socket.emit("errorMessage", "発展カードの山札がありません");

    const r = player.resources;
    if (r.sheep < 1 || r.wheat < 1 || r.ore < 1) {
      return socket.emit("errorMessage", "資源が足りません（羊毛1・小麦1・鉱石1が必要）");
    }

    r.sheep--; r.wheat--; r.ore--;
    const cardType = room.devDeck.pop();
    player.devCards.push({ type: cardType, boughtThisTurn: true });
    log(room, `🃏 ${player.name} が発展カードを1枚引きました（残り${room.devDeck.length}枚）`, "dev");

    checkVictory(room);
    broadcast(room);
  });

  socket.on("playDevCard", ({ cardIndex, res1, res2, resource }) => {
    const room = getRoom(socket);
    if (!room || !room.started || room.phase !== "main") return;

    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;
    if (room.devPlayedThisTurn) return socket.emit("errorMessage", "発展カードは1ターンに1枚までしか使えません");

    const idx = Number(cardIndex);
    const card = player.devCards?.[idx];
    if (!card) return;
    if (card.boughtThisTurn) return socket.emit("errorMessage", "引いたばかりのターンは使えません");
    if (card.type === "victory_point") return;

    if (card.type === "knight") {
      player.devCards.splice(idx, 1);
      player.knightsPlayed++;
      player.devCardsPlayed.knight++;
      room.devPlayedThisTurn = true;
      room.phase = "robber";
      log(room, `⚔️ ${player.name} が騎士カードを使用！（累計${player.knightsPlayed}枚目）移動先のタイルをクリックして盗賊を動かしてください`, "dev");
      updateLargestArmy(room);
      checkVictory(room);
      broadcast(room);
      return;
    }

    if (card.type === "road_building") {
      player.devCards.splice(idx, 1);
      player.devCardsPlayed.road_building++;
      room.devPlayedThisTurn = true;
      room.freeRoadsLeft = 2;
      room.phase = "free_roads";
      log(room, `🛣️ ${player.name} が「街道建設」を使用！無料で街道を2本引けます`, "dev");
      broadcast(room);
      return;
    }

    if (card.type === "year_of_plenty") {
      if (!RESOURCES.includes(res1) || !RESOURCES.includes(res2)) return;
      player.devCards.splice(idx, 1);
      player.devCardsPlayed.year_of_plenty++;
      room.devPlayedThisTurn = true;
      player.resources[res1]++;
      player.resources[res2]++;
      log(room, `🎁 ${player.name} が「発見」を使用し、${RESOURCE_LABELS[res1]} と ${RESOURCE_LABELS[res2]} を1枚ずつ獲得しました！`, "dev");
      broadcast(room);
      return;
    }

    if (card.type === "monopoly") {
      if (!RESOURCES.includes(resource)) return;
      player.devCards.splice(idx, 1);
      player.devCardsPlayed.monopoly++;
      room.devPlayedThisTurn = true;

      let totalStolen = 0;
      for (const other of room.players) {
        if (other.id === player.id) continue;
        const count = other.resources[resource] || 0;
        if (count > 0) {
          other.resources[resource] = 0;
          totalStolen += count;
        }
      }
      player.resources[resource] += totalStolen;
      log(room, `💰 ${player.name} が「独占」を発動！全員から ${RESOURCE_LABELS[resource]} を合計 ${totalStolen}枚 奪いました！`, "dev");
      broadcast(room);
    }
  });

  socket.on("discardResources", ({ counts }) => {
    const room = getRoom(socket);
    if (!room || !room.started || room.phase !== "robber_discard") return;

    const required = room.discardPending?.[socket.id];
    if (!required) return;

    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;

    let totalSelected = 0;
    for (const r of RESOURCES) {
      const amount = Math.max(0, Math.floor(Number(counts?.[r]) || 0));
      if (amount > player.resources[r]) {
        return socket.emit("errorMessage", "所持している枚数以上は捨てられません");
      }
      totalSelected += amount;
    }

    if (totalSelected !== required) {
      return socket.emit("errorMessage", `合計ちょうど ${required}枚 選んでください（現在 ${totalSelected}枚）`);
    }

    for (const r of RESOURCES) {
      const amount = Math.max(0, Math.floor(Number(counts?.[r]) || 0));
      player.resources[r] -= amount;
    }

    delete room.discardPending[socket.id];
    log(room, `🗑️ ${player.name} が資源を ${required}枚 捨てました`, "robber");

    if (Object.keys(room.discardPending).length === 0) {
      room.phase = "robber";
      const mover = currentPlayer(room);
      if (mover.isCPU) {
        finishCPUTurnAfterSeven(room, mover);
        return;
      } else {
        log(room, `♟️ ${mover.name} は移動先のタイルをクリックして盗賊を動かしてください`, "robber");
      }
    }

    broadcast(room);
  });

  socket.on("buildSettlement", ({ vertexId }) => {
    const room = getRoom(socket);
    if (!room || !room.started) return;

    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;

    const vId = Number(vertexId);
    if (Number.isNaN(vId) || vId < 0 || vId >= 54) return;

    if (room.phase === "setup") {
      if (room.setupSubStep !== "settlement") {
        return socket.emit("errorMessage", "今は今置いた開拓地の隣に「街道（辺）」を置いてください");
      }

      if (!canBuildSettlementAt(room, vId, player.id, true)) {
        return socket.emit("errorMessage", "そこには建てられません（他の開拓地と近すぎます）");
      }

      room.settlements[vId] = player.id;
      room.setupSubStep = "road";
      room.lastSetupVertex = vId;
      log(room, `🏠 ${player.name} が初期開拓地を建てました（続けて隣の辺に道を置いてください）`, "build");

      if (room.setupStep >= room.players.length) {
        grantInitialResources(room, player, vId);
      }

      broadcast(room);
      return;
    }

    if (room.phase === "main") {
      if (room.lastRoll === null) {
        return socket.emit("errorMessage", "先にサイコロを振ってください");
      }

      const r = player.resources;
      const counts = getPieceCounts(room, player.id);

      if (room.settlements[vId] === player.id) {
        if (room.cities[vId]) {
          return socket.emit("errorMessage", "すでに都市になっています");
        }
        if (counts.cities >= MAX_CITIES) {
          return socket.emit("errorMessage", `都市の所持上限（${MAX_CITIES}個）に達しています`);
        }
        if (r.wheat < 2 || r.ore < 3) {
          return socket.emit("errorMessage", "都市への進化には「小麦2・鉱石3」が必要です");
        }

        r.wheat -= 2; r.ore -= 3;
        room.cities[vId] = true;
        log(room, `🏰 ${player.name} が開拓地を都市へアップグレードしました！`, "build");

        checkVictory(room);
        broadcast(room);
        return;
      }

      if (counts.settlements >= MAX_SETTLEMENTS) {
        return socket.emit("errorMessage", `開拓地の所持上限（${MAX_SETTLEMENTS}個）に達しています（都市に進化すると枠が空きます）`);
      }
      if (r.wood < 1 || r.brick < 1 || r.wheat < 1 || r.sheep < 1) {
        return socket.emit("errorMessage", "資源が足りません（木材1・レンガ1・小麦1・羊毛1が必要）");
      }

      if (!canBuildSettlementAt(room, vId, player.id, false)) {
        return socket.emit("errorMessage", "自分の道がつながっていて、隣に開拓地がない頂点にのみ建てられます");
      }

      r.wood--; r.brick--; r.wheat--; r.sheep--;
      room.settlements[vId] = player.id;
      log(room, `🏠 ${player.name} が新しい開拓地を建設しました！`, "build");

      updateLongestRoad(room);
      checkVictory(room);
      broadcast(room);
    }
  });

  socket.on("buildRoad", ({ edgeId }) => {
    const room = getRoom(socket);
    if (!room || !room.started) return;

    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;

    const eId = Number(edgeId);
    if (Number.isNaN(eId)) return;

    const counts = getPieceCounts(room, player.id);

    if (room.phase === "setup") {
      if (room.setupSubStep !== "road") {
        return socket.emit("errorMessage", "先に頂点（白い丸）をクリックして開拓地を置いてください");
      }

      if (!canBuildRoadAt(room, eId, player.id, room.lastSetupVertex)) {
        return socket.emit("errorMessage", "今置いた開拓地に接している辺を選んでください");
      }

      room.roads[eId] = player.id;
      log(room, `🛣️ ${player.name} が初期街道を配置しました`, "build");
      advanceSetupTurn(room);
      broadcast(room);
      return;
    }

    if (room.phase === "free_roads") {
      if (counts.roads >= MAX_ROADS) {
        room.freeRoadsLeft = 0;
        room.phase = "main";
        broadcast(room);
        return socket.emit("errorMessage", `街道の所持上限（${MAX_ROADS}本）に達しているため終了します`);
      }

      if (!canBuildRoadAt(room, eId, player.id, null)) {
        return socket.emit("errorMessage", "自分の開拓地や道につながっている辺にのみ建設できます");
      }

      room.roads[eId] = player.id;
      room.freeRoadsLeft--;
      log(room, `🛣️ ${player.name} が街道建設カードで道を配置しました（残り${room.freeRoadsLeft}本）`, "build");
      updateLongestRoad(room);
      checkVictory(room);

      if ((room.freeRoadsLeft <= 0 || counts.roads + 1 >= MAX_ROADS) && room.phase !== "gameover") {
        room.freeRoadsLeft = 0;
        room.phase = "main";
      }
      broadcast(room);
      return;
    }

    if (room.phase === "main") {
      if (room.lastRoll === null) {
        return socket.emit("errorMessage", "先にサイコロを振ってください");
      }

      if (counts.roads >= MAX_ROADS) {
        return socket.emit("errorMessage", `街道の所持上限（${MAX_ROADS}本）に達しています`);
      }

      const r = player.resources;
      if (r.wood < 1 || r.brick < 1) {
        return socket.emit("errorMessage", "資源が足りません（木材1・レンガ1が必要）");
      }

      if (!canBuildRoadAt(room, eId, player.id, null)) {
        return socket.emit("errorMessage", "自分の開拓地や道につながっている辺にのみ建設できます");
      }

      r.wood--; r.brick--;
      room.roads[eId] = player.id;
      log(room, `🛣️ ${player.name} が街道を建設しました！`, "build");

      updateLongestRoad(room);
      checkVictory(room);
      broadcast(room);
    }
  });

  socket.on("moveRobber", ({ hexId }) => {
    const room = getRoom(socket);
    if (!room || !room.started || room.phase !== "robber") return;

    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;

    if (!moveRobberToHex(room, Number(hexId), player)) {
      return socket.emit("errorMessage", "現在盗賊がいる場所とは別のタイルを選んでください");
    }

    broadcast(room);
  });

  socket.on("stealFromPlayer", ({ targetId }) => {
    const room = getRoom(socket);
    if (!room || !room.started || room.phase !== "robber_steal") return;

    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;

    if (!room.stealCandidates.includes(targetId)) {
      return socket.emit("errorMessage", "そのプレイヤーからは奪えません");
    }

    const victim = room.players.find(p => p.id === targetId);
    if (victim) {
      stealOneResourceFrom(room, player, victim);
    }

    room.stealCandidates = [];
    room.phase = "main";
    broadcast(room);
  });

  socket.on("tradeBank", ({ give, get }) => {
    const room = getRoom(socket);
    if (!room || !room.started || room.phase !== "main") return;

    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;

    if (room.lastRoll === null) {
      return socket.emit("errorMessage", "先にサイコロを振ってください");
    }

    if (!RESOURCES.includes(give) || !RESOURCES.includes(get) || give === get) {
      return socket.emit("errorMessage", "異なる資源を選択してください");
    }

    const rate = getTradeRate(room, player.id, give);
    if (player.resources[give] < rate) {
      return socket.emit("errorMessage", `${RESOURCE_LABELS[give]} が ${rate}枚 必要です（現在 ${player.resources[give]}枚）`);
    }

    player.resources[give] -= rate;
    player.resources[get] += 1;
    log(room, `🚢 ${player.name} が銀行・港貿易（${rate}:1）で ${RESOURCE_LABELS[give]}×${rate} ▶ ${RESOURCE_LABELS[get]}×1 と交換しました！`, "trade");
    broadcast(room);
  });

  // 自由な資源交換（0枚・複数種対応）
  socket.on("proposeTrade", ({ toId, giveBundle, getBundle }) => {
    const room = getRoom(socket);
    if (!room || !room.started || room.phase !== "main") return;

    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;
    if (room.lastRoll === null) return socket.emit("errorMessage", "先にサイコロを振ってください");
    if (room.tradeOffer) return socket.emit("errorMessage", "すでに交換を提案中です");

    const target = room.players.find(p => p.id === toId);
    if (!target || target.id === player.id) return;

    const cleanGive = {};
    const cleanGet = {};
    let totalGive = 0;
    let totalGet = 0;

    for (const r of RESOURCES) {
      const g = Math.max(0, Math.floor(Number(giveBundle?.[r]) || 0));
      const t = Math.max(0, Math.floor(Number(getBundle?.[r]) || 0));
      if (g > player.resources[r]) {
        return socket.emit("errorMessage", `渡す資源（${RESOURCE_LABELS[r]}）の所持数が足りません`);
      }
      cleanGive[r] = g;
      cleanGet[r] = t;
      totalGive += g;
      totalGet += t;
    }

    if (totalGive === 0 && totalGet === 0) {
      return socket.emit("errorMessage", "渡す資源または欲しい資源を1枚以上指定してください");
    }

    const giveText = formatResBundle(cleanGive);
    const getText = formatResBundle(cleanGet);

    if (target.isCPU) {
      for (const r of RESOURCES) {
        if (target.resources[r] < cleanGet[r]) {
          return socket.emit("errorMessage", `${target.name} はその資源を持っていません`);
        }
      }
      // CPUは「もらう枚数 > 渡す枚数」なら承諾（0枚要求も承諾）
      if (totalGive > totalGet || totalGet === 0) {
        for (const r of RESOURCES) {
          player.resources[r] = player.resources[r] - cleanGive[r] + cleanGet[r];
          target.resources[r] = target.resources[r] - cleanGet[r] + cleanGive[r];
        }
        log(room, `🤝 交換成立：${player.name}［渡:${giveText}］⇄ ${target.name}［渡:${getText}］`, "trade");
      } else {
        log(room, `❌ ${target.name} は交換提案を断りました`, "trade");
      }
      broadcast(room);
      return;
    }

    room.tradeOffer = {
      fromId: player.id,
      toId: target.id,
      giveBundle: cleanGive,
      getBundle: cleanGet
    };
    log(room, `🤝 ${player.name} が ${target.name} に交換を提案［渡:${giveText} ⇄ 求:${getText}］`, "trade");
    broadcast(room);
  });

  socket.on("respondTrade", ({ accept }) => {
    const room = getRoom(socket);
    if (!room || !room.tradeOffer) return;

    const offer = room.tradeOffer;
    if (socket.id !== offer.toId && socket.id !== offer.fromId) return;

    const fromP = room.players.find(p => p.id === offer.fromId);
    const toP = room.players.find(p => p.id === offer.toId);

    if (accept && socket.id === offer.toId && fromP && toP) {
      for (const r of RESOURCES) {
        if (
          fromP.resources[r] < (offer.giveBundle[r] || 0) ||
          toP.resources[r] < (offer.getBundle[r] || 0)
        ) {
          room.tradeOffer = null;
          broadcast(room);
          return socket.emit("errorMessage", "どちらかの資源が足りなくなったため交換できませんでした");
        }
      }

      for (const r of RESOURCES) {
        const g = offer.giveBundle[r] || 0;
        const t = offer.getBundle[r] || 0;
        fromP.resources[r] = fromP.resources[r] - g + t;
        toP.resources[r] = toP.resources[r] - t + g;
      }

      const giveText = formatResBundle(offer.giveBundle);
      const getText = formatResBundle(offer.getBundle);
      log(room, `🤝 交換成立：${fromP.name}［渡:${giveText}］⇄ ${toP.name}［渡:${getText}］`, "trade");
    } else {
      log(room, `❌ 資源交換はキャンセル・拒否されました`, "trade");
    }

    room.tradeOffer = null;
    broadcast(room);
  });

  socket.on("rollDice", () => {
    const room = getRoom(socket);
    if (!room || !room.started || room.phase !== "main") return;

    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;
    if (room.lastRoll !== null) return;

    const result = rollDice();
    room.lastRoll = result;
    recordRoll(room, result);
    log(room, `🎲 ${player.name} がサイコロを振りました：【${result}】`, "dice");

    if (result === 7) {
      const readyToMove = handleSevenRolled(room, player);
      if (readyToMove) {
        log(room, `♟️ 7が出ました！${player.name} は移動先のタイルをクリックして盗賊を動かしてください`, "robber");
      }
    } else {
      produceResources(room, result);
    }

    broadcast(room);
  });

  socket.on("endTurn", () => {
    const room = getRoom(socket);
    if (!room || !room.started || room.phase !== "main" || room.lastRoll === null) return;

    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;

    nextTurn(room);
  });

  socket.on("disconnect", () => {
    leaveRoom(socket);
  });
});

app.get("/health", (req, res) => {
  res.json({ status: "OK", game: "Online Catan" });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, "0.0.0.0", () => {
  console.log(`🏝️ ONLINE CATAN 起動！ポート: ${PORT}`);
});