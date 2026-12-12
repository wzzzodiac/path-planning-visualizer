const $ = id => document.getElementById(id);

const gridEl = $('grid');
const algorithmEl = $('algorithm');
const brushEl = $('brush');
const speedEl = $('speed');
const speedValueEl = $('speedValue');
const diagonalToggle = $('diagonalToggle');

const runBtn = $('runBtn');
const clearPathBtn = $('clearPathBtn');
const clearWallsBtn = $('clearWallsBtn');
const mazeBtn = $('mazeBtn');
const terrainBtn = $('terrainBtn');
const resetBtn = $('resetBtn');

const statNodes = $('statNodes');
const statLength = $('statLength');
const statCost = $('statCost');
const statTime = $('statTime');
const statMovement = $('statMovement');
const statusBox = $('statusBox');
const infoTitle = $('infoTitle');
const infoText = $('infoText');
const infoSimple = $('infoSimple');

const ROWS = 24;
const COLS = 38;
const DEFAULT_START = { r: 12, c: 5 };
const DEFAULT_GOAL = { r: 12, c: 32 };

let start = { ...DEFAULT_START };
let goal = { ...DEFAULT_GOAL };
let walls = new Set();
let terrain = new Map();
let visitedCells = new Set();
let pathCells = new Set();
let isRunning = false;
let searchToken = 0, animationPaused = false;
let latestPath = [];
let pointerDown = false;
let draggedPoint = null;
let lastPaintedKey = null;

const algorithms = {
  astar: {
    title: 'A* Search',
    text: 'A* estimates the cost left to find the cheapest route.',
    simple: '8 so far + about 12 left ≈ 20 total.'
  },
  dijkstra: {
    title: 'Dijkstra',
    text: 'Dijkstra checks the cheapest paths first. It finds the lowest cost.',
    simple: 'Three steps at 1 each come before one step at 4.'
  },
  greedy: {
    title: 'Greedy Best-First',
    text: 'Greedy heads for the goal and ignores cost. It can miss cheaper paths.',
    simple: 'One step at 8 can cost more than three at 1.'
  }
};

function key(r, c) { return `${r},${c}`; }
function parseKey(k) { const [r, c] = k.split(',').map(Number); return { r, c }; }
function same(a, b) { return a.r === b.r && a.c === b.c; }
function inBounds(r, c) { return r >= 0 && r < ROWS && c >= 0 && c < COLS; }
function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function terrainCost(r, c) { return terrain.get(key(r, c)) || 1; }

function heuristic(a, b) {
  const dx = Math.abs(a.c - b.c);
  const dy = Math.abs(a.r - b.r);
  if (!diagonalToggle.checked) return dx + dy;
  const diagonal = Math.min(dx, dy);
  const straight = Math.max(dx, dy) - diagonal;
  return diagonal * Math.SQRT2 + straight;
}

function createGrid() {
  gridEl.style.gridTemplateColumns = `repeat(${COLS}, 1fr)`;
  gridEl.style.gridTemplateRows = `repeat(${ROWS}, 1fr)`;
  gridEl.innerHTML = '';

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset.r = r;
      cell.dataset.c = c;
      cell.addEventListener('pointerdown', onPointerDown);
      cell.addEventListener('pointerenter', onPointerEnter);
      cell.addEventListener('contextmenu', onContextMenu);
      gridEl.appendChild(cell);
    }
  }

  window.addEventListener('pointerup', finishPointerAction);
  window.addEventListener('pointercancel', finishPointerAction);
  renderGrid();
}

function finishPointerAction() {
  pointerDown = false;
  draggedPoint = null;
  lastPaintedKey = null;
}

function getCell(r, c) { return gridEl.children[r * COLS + c]; }

function renderGrid() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = getCell(r, c);
      const k = key(r, c);
      cell.className = 'cell';
      if (walls.has(k)) cell.classList.add('wall');
      else if (terrain.get(k) === 4) cell.classList.add('rough');
      else if (terrain.get(k) === 8) cell.classList.add('heavy');
      if (visitedCells.has(k)) cell.classList.add('visited');
      if (pathCells.has(k)) cell.classList.add('path');
      if (same({ r, c }, start)) cell.classList.add('start');
      if (same({ r, c }, goal)) cell.classList.add('goal');
    }
  }
  window.atlas3D?.sync(plannerState());
}

function resetStats() {
  statNodes.textContent = '0';
  statLength.textContent = '0';
  statCost.textContent = '0';
  statTime.textContent = '0 ms';
}

