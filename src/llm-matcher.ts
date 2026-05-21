import type { ToolNode, DependencyEdge } from "./types";
import { groupByService } from "./classify";

const OPENROUTER_BASE = "https://openrouter.ai/api/v1/chat/completions";
const MODEL = "google/gemini-2.0-flash-001";
const MAX_CONCURRENT = 5;
const MAX_RETRIES = 3;

interface LLMDependency {
  source: string;
  target: string;
  parameter: string;
  reason: string;
}

async function callLLM(systemPrompt: string, userPrompt: string, apiKey: string): Promise<string> {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(OPENROUTER_BASE, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: MODEL,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.1,
          max_tokens: 4096,
        }),
      });

      if (!res.ok) {
        const body = await res.text();
        if (res.status === 429) {
          const wait = Math.pow(2, attempt) * 2000;
          console.log(`    Rate limited, waiting ${wait}ms...`);
          await new Promise(r => setTimeout(r, wait));
          continue;
        }
        throw new Error(`OpenRouter API error ${res.status}: ${body}`);
      }

      const data = (await res.json()) as any;
      return data.choices?.[0]?.message?.content ?? "";
    } catch (err) {
      if (attempt === MAX_RETRIES - 1) throw err;
      await new Promise(r => setTimeout(r, Math.pow(2, attempt) * 1000));
    }
  }
  return "";
}

function parseLLMDependencies(text: string): LLMDependency[] {
  // Try to extract JSON array from the response
  const jsonMatch = text.match(/\[[\s\S]*\]/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (d: any) => d.source && d.target && d.parameter
        ) as LLMDependency[];
      }
    } catch {}
  }

  // Fallback: try parsing line-by-line "SOURCE -> TARGET (param): reason"
  const deps: LLMDependency[] = [];
  const lines = text.split("\n");
  for (const line of lines) {
    const match = line.match(/(\S+)\s*->\s*(\S+)\s*\(([^)]+)\)(?:\s*:\s*(.+))?/);
    if (match) {
      deps.push({
        source: match[1]!,
        target: match[2]!,
        parameter: match[3]!,
        reason: match[4] ?? "LLM-discovered dependency",
      });
    }
  }
  return deps;
}

