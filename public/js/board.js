console.log("board.js 読み込み成功！");

function getBoardGeometry(sea, hexes) {
  const vertices = new Map();
  hexes.forEach(hex => {
    (hex.corners || []).forEach(v => vertices.set(v.id, v));
  });

  const allVertices = Array.from(vertices.values());
  if (allVertices.length === 0) return null;

  const minX = Math.min(...allVertices.map(v => v.x));
  const maxX = Math.max(...allVertices.map(v => v.x));
  const minY = Math.min(...allVertices.map(v => v.y));
  const maxY = Math.max(...allVertices.map(v => v.y));

  const hexGrid = sea.querySelector(".hexGrid");
  if (!hexGrid) return null;

  const seaRect = sea.getBoundingClientRect();
  const gridRect = hexGrid.getBoundingClientRect();

  return {
    vertices,
    allVertices,
    minX,
    maxX,
    minY,
    maxY,
    offsetLeft: gridRect.left - seaRect.left,
    offsetTop: gridRect.top - seaRect.top,
    width: gridRect.width,
    height: gridRect.height
  };
}

// 港と桟橋ラインを表示する
function renderHarbors(sea, hexes, harbors, icons) {
  const layer = sea.querySelector(".harborLayer");
  if (!layer) return;
  layer.innerHTML = "";

  if (!Array.isArray(hexes) || !Array.isArray(harbors) || hexes.length === 0) return;
  const geo = getBoardGeometry(sea, hexes);
  if (!geo) return;

  const boardCenterX = (geo.minX + geo.maxX) / 2;
  const boardCenterY = (geo.minY + geo.maxY) / 2;

  harbors.forEach(harbor => {
    const a = geo.vertices.get(harbor.vertices[0]);
    const b = geo.vertices.get(harbor.vertices[1]);
    if (!a || !b) return;

    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;

    let nx = -(b.y - a.y);
    let ny = b.x - a.x;
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;

    if (nx * (midX - boardCenterX) + ny * (midY - boardCenterY) < 0) {
      nx = -nx;
      ny = -ny;
    }

    const harborX = midX + nx * 0.78;
    const harborY = midY + ny * 0.78;

    const hPx = geo.offsetLeft + geo.width * ((harborX - geo.minX) / (geo.maxX - geo.minX));
    const hPy = geo.offsetTop + geo.height * ((harborY - geo.minY) / (geo.maxY - geo.minY));

    [a, b].forEach(v => {
      const vPx = geo.offsetLeft + geo.width * ((v.x - geo.minX) / (geo.maxX - geo.minX));
      const vPy = geo.offsetTop + geo.height * ((v.y - geo.minY) / (geo.maxY - geo.minY));

      const dist = Math.hypot(vPx - hPx, vPy - hPy);
      const angle = Math.atan2(vPy - hPy, vPx - hPx) * 180 / Math.PI;

      const dock = document.createElement("div");
      dock.className = "harborDock";
      dock.style.left = `${(hPx + vPx) / 2}px`;
      dock.style.top = `${(hPy + vPy) / 2}px`;
      dock.style.width = `${dist}px`;
      dock.style.transform = `translate(-50%, -50%) rotate(${angle}deg)`;
      layer.appendChild(dock);
    });

    const marker = document.createElement("div");
    marker.className = "harbor";
    marker.textContent =
      harbor.type === "3:1"
        ? "3:1"
        : (icons[harbor.type] || harbor.type);

    marker.style.left = `${hPx}px`;
    marker.style.top = `${hPy}px`;

    layer.appendChild(marker);
  });
}