function clearSearchVisualization() {
  latestPath = [];
  visitedCells.clear();
  pathCells.clear();
  resetStats();
  renderGrid();
}

function onPointerDown(e) {
  if (isRunning) return;
  e.preventDefault();
  const r = Number(e.currentTarget.dataset.r);
  const c = Number(e.currentTarget.dataset.c);
  const p = { r, c };
  pointerDown = true;
  clearSearchVisualization();

  if (same(p, start)) { draggedPoint = 'start'; return; }
  if (same(p, goal)) { draggedPoint = 'goal'; return; }

  paintCell(r, c, brushEl.value);
}

function onPointerEnter(e) {
  if (!pointerDown || isRunning) return;
  const r = Number(e.currentTarget.dataset.r);
  const c = Number(e.currentTarget.dataset.c);
  const p = { r, c };

  if (draggedPoint) {
    const k = key(r, c);
    if (walls.has(k)) return;
    if (draggedPoint === 'start' && same(p, goal)) return;
    if (draggedPoint === 'goal' && same(p, start)) return;
    if (draggedPoint === 'start') start = p;
    else goal = p;
    terrain.delete(k);
    renderGrid();
    return;
  }

  paintCell(r, c, brushEl.value);
}

function onContextMenu(e) {
  e.preventDefault();
  if (isRunning) return;
  const r = Number(e.currentTarget.dataset.r);
  const c = Number(e.currentTarget.dataset.c);
  eraseCell(r, c);
  clearSearchVisualization();
}

function eraseCell(r, c) {
  const p = { r, c };
  if (same(p, start) || same(p, goal)) return;
  const k = key(r, c);
  walls.delete(k);
  terrain.delete(k);
  renderGrid();
}

function paintCell(r, c, brush) {
  const p = { r, c };
  if (same(p, start) || same(p, goal)) return;
  const k = key(r, c);
  if (k === lastPaintedKey) return;
  lastPaintedKey = k;

  if (brush === 'erase') {
    walls.delete(k);
    terrain.delete(k);
  } else if (brush === 'wall') {
    terrain.delete(k);
    walls.add(k);
  } else {
    walls.delete(k);
    terrain.set(k, brush === 'rough' ? 4 : 8);
  }
  renderGrid();
}

function getNeighbors(node) {
  const orthogonal = [[1,0],[-1,0],[0,1],[0,-1]];
  const diagonal = [[1,1],[1,-1],[-1,1],[-1,-1]];
  const dirs = diagonalToggle.checked ? [...orthogonal, ...diagonal] : orthogonal;
  const out = [];

  for (const [dr, dc] of dirs) {
    const r = node.r + dr;
    const c = node.c + dc;
    if (!inBounds(r, c) || walls.has(key(r, c))) continue;

    const isDiagonal = dr !== 0 && dc !== 0;
    if (isDiagonal) {
      const sideA = key(node.r + dr, node.c);
      const sideB = key(node.r, node.c + dc);
      if (walls.has(sideA) || walls.has(sideB)) continue;
    }

    const distance = isDiagonal ? Math.SQRT2 : 1;
    out.push({ r, c, stepCost: distance * terrainCost(r, c) });
  }
  return out;
}

function reconstructPath(cameFrom, endKey) {
  const path = [];
  let current = endKey;
  const startKey = key(start.r, start.c);
  while (current && current !== startKey) {
    path.push(parseKey(current));
    current = cameFrom.get(current);
  }
  path.reverse();
  return path;
}

function runSearch(type) {
  const startKey = key(start.r, start.c);
  const goalKey = key(goal.r, goal.c);
  const open = [{ ...start, priority: 0 }];
  const cameFrom = new Map();
  const gScore = new Map([[startKey, 0]]);
  const closed = new Set();
  const explorationOrder = [];

  while (open.length) {
    open.sort((a, b) => a.priority - b.priority);
    const current = open.shift();
    const ck = key(current.r, current.c);
    if (closed.has(ck)) continue;
    closed.add(ck);

    if (ck !== startKey) explorationOrder.push({ r: current.r, c: current.c });
    if (ck === goalKey) {
      return {
        found: true,
        explorationOrder,
        path: reconstructPath(cameFrom, goalKey),
        cost: gScore.get(goalKey) || 0
      };
    }

    for (const neighbor of getNeighbors(current)) {
      const nk = key(neighbor.r, neighbor.c);
      if (closed.has(nk)) continue;

      const tentativeG = (gScore.get(ck) ?? Infinity) + neighbor.stepCost;
      if (tentativeG < (gScore.get(nk) ?? Infinity)) {
        cameFrom.set(nk, ck);
        gScore.set(nk, tentativeG);

        let priority;
        if (type === 'dijkstra') priority = tentativeG;
        else if (type === 'greedy') priority = heuristic(neighbor, goal);
        else priority = tentativeG + heuristic(neighbor, goal);

        open.push({ r: neighbor.r, c: neighbor.c, priority });
      }
    }
  }

  return { found: false, explorationOrder, path: [], cost: Infinity };
}

