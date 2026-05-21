# Composio Tool Dependency Graph

A dependency graph analyzer for [Composio](https://composio.dev) toolkits that discovers which tools must be called before others based on their input/output parameter relationships.

Built for the **Google Super** (442 tools) and **GitHub** (867 tools) toolkits.

![Graph Preview](https://img.shields.io/badge/nodes-1309-blue) ![Edges](https://img.shields.io/badge/edges-2546-green) ![Services](https://img.shields.io/badge/services-34-orange)

## How It Works

Tools often depend on other tools — for example, `GMAIL_REPLY_TO_THREAD` needs a `thread_id`, which can be obtained from `GMAIL_LIST_THREADS`. This project automatically discovers these relationships using a two-tier approach:

### Tier 1 — Heuristic Rules (fast, deterministic)
1. **ID parameter matching** — Required inputs ending in `_id`/`_number` are matched to tools that produce those entities (LIST, GET, CREATE, SEARCH operations)
2. **Slug verb-noun patterns** — Tools acting on an entity (UPDATE, DELETE, REPLY) depend on tools that retrieve it
3. **Description keyword extraction** — Parses tool descriptions for "requires/needs X" and "returns/lists X" patterns
4. **Cross-service dependencies** — Known patterns like Gmail needing contact lookups for email addresses
5. **Required-param clustering** — Groups tools sharing the same required parameters, with read tools as producers

### Tier 2 — LLM Refinement (targeted, semantic)
- Validates ambiguous heuristic edges using Gemini Flash via OpenRouter
- Discovers missed within-service dependencies by analyzing tool groups
- Prunes false positives, adds semantically-discovered edges

## Interactive Visualization

The output is a self-contained HTML file with a D3.js force-directed graph:

- **Search** — filter tools by name/slug
- **Confidence slider** — show/hide edges by detection quality (0.4–1.0)
- **Toolkit filter** — view Google Super, GitHub, or both
- **Click a node** — isolate its immediate neighbors
- **Hover** — tooltip with tool description, service, category, and degree
- **Legend** — toggle service groups on/off
- **Drag nodes** — manually arrange the layout
- **Zoom/pan** — mouse wheel and drag

## Setup

**Prerequisites:** [Bun](https://bun.sh), a [Composio API key](https://platform.composio.dev)

```bash
# Install dependencies
bun install

# Create .env with your keys
cat > .env << EOF
COMPOSIO_API_KEY=your_key_here
OPENROUTER_API_KEY=your_key_here
EOF

# Run the pipeline
bun run src/index.ts

# Open the visualization
open viz/index.html
```

### CLI Flags
- `--skip-llm` — skip LLM refinement (faster, heuristic-only)
- `--fresh` — re-fetch tools from API instead of using cache

## Project Structure

```
src/
  index.ts              # Pipeline orchestrator
  types.ts              # TypeScript type definitions
  fetch-tools.ts        # Fetches tools from Composio SDK, caches to disk
  classify.ts           # Classifies tools by service group and CRUD category
  heuristic-matcher.ts  # Tier 1: 5-rule heuristic dependency detection
  llm-matcher.ts        # Tier 2: LLM validation and discovery via OpenRouter
  graph-builder.ts      # Merges edges, deduplicates, computes graph stats
  visualize.ts          # Generates interactive D3.js HTML visualization
  utils.ts              # Slug parsing, entity extraction, param flattening
data/                   # Cached tool JSON + graph.json output
viz/
  index.html            # Interactive visualization (generated)
```

## Tech Stack

- **Runtime:** Bun
- **Language:** TypeScript
- **SDK:** @composio/core for tool fetching
- **LLM:** Gemini 2.0 Flash via OpenRouter API
- **Visualization:** D3.js v7 (canvas rendering for performance)
