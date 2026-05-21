import type { DependencyGraph } from "./types";
import { writeFile, mkdir } from "fs/promises";
import { existsSync } from "fs";

const VIZ_DIR = new URL("../viz/", import.meta.url).pathname;

function getServiceColor(service: string): string {
  const colors: Record<string, string> = {
    gmail: "#EA4335",
    drive: "#4285F4",
    calendar: "#34A853",
    sheets: "#0F9D58",
    docs: "#4285F4",
    tasks: "#FBBC04",
    contacts: "#FF6D01",
    photos: "#FF5252",
    meet: "#00897B",
    analytics: "#F9AB00",
    ads: "#0F9D58",
    forms: "#673AB7",
    slides: "#FBBC04",
    keep: "#FBBC04",
    chat: "#1A73E8",
    issues: "#6f42c1",
    pulls: "#2ea44f",
    repos: "#0969da",
    actions: "#bf8700",
    gists: "#656d76",
    orgs: "#e16f24",
    users: "#8250df",
    commits: "#1f883d",
    git: "#cf222e",
    projects: "#bf3989",
    packages: "#0550ae",
    codespaces: "#bf8700",
    webhooks: "#656d76",
    deployments: "#1a7f37",
    notifications: "#bf8700",
    stars: "#eac54f",
    labels: "#e16f24",
    milestones: "#8250df",
    comments: "#656d76",
    general: "#888888",
  };
  return colors[service] ?? "#888888";
}

