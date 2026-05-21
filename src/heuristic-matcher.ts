import type { ToolNode, DependencyEdge } from "./types";
import { extractEntityType, parseSlug, singularize } from "./utils";
import { groupByService } from "./classify";

// Producer verbs: tools that return/list entities
const PRODUCER_VERBS = new Set([
  "LIST", "GET", "FETCH", "SEARCH", "FIND", "RETRIEVE", "READ",
  "LOOKUP", "QUERY", "CHECK", "SHOW", "VIEW",
  "CREATE", "ADD", "INSERT", "NEW", "MAKE", "GENERATE",
]);

// Consumer verbs: tools that act on entities and need their IDs
const CONSUMER_VERBS = new Set([
  "UPDATE", "MODIFY", "EDIT", "PATCH", "SET", "CHANGE", "RENAME",
  "DELETE", "REMOVE", "DESTROY", "CLEAR", "PURGE", "REVOKE",
  "SEND", "REPLY", "FORWARD", "PUBLISH", "SUBMIT",
  "APPROVE", "REJECT", "CLOSE", "OPEN", "LOCK", "UNLOCK",
  "STAR", "UNSTAR", "ARCHIVE", "MARK", "ENABLE", "DISABLE",
  "COPY", "CLONE", "FORK", "MOVE", "MERGE", "TRANSFER",
  "ASSIGN", "UNASSIGN", "WATCH", "UNWATCH", "PIN", "UNPIN",
  "DOWNLOAD", "EXPORT", "CANCEL", "STOP", "RERUN", "RESTART",
  "DISMISS", "ACCEPT", "DECLINE", "REQUEST", "INVITE",
  "SUBSCRIBE", "UNSUBSCRIBE",
]);

function isProducer(verb: string): boolean {
  return PRODUCER_VERBS.has(verb) || PRODUCER_VERBS.has(verb.split("_")[0]!);
}

function isConsumer(verb: string): boolean {
  return CONSUMER_VERBS.has(verb) || CONSUMER_VERBS.has(verb.split("_")[0]!);
}

// Rule 1: Match required input IDs to tools that produce those entities
function rule1IdParamMatching(nodes: ToolNode[]): DependencyEdge[] {
  const edges: DependencyEdge[] = [];

  // Build entity→producer index: which tools produce a given entity type
  const entityProducers = new Map<string, ToolNode[]>();
  for (const node of nodes) {
    const { verb, noun } = parseSlug(node.slug, node.toolkit);
    if (!isProducer(verb) || !noun) continue;

    const normalizedNoun = singularize(noun);
    const producers = entityProducers.get(normalizedNoun) ?? [];
    producers.push(node);
    entityProducers.set(normalizedNoun, producers);
  }

  // For each tool, check required inputs for entity IDs
  for (const node of nodes) {
    for (const param of node.inputParams) {
      if (!param.required) continue;

      const entity = extractEntityType(param.name);
      if (!entity) continue;

      // Look for producers of this entity
      const producers = entityProducers.get(entity) ?? entityProducers.get(singularize(entity)) ?? [];

      for (const producer of producers) {
        if (producer.slug === node.slug) continue;
        if (producer.toolkit !== node.toolkit) continue;

        edges.push({
          source: producer.slug,
          target: node.slug,
          parameter: param.name,
          confidence: 0.9,
          reason: `${node.slug} requires ${param.name} which ${producer.slug} can provide`,
          tier: "heuristic",
        });
      }
    }
  }

  return edges;
}

// Rule 2: Slug verb-noun pattern — consumers depend on producers of same noun
function rule2SlugVerbNoun(nodes: ToolNode[]): DependencyEdge[] {
  const edges: DependencyEdge[] = [];

  // Group tools by their noun (entity they operate on)
  const nounGroups = new Map<string, { producers: ToolNode[]; consumers: ToolNode[] }>();

  for (const node of nodes) {
    const { verb, noun } = parseSlug(node.slug, node.toolkit);
    if (!noun) continue;
    const normalizedNoun = singularize(noun);

    const group = nounGroups.get(normalizedNoun) ?? { producers: [], consumers: [] };
    if (isProducer(verb)) group.producers.push(node);
    if (isConsumer(verb)) group.consumers.push(node);
    nounGroups.set(normalizedNoun, group);
  }

  for (const [noun, { producers, consumers }] of nounGroups) {
    // Prefer LIST/GET/SEARCH producers over CREATE (LIST/GET are read-only lookups)
    const readProducers = producers.filter(p => {
      const { verb } = parseSlug(p.slug, p.toolkit);
      return ["LIST", "GET", "FETCH", "SEARCH", "FIND", "RETRIEVE", "READ", "LOOKUP", "QUERY"].some(v => verb === v || verb.startsWith(v + "_"));
    });
    const bestProducers = readProducers.length > 0 ? readProducers : producers;

    for (const consumer of consumers) {
      for (const producer of bestProducers) {
        if (producer.slug === consumer.slug) continue;

        edges.push({
          source: producer.slug,
          target: consumer.slug,
          parameter: noun,
          confidence: 0.8,
          reason: `${consumer.slug} acts on ${noun} which ${producer.slug} can retrieve`,
          tier: "heuristic",
        });
      }
    }
  }

  return edges;
}

