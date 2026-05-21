import { readFileSync, existsSync } from "fs";
import { writeFile, mkdir } from "fs/promises";
import { resolve } from "path";

// Load .env file manually so COMPOSIO_API_KEY and OPENROUTER_API_KEY are available
const envPath = resolve(import.meta.dir ?? ".", "../.env");
if (existsSync(envPath)) {
  const lines = readFileSync(envPath, "utf-8").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
  console.log("Loaded .env file");
} else {
  console.log("No .env file found — using environment variables directly");
}

import { fetchTools } from "./fetch-tools";
import { classifyTools } from "./classify";
import { heuristicMatch } from "./heuristic-matcher";
import { llmRefine } from "./llm-matcher";
import { buildGraph } from "./graph-builder";
import { generateVisualization } from "./visualize";

const DATA_DIR = new URL("../data/", import.meta.url).pathname;

async function main() {
  const fresh = process.argv.includes("--fresh");
  const skipLLM = process.argv.includes("--skip-llm");

  console.log("=== Composio Tool Dependency Graph ===\n");

  // Step 1: Fetch tools
  console.log("[1/6] Fetching tools...");
  const raw = await fetchTools(fresh);

  // Step 2: Classify
  console.log("\n[2/6] Classifying tools...");
  const gsNodes = classifyTools(raw.googlesuper, "googlesuper");
  const ghNodes = classifyTools(raw.github, "github");
  const allNodes = [...gsNodes, ...ghNodes];
  console.log(`  Google Super: ${gsNodes.length} tools classified`);
  console.log(`  GitHub: ${ghNodes.length} tools classified`);

  // Print service breakdown
  const serviceCounts = new Map<string, number>();
  for (const node of allNodes) {
    const key = `${node.toolkit}:${node.service}`;
    serviceCounts.set(key, (serviceCounts.get(key) ?? 0) + 1);
  }
  console.log(`  Service groups: ${serviceCounts.size}`);
  for (const [svc, count] of [...serviceCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)) {
    console.log(`    ${svc}: ${count} tools`);
  }

  // Step 3: Heuristic matching
  console.log("\n[3/6] Running heuristic dependency detection...");
  let edges = heuristicMatch(allNodes);

  // Step 4: LLM refinement
  if (!skipLLM) {
    console.log("\n[4/6] Running LLM refinement...");
    edges = await llmRefine(edges, allNodes);
  } else {
    console.log("\n[4/6] Skipping LLM refinement (--skip-llm)");
  }

  // Step 5: Build graph
  console.log("\n[5/6] Building graph...");
  const graph = buildGraph(allNodes, edges);

  // Export graph JSON
  if (!existsSync(DATA_DIR)) await mkdir(DATA_DIR, { recursive: true });
  await writeFile(`${DATA_DIR}graph.json`, JSON.stringify(graph, null, 2));
  console.log(`  Graph exported to data/graph.json`);

  // Step 6: Visualization
  console.log("\n[6/6] Generating visualization...");
  const vizPath = await generateVisualization(graph);

  // Verification checks
  console.log("\n=== Verification ===");

  // Check known example: GMAIL threads dependency
  const threadEdge = graph.edges.find(
    e => e.source.includes("LIST_THREADS") && e.target.includes("REPLY_TO_THREAD")
  );
  console.log(`  GMAIL_LIST_THREADS → GMAIL_REPLY_TO_THREAD: ${threadEdge ? `FOUND (confidence: ${threadEdge.confidence})` : "NOT FOUND"}`);

  // Sanity: no self-loops
  const selfLoops = graph.edges.filter(e => e.source === e.target);
  console.log(`  Self-loops: ${selfLoops.length} (should be 0)`);

  // Connected nodes
  const connected = new Set<string>();
  for (const e of graph.edges) {
    connected.add(e.source);
    connected.add(e.target);
  }
  console.log(`  Connected nodes: ${connected.size} / ${graph.nodes.length}`);

  console.log(`\n=== Done! ===`);
  console.log(`Open ${vizPath} in your browser to explore the graph.`);
}

main().catch(err => {
  console.error("Fatal error:", err);
  process.exit(1);
});
