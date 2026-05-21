import type { ToolNode, DependencyEdge, DependencyGraph } from "./types";

export function buildGraph(
  nodes: ToolNode[],
  edges: DependencyEdge[],
  minConfidence = 0.4
): DependencyGraph {
  console.log("Building dependency graph...");

  // Filter by confidence threshold
  const filteredEdges = edges.filter(e => e.confidence >= minConfidence);

  // Remove self-loops
  const cleanEdges = filteredEdges.filter(e => e.source !== e.target);

  // Remove edges referencing non-existent nodes
  const slugSet = new Set(nodes.map(n => n.slug));
  const validEdges = cleanEdges.filter(e => slugSet.has(e.source) && slugSet.has(e.target));

  // Compute unique services
  const services = [...new Set(nodes.map(n => `${n.toolkit}:${n.service}`))].sort();

  const graph: DependencyGraph = {
    nodes,
    edges: validEdges,
    metadata: {
      totalTools: nodes.length,
      totalEdges: validEdges.length,
      generatedAt: new Date().toISOString(),
      services,
    },
  };

  // Print stats
  console.log(`  Nodes: ${graph.metadata.totalTools}`);
  console.log(`  Edges: ${graph.metadata.totalEdges} (threshold: ${minConfidence})`);
  console.log(`  Services: ${services.length}`);

  // Degree analysis
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  for (const edge of validEdges) {
    outDegree.set(edge.source, (outDegree.get(edge.source) ?? 0) + 1);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  const topOutDegree = [...outDegree.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
  const topInDegree = [...inDegree.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  console.log("\n  Top 10 producers (highest out-degree):");
  for (const [slug, degree] of topOutDegree) {
    console.log(`    ${slug}: ${degree} outgoing edges`);
  }
  console.log("\n  Top 10 consumers (highest in-degree):");
  for (const [slug, degree] of topInDegree) {
    console.log(`    ${slug}: ${degree} incoming edges`);
  }

  // Edge tier breakdown
  const heuristicCount = validEdges.filter(e => e.tier === "heuristic").length;
  const llmCount = validEdges.filter(e => e.tier === "llm").length;
  console.log(`\n  Edge sources: ${heuristicCount} heuristic, ${llmCount} LLM`);

  // Confidence distribution
  const confBuckets = [0.9, 0.8, 0.75, 0.7, 0.6, 0.5, 0.4];
  console.log("  Confidence distribution:");
  for (const c of confBuckets) {
    const count = validEdges.filter(e => e.confidence === c).length;
    if (count > 0) console.log(`    ${c}: ${count} edges`);
  }

  // Connected nodes (nodes with at least one edge)
  const connectedNodes = new Set<string>();
  for (const edge of validEdges) {
    connectedNodes.add(edge.source);
    connectedNodes.add(edge.target);
  }
  const isolatedCount = nodes.length - connectedNodes.size;
  console.log(`\n  Connected nodes: ${connectedNodes.size}, Isolated: ${isolatedCount}`);

  return graph;
}