// Rule 3: Description keyword matching
function rule3DescriptionKeywords(nodes: ToolNode[]): DependencyEdge[] {
  const edges: DependencyEdge[] = [];

  // Build index of what tools "return" or "list"
  const producersByKeyword = new Map<string, ToolNode[]>();
  for (const node of nodes) {
    const desc = node.description.toLowerCase();
    const matches = desc.match(/(?:returns?|lists?|retrieves?|fetches?|gets?|provides?)\s+(?:a\s+|an\s+|the\s+|all\s+)?(\w+)/gi);
    if (!matches) continue;

    for (const match of matches) {
      const keyword = match.replace(/^(?:returns?|lists?|retrieves?|fetches?|gets?|provides?)\s+(?:a\s+|an\s+|the\s+|all\s+)?/i, "").toLowerCase();
      if (keyword.length < 3) continue;
      const normalized = singularize(keyword);
      const list = producersByKeyword.get(normalized) ?? [];
      list.push(node);
      producersByKeyword.set(normalized, list);
    }
  }

  // Check descriptions for "requires" / "needs" keywords
  for (const node of nodes) {
    const desc = node.description.toLowerCase();
    const matches = desc.match(/(?:requires?|needs?|takes?|expects?|uses?)\s+(?:a\s+|an\s+|the\s+)?(\w+)(?:\s+id)?/gi);
    if (!matches) continue;

    for (const match of matches) {
      const keyword = match.replace(/^(?:requires?|needs?|takes?|expects?|uses?)\s+(?:a\s+|an\s+|the\s+)?/i, "").replace(/\s+id$/i, "").toLowerCase();
      if (keyword.length < 3) continue;
      const normalized = singularize(keyword);

      const producers = producersByKeyword.get(normalized) ?? [];
      for (const producer of producers) {
        if (producer.slug === node.slug) continue;
        if (producer.toolkit !== node.toolkit) continue;

        edges.push({
          source: producer.slug,
          target: node.slug,
          parameter: normalized,
          confidence: 0.6,
          reason: `Description: ${node.slug} needs "${normalized}" which ${producer.slug} provides`,
          tier: "heuristic",
        });
      }
    }
  }

  return edges;
}

// Rule 4: Cross-service known patterns
function rule4CrossService(nodes: ToolNode[]): DependencyEdge[] {
  const edges: DependencyEdge[] = [];

  const nodesBySlugPart = new Map<string, ToolNode[]>();
  for (const node of nodes) {
    const parts = node.slug.split("_");
    for (const part of parts) {
      const list = nodesBySlugPart.get(part) ?? [];
      list.push(node);
      nodesBySlugPart.set(part, list);
    }
  }

  // For Google Super: tools that need email addresses might need contacts
  const contactTools = nodes.filter(n => n.service === "contacts" && n.category === "read");
  const emailNeeders = nodes.filter(n =>
    n.service === "gmail" &&
    n.inputParams.some(p => p.name.toLowerCase().includes("email") || p.name.toLowerCase().includes("recipient") || p.name.toLowerCase().includes("to"))
  );

  for (const consumer of emailNeeders) {
    for (const producer of contactTools) {
      edges.push({
        source: producer.slug,
        target: consumer.slug,
        parameter: "email_address",
        confidence: 0.5,
        reason: `Cross-service: ${consumer.slug} needs email which ${producer.slug} can provide from contacts`,
        tier: "heuristic",
      });
    }
  }

  // For GitHub: PR creation needs a branch, which comes from branch/ref operations
  const branchProducers = nodes.filter(n =>
    n.toolkit === "github" &&
    (n.slug.includes("BRANCH") || n.slug.includes("REF")) &&
    n.category === "read"
  );
  const prConsumers = nodes.filter(n =>
    n.toolkit === "github" &&
    n.service === "pulls" &&
    n.inputParams.some(p => p.name.toLowerCase().includes("branch") || p.name === "head")
  );

  for (const consumer of prConsumers) {
    for (const producer of branchProducers) {
      edges.push({
        source: producer.slug,
        target: consumer.slug,
        parameter: "branch",
        confidence: 0.5,
        reason: `Cross-service: ${consumer.slug} needs branch info from ${producer.slug}`,
        tier: "heuristic",
      });
    }
  }

  // GitHub: label operations need label names from list labels
  const labelProducers = nodes.filter(n =>
    n.toolkit === "github" &&
    n.slug.includes("LABEL") &&
    n.category === "read"
  );
  const labelConsumers = nodes.filter(n =>
    n.toolkit === "github" &&
    !n.slug.includes("LABEL") &&
    n.inputParams.some(p => p.name.toLowerCase().includes("label"))
  );

  for (const consumer of labelConsumers) {
    for (const producer of labelProducers) {
      edges.push({
        source: producer.slug,
        target: consumer.slug,
        parameter: "label",
        confidence: 0.5,
        reason: `Cross-service: ${consumer.slug} needs label from ${producer.slug}`,
        tier: "heuristic",
      });
    }
  }

  return edges;
}