// 72本の辺（街道＋ハイライト）を表示する
function renderEdges(sea, hexes, edges = [], roads = {}, players = [], buildableEdgeIds = new Set(), onEdgeClick = null) {
  const layer = sea.querySelector(".edgeLayer");
  if (!layer) return;
  layer.innerHTML = "";

  if (!Array.isArray(hexes) || hexes.length === 0) return;
  const geo = getBoardGeometry(sea, hexes);
  if (!geo) return;

  edges.forEach(edge => {
    const a = geo.vertices.get(edge.from);
    const b = geo.vertices.get(edge.to);
    if (!a || !b) return;

    const ax = geo.offsetLeft + geo.width * ((a.x - geo.minX) / (geo.maxX - geo.minX));
    const ay = geo.offsetTop + geo.height * ((a.y - geo.minY) / (geo.maxY - geo.minY));
    const bx = geo.offsetLeft + geo.width * ((b.x - geo.minX) / (geo.maxX - geo.minX));
    const by = geo.offsetTop + geo.height * ((b.y - geo.minY) / (geo.maxY - geo.minY));

    const midX = (ax + bx) / 2;
    const midY = (ay + by) / 2;
    const length = Math.hypot(bx - ax, by - ay);
    const angleDeg = Math.atan2(by - ay, bx - ax) * 180 / Math.PI;

    const ownerId = roads[edge.id];
    const owner = ownerId ? players.find(p => p.id === ownerId) : null;

    const bar = document.createElement("button");
    bar.type = "button";
    bar.style.left = `${midX}px`;
    bar.style.top = `${midY}px`;
    bar.style.width = `${Math.max(16, length - 14)}px`;
    bar.style.transform = `translate(-50%, -50%) rotate(${angleDeg}deg)`;

    if (owner) {
      bar.className = "edge road";
      bar.style.background = owner.color || "#e53935";
      bar.title = `${owner.name} の街道`;
    } else {
      const canBuild = buildableEdgeIds.has(edge.id);
      bar.className = `edge ${canBuild ? "buildableEdge" : ""}`;
      bar.title = `辺 #${edge.id} に街道を建てる`;
      if (typeof onEdgeClick === "function") {
        bar.onclick = () => onEdgeClick(edge.id);
      }
    }

    layer.appendChild(bar);
  });
}

// 54個の頂点と、開拓地・都市・ハイライトを表示する
function renderVertices(
  sea,
  hexes,
  settlements = {},
  cities = {},
  players = [],
  buildableVertexIds = new Set(),
  upgradableVertexIds = new Set(),
  onVertexClick = null
) {
  const layer = sea.querySelector(".vertexLayer");
  if (!layer) return;
  layer.innerHTML = "";

  if (!Array.isArray(hexes) || hexes.length === 0) return;
  const geo = getBoardGeometry(sea, hexes);
  if (!geo) return;

  geo.allVertices.forEach(v => {
    const ratioX = (v.x - geo.minX) / (geo.maxX - geo.minX);
    const ratioY = (v.y - geo.minY) / (geo.maxY - geo.minY);

    const pixelX = geo.offsetLeft + geo.width * ratioX;
    const pixelY = geo.offsetTop + geo.height * ratioY;

    const ownerId = settlements[v.id];
    const owner = ownerId ? players.find(p => p.id === ownerId) : null;
    const isCity = !!cities[v.id];

    const dot = document.createElement("button");
    dot.type = "button";
    dot.style.left = `${pixelX}px`;
    dot.style.top = `${pixelY}px`;

    if (owner) {
      const canUpgrade = !isCity && upgradableVertexIds.has(v.id);
      dot.className = `vertex ${isCity ? "city" : "settlement"} ${canUpgrade ? "upgradable" : ""}`;
      dot.style.background = owner.color || "#e53935";
      dot.textContent = isCity ? "🏰" : "🏠";
      dot.title = isCity
        ? `${owner.name} の都市（資源2倍）`
        : canUpgrade
          ? `${owner.name} の開拓地（クリックで都市へ進化！）`
          : `${owner.name} の開拓地`;

      if (typeof onVertexClick === "function") {
        dot.onclick = () => onVertexClick(v.id);
      }
    } else {
      const canBuild = buildableVertexIds.has(v.id);
      dot.className = `vertex ${canBuild ? "buildableVertex" : ""}`;
      dot.title = `頂点 #${v.id} に開拓地を建てる`;
      if (typeof onVertexClick === "function") {
        dot.onclick = () => onVertexClick(v.id);
      }
    }

    layer.appendChild(dot);
  });
}