export async function generateVisualization(graph: DependencyGraph): Promise<string> {
  if (!existsSync(VIZ_DIR)) await mkdir(VIZ_DIR, { recursive: true });

  // Compute degree for node sizing
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  for (const edge of graph.edges) {
    outDegree.set(edge.source, (outDegree.get(edge.source) ?? 0) + 1);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  const vizNodes = graph.nodes
    .filter(n => inDegree.has(n.slug) || outDegree.has(n.slug))
    .map(n => ({
      id: n.slug,
      name: n.name,
      description: n.description.slice(0, 150),
      service: n.service,
      toolkit: n.toolkit,
      category: n.category,
      color: getServiceColor(n.service),
      inDeg: inDegree.get(n.slug) ?? 0,
      outDeg: outDegree.get(n.slug) ?? 0,
      degree: (inDegree.get(n.slug) ?? 0) + (outDegree.get(n.slug) ?? 0),
    }));

  const connectedSlugs = new Set(vizNodes.map(n => n.id));
  const vizEdges = graph.edges
    .filter(e => connectedSlugs.has(e.source) && connectedSlugs.has(e.target))
    .map(e => ({
      source: e.source,
      target: e.target,
      parameter: e.parameter,
      confidence: e.confidence,
      reason: e.reason,
      tier: e.tier,
    }));

  const graphJSON = JSON.stringify({ nodes: vizNodes, edges: vizEdges });

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Tool Dependency Graph — Composio</title>
<script src="https://d3js.org/d3.v7.min.js"><\/script>
<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0d1117; color: #c9d1d9; overflow: hidden; }
#controls { position: fixed; top: 0; left: 0; right: 0; z-index: 10; background: #161b22; border-bottom: 1px solid #30363d; padding: 10px 16px; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
#controls label { font-size: 12px; color: #8b949e; }
#controls input, #controls select { background: #0d1117; border: 1px solid #30363d; color: #c9d1d9; padding: 4px 8px; border-radius: 4px; font-size: 12px; }
#controls input[type="text"] { width: 200px; }
#controls input[type="range"] { width: 120px; }
#controls button { background: #21262d; border: 1px solid #30363d; color: #c9d1d9; padding: 4px 12px; border-radius: 4px; cursor: pointer; font-size: 12px; }
#controls button:hover { background: #30363d; }
#stats { position: fixed; bottom: 12px; left: 16px; z-index: 10; font-size: 11px; color: #8b949e; background: #161b22dd; padding: 8px 12px; border-radius: 6px; }
#tooltip { position: fixed; z-index: 20; background: #1c2128; border: 1px solid #30363d; border-radius: 8px; padding: 12px; font-size: 12px; max-width: 380px; pointer-events: none; display: none; box-shadow: 0 4px 12px rgba(0,0,0,0.4); }
#tooltip .slug { font-weight: 600; color: #58a6ff; margin-bottom: 4px; }
#tooltip .desc { color: #8b949e; margin-bottom: 6px; }
#tooltip .meta { color: #c9d1d9; }
#tooltip .meta span { display: inline-block; background: #21262d; padding: 2px 6px; border-radius: 3px; margin: 2px; font-size: 11px; }
canvas { display: block; }
#legend { position: fixed; bottom: 12px; right: 16px; z-index: 10; background: #161b22dd; padding: 10px 14px; border-radius: 6px; font-size: 11px; max-height: 300px; overflow-y: auto; }
#legend .item { display: flex; align-items: center; gap: 6px; padding: 2px 0; cursor: pointer; opacity: 1; }
#legend .item.hidden { opacity: 0.3; }
#legend .dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
</style>
</head>
<body>

<div id="controls">
  <div>
    <label>Search</label><br>
    <input type="text" id="search" placeholder="Filter tools...">
  </div>
  <div>
    <label>Min Confidence</label><br>
    <input type="range" id="confidence" min="0.4" max="1" step="0.05" value="0.4">
    <span id="confVal">0.40</span>
  </div>
  <div>
    <label>Toolkit</label><br>
    <select id="toolkit">
      <option value="all">All</option>
      <option value="googlesuper">Google Super</option>
      <option value="github">GitHub</option>
    </select>
  </div>
  <div>
    <label>Layout</label><br>
    <button id="resetBtn">Reset View</button>
  </div>
</div>

<canvas id="graph"></canvas>

<div id="tooltip">
  <div class="slug"></div>
  <div class="desc"></div>
  <div class="meta"></div>
</div>

<div id="stats"></div>

<div id="legend"></div>

<script>
const DATA = ${graphJSON};

// Escape text for safe display
function esc(str) { return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

const canvas = document.getElementById('graph');
const ctx = canvas.getContext('2d');
const tooltip = document.getElementById('tooltip');
const stats = document.getElementById('stats');
const legend = document.getElementById('legend');

let W = window.innerWidth;
let H = window.innerHeight;
canvas.width = W * devicePixelRatio;
canvas.height = H * devicePixelRatio;
canvas.style.width = W + 'px';
canvas.style.height = H + 'px';
ctx.scale(devicePixelRatio, devicePixelRatio);

// State
let transform = d3.zoomIdentity;
let selectedNode = null;
let hoveredNode = null;
let searchTerm = '';
let minConfidence = 0.4;
let toolkitFilter = 'all';
let hiddenServices = new Set();

// Build node/edge data
const nodeMap = new Map();
DATA.nodes.forEach(n => {
  n.x = (Math.random() - 0.5) * W * 0.8;
  n.y = (Math.random() - 0.5) * H * 0.8;
  n.vx = 0;
  n.vy = 0;
  n.radius = Math.max(3, Math.min(16, 3 + Math.sqrt(n.degree) * 1.5));
  nodeMap.set(n.id, n);
});

const edges = DATA.edges.map(e => ({
  ...e,
  sourceNode: nodeMap.get(e.source),
  targetNode: nodeMap.get(e.target),
})).filter(e => e.sourceNode && e.targetNode);

// Filtered data
function getFilteredData() {
  const fNodes = DATA.nodes.filter(n => {
    if (toolkitFilter !== 'all' && n.toolkit !== toolkitFilter) return false;
    if (hiddenServices.has(n.toolkit + ':' + n.service)) return false;
    if (searchTerm && !n.id.toLowerCase().includes(searchTerm) && !n.name.toLowerCase().includes(searchTerm)) return false;
    return true;
  });
  const fSet = new Set(fNodes.map(n => n.id));
  const fEdges = edges.filter(e =>
    e.confidence >= minConfidence &&
    fSet.has(e.source) &&
    fSet.has(e.target)
  );
  return { nodes: fNodes, edges: fEdges, nodeSet: fSet };
}

// D3 force simulation
const simulation = d3.forceSimulation(DATA.nodes)
  .force('charge', d3.forceManyBody().strength(-60).distanceMax(300))
  .force('link', d3.forceLink(edges).id(d => d.id || d.source).distance(80).strength(0.3))
  .force('center', d3.forceCenter(0, 0))
  .force('collision', d3.forceCollide().radius(d => d.radius + 2))
  .force('x', d3.forceX(0).strength(0.02))
  .force('y', d3.forceY(0).strength(0.02))
  .alphaDecay(0.02)
  .on('tick', draw);

// Fix link references
simulation.force('link').links(edges.map(e => ({
  source: e.sourceNode,
  target: e.targetNode,
})));

function draw() {
  ctx.save();
  ctx.clearRect(0, 0, W, H);

  ctx.translate(transform.x, transform.y);
  ctx.scale(transform.k, transform.k);
  ctx.translate(W / 2, H / 2);

  const { nodes: fNodes, edges: fEdges, nodeSet } = getFilteredData();
  const neighborSet = new Set();

  if (selectedNode && nodeSet.has(selectedNode.id)) {
    for (const e of fEdges) {
      if (e.source === selectedNode.id || e.target === selectedNode.id) {
        neighborSet.add(e.source);
        neighborSet.add(e.target);
      }
    }
    neighborSet.add(selectedNode.id);
  }

  // Draw edges
  for (const e of fEdges) {
    const s = e.sourceNode;
    const t = e.targetNode;
    if (!s || !t) continue;

    let alpha = 0.15 + e.confidence * 0.25;
    if (selectedNode) {
      if (neighborSet.has(e.source) && neighborSet.has(e.target)) {
        alpha = 0.7;
      } else {
        alpha = 0.03;
      }
    }
    if (hoveredNode && (e.source === hoveredNode.id || e.target === hoveredNode.id)) {
      alpha = 0.8;
    }

    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(t.x, t.y);
    ctx.strokeStyle = (s.toolkit !== t.toolkit) ? 'rgba(255,165,0,' + alpha + ')' : 'rgba(88,166,255,' + alpha + ')';
    ctx.lineWidth = 0.5 + e.confidence * 0.5;
    ctx.stroke();

    // Arrowhead
    if (alpha > 0.1) {
      const dx = t.x - s.x;
      const dy = t.y - s.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len > 0) {
        const nx = dx / len;
        const ny = dy / len;
        const arrowX = t.x - nx * (t.radius + 3);
        const arrowY = t.y - ny * (t.radius + 3);
        const arrowSize = 4;
        ctx.beginPath();
        ctx.moveTo(arrowX, arrowY);
        ctx.lineTo(arrowX - nx * arrowSize - ny * arrowSize * 0.5, arrowY - ny * arrowSize + nx * arrowSize * 0.5);
        ctx.lineTo(arrowX - nx * arrowSize + ny * arrowSize * 0.5, arrowY - ny * arrowSize - nx * arrowSize * 0.5);
        ctx.closePath();
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fill();
      }
    }
  }

  // Draw nodes
  for (const n of fNodes) {
    let alpha = 1;
    if (selectedNode && !neighborSet.has(n.id)) alpha = 0.1;

    ctx.beginPath();
    ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
    ctx.fillStyle = n.color + (alpha < 1 ? '1a' : 'cc');
    ctx.fill();
    ctx.strokeStyle = n.color + (alpha < 1 ? '33' : 'ff');
    ctx.lineWidth = (n === hoveredNode || n === selectedNode) ? 2 : 0.5;
    ctx.stroke();

    // Label (only show when zoomed in or hovered/selected)
    if (transform.k > 1.5 || n === hoveredNode || n === selectedNode || (selectedNode && neighborSet.has(n.id))) {
      ctx.font = '9px -apple-system, sans-serif';
      ctx.fillStyle = 'rgba(201,209,217,' + alpha + ')';
      ctx.textAlign = 'center';
      const label = n.id.replace(/^(GOOGLESUPER_|GITHUB_)/, '');
      ctx.fillText(label, n.x, n.y + n.radius + 10);
    }
  }

  ctx.restore();

  // Stats
  stats.textContent = 'Showing ' + fNodes.length + ' nodes, ' + fEdges.length + ' edges | Zoom: ' + transform.k.toFixed(1) + 'x';
}

// Zoom
const zoom = d3.zoom()
  .scaleExtent([0.1, 10])
  .on('zoom', (event) => {
    transform = event.transform;
    draw();
  });
d3.select(canvas).call(zoom);

// Hit testing
function getNodeAtPoint(mx, my) {
  const tx = (mx - transform.x) / transform.k - W / 2;
  const ty = (my - transform.y) / transform.k - H / 2;
  const { nodes: fNodes } = getFilteredData();
  for (let i = fNodes.length - 1; i >= 0; i--) {
    const n = fNodes[i];
    const dx = n.x - tx;
    const dy = n.y - ty;
    if (dx * dx + dy * dy < (n.radius + 4) * (n.radius + 4)) return n;
  }
  return null;
}

canvas.addEventListener('mousemove', (e) => {
  const node = getNodeAtPoint(e.clientX, e.clientY);
  hoveredNode = node;
  canvas.style.cursor = node ? 'pointer' : 'default';

  if (node) {
    const { edges: fEdges } = getFilteredData();
    const incoming = fEdges.filter(e => e.target === node.id).length;
    const outgoing = fEdges.filter(e => e.source === node.id).length;

    tooltip.style.display = 'block';
    tooltip.style.left = (e.clientX + 16) + 'px';
    tooltip.style.top = (e.clientY + 16) + 'px';
    if (e.clientX > W - 400) tooltip.style.left = (e.clientX - 400) + 'px';
    if (e.clientY > H - 200) tooltip.style.top = (e.clientY - 200) + 'px';

    // Use textContent for safe rendering
    tooltip.querySelector('.slug').textContent = node.id;
    tooltip.querySelector('.desc').textContent = node.description;
    var metaEl = tooltip.querySelector('.meta');
    metaEl.textContent = '';
    [node.toolkit, node.service, node.category, incoming + ' in / ' + outgoing + ' out'].forEach(function(text) {
      var span = document.createElement('span');
      span.textContent = text;
      metaEl.appendChild(span);
    });
  } else {
    tooltip.style.display = 'none';
  }
  draw();
});

canvas.addEventListener('click', (e) => {
  const node = getNodeAtPoint(e.clientX, e.clientY);
  selectedNode = (node === selectedNode) ? null : node;
  draw();
});

// Controls
document.getElementById('search').addEventListener('input', (e) => {
  searchTerm = e.target.value.toLowerCase();
  draw();
});

document.getElementById('confidence').addEventListener('input', (e) => {
  minConfidence = parseFloat(e.target.value);
  document.getElementById('confVal').textContent = minConfidence.toFixed(2);
  draw();
});

document.getElementById('toolkit').addEventListener('change', (e) => {
  toolkitFilter = e.target.value;
  draw();
});

document.getElementById('resetBtn').addEventListener('click', () => {
  selectedNode = null;
  searchTerm = '';
  minConfidence = 0.4;
  toolkitFilter = 'all';
  hiddenServices.clear();
  document.getElementById('search').value = '';
  document.getElementById('confidence').value = '0.4';
  document.getElementById('confVal').textContent = '0.40';
  document.getElementById('toolkit').value = 'all';
  d3.select(canvas).call(zoom.transform, d3.zoomIdentity);
  buildLegend();
  draw();
});

// Legend - built with safe DOM methods
function buildLegend() {
  const services = [...new Set(DATA.nodes.map(n => n.toolkit + ':' + n.service))].sort();
  legend.textContent = '';
  var title = document.createElement('div');
  title.style.fontWeight = '600';
  title.style.marginBottom = '6px';
  title.textContent = 'Services';
  legend.appendChild(title);

  services.forEach(function(s) {
    var parts = s.split(':');
    var tk = parts[0];
    var svc = parts[1];
    var node = DATA.nodes.find(function(n) { return n.toolkit === tk && n.service === svc; });
    var color = node ? node.color : '#888';
    var hidden = hiddenServices.has(s);

    var item = document.createElement('div');
    item.className = 'item' + (hidden ? ' hidden' : '');
    item.dataset.service = s;

    var dot = document.createElement('div');
    dot.className = 'dot';
    dot.style.background = color;
    item.appendChild(dot);

    var label = document.createElement('span');
    label.textContent = svc + ' (' + (tk === 'googlesuper' ? 'G' : 'GH') + ')';
    item.appendChild(label);

    item.addEventListener('click', function() {
      if (hiddenServices.has(s)) {
        hiddenServices.delete(s);
        item.classList.remove('hidden');
      } else {
        hiddenServices.add(s);
        item.classList.add('hidden');
      }
      draw();
    });

    legend.appendChild(item);
  });
}
buildLegend();

// Resize
window.addEventListener('resize', () => {
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = W * devicePixelRatio;
  canvas.height = H * devicePixelRatio;
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  draw();
});

// Drag behavior
let dragNode = null;
canvas.addEventListener('mousedown', (e) => {
  const node = getNodeAtPoint(e.clientX, e.clientY);
  if (node) {
    dragNode = node;
    dragNode.fx = dragNode.x;
    dragNode.fy = dragNode.y;
    simulation.alphaTarget(0.3).restart();
  }
});
canvas.addEventListener('mousemove', (e) => {
  if (dragNode) {
    dragNode.fx = (e.clientX - transform.x) / transform.k - W / 2;
    dragNode.fy = (e.clientY - transform.y) / transform.k - H / 2;
  }
});
canvas.addEventListener('mouseup', () => {
  if (dragNode) {
    dragNode.fx = null;
    dragNode.fy = null;
    dragNode = null;
    simulation.alphaTarget(0);
  }
});
<\/script>
</body>
</html>`;

  const outPath = `${VIZ_DIR}index.html`;
  await writeFile(outPath, html);
  console.log(`Visualization written to ${outPath}`);
  return outPath;
}