// Rule 5: Required-param clustering — group tools sharing required params
function rule5RequiredParamClustering(nodes: ToolNode[]): DependencyEdge[] {
  const edges: DependencyEdge[] = [];

  // Ubiquitous params that almost every tool in a toolkit needs — these are
  // context/scope identifiers, not entity-specific IDs worth graphing.
  const UBIQUITOUS_PARAMS = new Set([
    "owner", "repo", "org", "username", "enterprise",
    "calendar_id", "spreadsheet_id",
  ]);

  // Group tools by their required params (only entity-specific ID-like params)
  const paramGroups = new Map<string, ToolNode[]>();
  for (const node of nodes) {
    for (const param of node.requiredParams) {
      if (UBIQUITOUS_PARAMS.has(param)) continue;
      if (!param.includes("id") && !param.includes("number")) continue;
      const list = paramGroups.get(param) ?? [];
      list.push(node);
      paramGroups.set(param, list);
    }
  }

  for (const [param, group] of paramGroups) {
    if (group.length < 2 || group.length > 40) continue;

    const producers = group.filter(n => n.category === "read");
    const consumers = group.filter(n => n.category !== "read");

    for (const consumer of consumers) {
      for (const producer of producers) {
        if (producer.slug === consumer.slug) continue;
        if (producer.toolkit !== consumer.toolkit) continue;
        if (producer.service !== consumer.service) continue;

        edges.push({
          source: producer.slug,
          target: consumer.slug,
          parameter: param,
          confidence: 0.7,
          reason: `Both share required param "${param}" — ${producer.slug} (read) → ${consumer.slug} (${consumer.category})`,
          tier: "heuristic",
        });
      }
    }
  }

  return edges;
}

function deduplicateEdges(edges: DependencyEdge[]): DependencyEdge[] {
  const edgeMap = new Map<string, DependencyEdge>();
  for (const edge of edges) {
    const key = `${edge.source}→${edge.target}:${edge.parameter}`;
    const existing = edgeMap.get(key);
    if (!existing || edge.confidence > existing.confidence) {
      edgeMap.set(key, edge);
    }
  }
  return Array.from(edgeMap.values());
}

export function heuristicMatch(nodes: ToolNode[]): DependencyEdge[] {
  console.log("Running heuristic dependency detection...");

  const serviceGroups = groupByService(nodes);
  let allEdges: DependencyEdge[] = [];

  // Run rules 1-3 per service group (intra-service)
  for (const [groupKey, groupNodes] of serviceGroups) {
    const r1 = rule1IdParamMatching(groupNodes);
    const r2 = rule2SlugVerbNoun(groupNodes);
    const r3 = rule3DescriptionKeywords(groupNodes);
    allEdges.push(...r1, ...r2, ...r3);
  }

  // Also run rules 1-3 across all nodes within each toolkit
  const byToolkit = new Map<string, ToolNode[]>();
  for (const node of nodes) {
    const list = byToolkit.get(node.toolkit) ?? [];
    list.push(node);
    byToolkit.set(node.toolkit, list);
  }
  for (const [, toolkitNodes] of byToolkit) {
    allEdges.push(...rule1IdParamMatching(toolkitNodes));
  }

  // Rule 4 & 5 across all nodes
  allEdges.push(...rule4CrossService(nodes));
  allEdges.push(...rule5RequiredParamClustering(nodes));

  allEdges = deduplicateEdges(allEdges);

  console.log(`  Heuristic rules found ${allEdges.length} edges`);
  const byConfidence = [0.9, 0.8, 0.7, 0.6, 0.5].map(c => ({
    confidence: c,
    count: allEdges.filter(e => e.confidence === c).length,
  }));
  for (const { confidence, count } of byConfidence) {
    if (count > 0) console.log(`    Confidence ${confidence}: ${count} edges`);
  }

  return allEdges;
}