function animationDelay() {
  return ({ 1: 65, 2: 35, 3: 18, 4: 7, 5: 0 })[Number(speedEl.value)];
}

async function animateResult(result, token) {
  const delay = animationDelay();
  for (let i = 0; i < result.explorationOrder.length; i++) {
    if (!await animationGate(token)) return;
    const p = result.explorationOrder[i];
    if (!same(p, goal)) visitedCells.add(key(p.r, p.c));
    statNodes.textContent = String(i + 1);
    if (delay === 0) {
      if (i % 70 === 0) { renderGrid(); await sleep(0); }
    } else {
      renderGrid();
      await sleep(delay);
    }
  }
  renderGrid();

  if (!result.found) return;
  for (const p of result.path) {
    if (!await animationGate(token)) return;
    if (!same(p, goal)) pathCells.add(key(p.r, p.c));
    renderGrid();
    if (delay > 0) await sleep(Math.max(8, delay));
  }
}

async function run() {
  if (isRunning) return;
  const token = ++searchToken;
  animationPaused = false;
  isRunning = true;
  setControlsDisabled(true);
  clearSearchVisualization();

  const type = algorithmEl.value;
  statMovement.textContent = diagonalToggle.checked ? '8-WAY' : '4-WAY';
  statusBox.textContent = 'Searching…';

  const t0 = performance.now();
  const result = runSearch(type);
  const computeMs = performance.now() - t0;

  statNodes.textContent = result.explorationOrder.length.toString();
  statLength.textContent = result.found ? result.path.length.toString() : '—';
  statCost.textContent = result.found ? result.cost.toFixed(2) : '—';
  statTime.textContent = `${computeMs.toFixed(2)} ms`;

  await animateResult(result, token);
  if (token !== searchToken) return;
  latestPath = result.path;
  if (result.found) window.atlas3D?.play(result.path);

  if (result.found) {
    const comments = {
      astar: `A* · Lowest cost ${result.cost.toFixed(2)}`,
      dijkstra: `Dijkstra · Lowest cost ${result.cost.toFixed(2)}`,
      greedy: `Greedy · Cost ${result.cost.toFixed(2)}. Cheaper routes may exist.`
    };
    statusBox.textContent = comments[type];
  } else {
    statusBox.textContent = 'No path found. Try removing a wall.';
  }

  isRunning = false;
  setControlsDisabled(false);
}

function setControlsDisabled(disabled) {
  $('pauseBtn').disabled = !disabled;
  $('stopBtn').disabled = !disabled;
  $('pauseBtn').textContent = 'Pause';
  [runBtn, clearPathBtn, clearWallsBtn, mazeBtn, terrainBtn, resetBtn, $('canyonBtn')].forEach(btn => btn.disabled = disabled);
  [algorithmEl, brushEl, speedEl, diagonalToggle].forEach(el => el.disabled = disabled);
}

function clearMap() {
  if (isRunning) return;
  walls.clear();
  terrain.clear();
  clearSearchVisualization();
  statusBox.textContent = 'Map cleared.';
}

function resetDemo() {
  if (isRunning) return;
  walls.clear();
  terrain.clear();
  start = { ...DEFAULT_START };
  goal = { ...DEFAULT_GOAL };
  diagonalToggle.checked = false;
  brushEl.value = 'wall';
  clearSearchVisualization();
  updateMovementReadout();
  populateDemo();
  renderGrid();
  statusBox.textContent = 'Demo map restored.';
}

function randomWalls() {
  if (isRunning) return;
  walls.clear();
  terrain.clear();
  clearSearchVisualization();
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const p = { r, c };
      if (same(p, start) || same(p, goal)) continue;
      if (Math.random() < 0.21) walls.add(key(r, c));
    }
  }
  renderGrid();
  statusBox.textContent = 'Walls added. Terrain reset.';
}