async function runBatched<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  concurrency: number
): Promise<R[]> {
  const results: R[] = [];
  const queue = [...items];

  async function worker() {
    while (queue.length > 0) {
      const item = queue.shift()!;
      results.push(await fn(item));
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

const SYSTEM_PROMPT = `You are an expert at analyzing API tool dependencies. Given a set of tools (each with a slug, description, and required input parameters), identify which tools must be called BEFORE other tools to obtain the required data.

A dependency exists when:
- Tool B requires an input parameter (like an ID, name, or reference) that Tool A produces as output
- Tool A is typically a LIST, GET, SEARCH, or CREATE operation that returns data needed by Tool B
- Tool B cannot be called without first obtaining data from Tool A

Return ONLY a JSON array of dependencies. Each dependency should be:
{"source": "TOOL_SLUG_PRODUCER", "target": "TOOL_SLUG_CONSUMER", "parameter": "the_parameter_name", "reason": "brief explanation"}

If no dependencies exist, return an empty array: []
Do not include any other text, just the JSON array.`;

// Phase B: Discover within-service dependencies
async function discoverWithinService(
  serviceKey: string,
  nodes: ToolNode[],
  apiKey: string
): Promise<DependencyEdge[]> {
  if (nodes.length < 2 || nodes.length > 80) return [];

  const toolSummaries = nodes.map(n => {
    const reqParams = n.requiredParams.length > 0 ? ` [required: ${n.requiredParams.join(", ")}]` : "";
    return `- ${n.slug}: ${n.description.slice(0, 120)}${reqParams}`;
  }).join("\n");

  const prompt = `Analyze these ${nodes.length} tools from the "${serviceKey}" service group and identify all dependency relationships.

Tools:
${toolSummaries}

For each tool with required input parameters, determine which other tool(s) in this list could provide that data. Focus on:
1. Tools that need IDs, names, or references that other tools return
2. Common patterns like: list → get → update/delete, or search → action
3. Tools that need context (like a thread_id, file_id, issue_number) from other tools`;

  try {
    const response = await callLLM(SYSTEM_PROMPT, prompt, apiKey);
    const deps = parseLLMDependencies(response);

    // Validate that referenced tools exist in this group
    const slugSet = new Set(nodes.map(n => n.slug));
    return deps
      .filter(d => slugSet.has(d.source) && slugSet.has(d.target) && d.source !== d.target)
      .map(d => ({
        source: d.source,
        target: d.target,
        parameter: d.parameter,
        confidence: 0.75,
        reason: d.reason,
        tier: "llm" as const,
      }));
  } catch (err) {
    console.log(`    Error for ${serviceKey}: ${err}`);
    return [];
  }
}

// Phase A: Validate low-confidence heuristic edges
async function validateEdges(
  edges: DependencyEdge[],
  nodeMap: Map<string, ToolNode>,
  apiKey: string
): Promise<DependencyEdge[]> {
  const lowConfidence = edges.filter(e => e.confidence < 0.8);
  if (lowConfidence.length === 0) return edges;

  // Cap validation to avoid excessive API calls — sample the lowest-confidence edges
  const MAX_VALIDATE = 300;
  const toValidate = lowConfidence.length > MAX_VALIDATE
    ? lowConfidence.sort((a, b) => a.confidence - b.confidence).slice(0, MAX_VALIDATE)
    : lowConfidence;

  const BATCH_SIZE = 20;
  const batches: DependencyEdge[][] = [];
  for (let i = 0; i < toValidate.length; i += BATCH_SIZE) {
    batches.push(toValidate.slice(i, i + BATCH_SIZE));
  }

  console.log(`  Validating ${toValidate.length} low-confidence edges (of ${lowConfidence.length}) in ${batches.length} batches...`);

  const validationSystem = `You validate proposed tool dependencies. For each dependency, respond with VALID or INVALID.

Return a JSON array where each item is: {"index": <number>, "verdict": "VALID" | "INVALID"}
Only return the JSON array, no other text.`;

  const validResults = await runBatched(
    batches,
    async (batch) => {
      const items = batch.map((edge, i) => {
        const source = nodeMap.get(edge.source);
        const target = nodeMap.get(edge.target);
        return `${i}. ${edge.source} (${source?.description?.slice(0, 80) ?? "?"}) → ${edge.target} (${target?.description?.slice(0, 80) ?? "?"}) via "${edge.parameter}"`;
      }).join("\n");

      const prompt = `Validate these proposed tool dependencies. A dependency is VALID if the source tool produces data that the target tool genuinely needs as input.\n\n${items}`;

      try {
        const response = await callLLM(validationSystem, prompt, apiKey);
        const jsonMatch = response.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          return JSON.parse(jsonMatch[0]) as { index: number; verdict: string }[];
        }
      } catch {}
      return [] as { index: number; verdict: string }[];
    },
    MAX_CONCURRENT
  );

  // Apply validation results
  const invalidSet = new Set<string>();
  for (let batchIdx = 0; batchIdx < batches.length; batchIdx++) {
    const results = validResults[batchIdx] ?? [];
    const batch = batches[batchIdx]!;
    for (const result of results) {
      if (result.verdict === "INVALID" && result.index < batch.length) {
        const edge = batch[result.index]!;
        invalidSet.add(`${edge.source}→${edge.target}:${edge.parameter}`);
      }
    }
  }

  console.log(`  Removed ${invalidSet.size} invalid edges`);

  return edges.filter(e => {
    const key = `${e.source}→${e.target}:${e.parameter}`;
    return !invalidSet.has(key);
  });
}

export async function llmRefine(
  heuristicEdges: DependencyEdge[],
  nodes: ToolNode[]
): Promise<DependencyEdge[]> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.log("No OPENROUTER_API_KEY found, skipping LLM refinement");
    return heuristicEdges;
  }

  console.log("Running LLM-based refinement...");

  const nodeMap = new Map(nodes.map(n => [n.slug, n]));

  // Phase A: Validate low-confidence edges
  let edges = await validateEdges(heuristicEdges, nodeMap, apiKey);

  // Phase B: Discover within-service dependencies
  const serviceGroups = groupByService(nodes);
  const groupEntries = Array.from(serviceGroups.entries()).filter(
    ([, groupNodes]) => groupNodes.length >= 2 && groupNodes.length <= 80
  );

  console.log(`  Discovering dependencies in ${groupEntries.length} service groups...`);

  const discoveredEdges = await runBatched(
    groupEntries,
    async ([key, groupNodes]) => {
      const result = await discoverWithinService(key, groupNodes, apiKey);
      if (result.length > 0) console.log(`    ${key}: ${result.length} new edges`);
      return result;
    },
    MAX_CONCURRENT
  );

  const newEdges = discoveredEdges.flat();
  console.log(`  LLM discovered ${newEdges.length} new edges`);

  // Merge: add LLM edges that don't duplicate existing ones
  const existingKeys = new Set(edges.map(e => `${e.source}→${e.target}:${e.parameter}`));
  for (const edge of newEdges) {
    const key = `${edge.source}→${edge.target}:${edge.parameter}`;
    if (!existingKeys.has(key)) {
      edges.push(edge);
      existingKeys.add(key);
    }
  }

  console.log(`  Total edges after LLM refinement: ${edges.length}`);
  return edges;
}