function randomTerrain() {
  if (isRunning) return;
  terrain.clear();
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const p = { r, c };
      const k = key(r, c);
      if (same(p, start) || same(p, goal) || walls.has(k)) continue;
      const roll = Math.random();
      if (roll < 0.12) terrain.set(k, 8);
      else if (roll < 0.32) terrain.set(k, 4);
    }
  }
  clearSearchVisualization();
  statusBox.textContent = 'Terrain changed.';
}

function updateAlgorithmInfo() {
  const data = algorithms[algorithmEl.value];
  infoTitle.textContent = data.title;
  infoText.textContent = data.text;
  infoSimple.textContent = data.simple;
}

function updateSpeedLabel() {
  const labels = { 1: 'Slow', 2: 'Normal', 3: 'Quick', 4: 'Fast', 5: 'Fastest' };
  speedValueEl.textContent = labels[speedEl.value];
}

function updateMovementReadout() {
  statMovement.textContent = diagonalToggle.checked ? '8-WAY' : '4-WAY';
  clearSearchVisualization();
  statusBox.textContent = diagonalToggle.checked
    ? 'Diagonals on.'
    : 'Diagonals off.';
}

runBtn.addEventListener('click', run);
clearPathBtn.addEventListener('click', () => {
  if (!isRunning) {
    clearSearchVisualization();
    statusBox.textContent = 'Path cleared.';
  }
});
clearWallsBtn.addEventListener('click', clearMap);
mazeBtn.addEventListener('click', randomWalls);
terrainBtn.addEventListener('click', randomTerrain);
resetBtn.addEventListener('click', resetDemo);
algorithmEl.addEventListener('change', updateAlgorithmInfo);
speedEl.addEventListener('input', updateSpeedLabel);
diagonalToggle.addEventListener('change', updateMovementReadout);

createGrid();
updateAlgorithmInfo();
updateSpeedLabel();
statMovement.textContent = '4-WAY';

function plannerState() { return {start, goal, walls, terrain, visited:visitedCells, path:pathCells, running:isRunning}; }
async function animationGate(token) {
  while ((animationPaused || document.hidden) && token === searchToken) await sleep(60);
  return token === searchToken;
}
function populateDemo() {
  for(let r=3;r<20;r++) {
    if(r!==8&&r!==9) walls.add(key(r,12));
    if(r!==15&&r!==16) walls.add(key(r,24));
  }
  for(let r=10;r<15;r++)for(let c=14;c<23;c++)terrain.set(key(r,c),c>=17&&c<=19?8:4);
}
$('pauseBtn').addEventListener('click',()=>{animationPaused=!animationPaused;$('pauseBtn').textContent=animationPaused?'Resume':'Pause';statusBox.textContent=animationPaused?'Search paused.':'Search resumed.';});
$('stopBtn').addEventListener('click',()=>{searchToken++;isRunning=false;animationPaused=false;setControlsDisabled(false);statusBox.textContent='Search stopped.';});
$('replayBtn').addEventListener('click',()=>{if(latestPath.length)window.atlas3D?.play(latestPath);});
gridEl.addEventListener('pointermove',event=>{
  if(event.pointerType==='mouse'||!pointerDown)return;
  const cell=document.elementFromPoint(event.clientX,event.clientY)?.closest('.cell');
  if(cell&&gridEl.contains(cell))onPointerEnter({currentTarget:cell});
});
window.plannerAPI={state:plannerState,down:onPointerDown,enter:onPointerEnter,up:finishPointerAction,erase(r,c){if(!isRunning){eraseCell(r,c);clearSearchVisualization();}},fallback:null};
populateDemo();renderGrid();

function loadCanyon() {
  if(isRunning)return;
  walls.clear();terrain.clear();start={r:18,c:3};goal={r:5,c:34};
  for(let r=1;r<23;r++)for(let c=1;c<37;c++) {
    const left=11+Math.round(Math.sin(r*.34)*3),right=26+Math.round(Math.sin(r*.27+1)*3);
    if((Math.abs(c-left)<3&&r!==7&&r!==8)||(Math.abs(c-right)<3&&r!==16&&r!==17))walls.add(key(r,c));
    else if(c>left&&c<right)terrain.set(key(r,c),(r+c)%7<2?8:4);
  }
  walls.delete(key(start.r,start.c));walls.delete(key(goal.r,goal.c));
  clearSearchVisualization();window.atlas3D?.preset('overview');
  statusBox.textContent='Canyon pass loaded.';
}
$('canyonBtn').addEventListener('click',loadCanyon);
if(new URLSearchParams(location.search).get('scene')==='canyon')loadCanyon();
