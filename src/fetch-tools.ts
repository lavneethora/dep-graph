import { Composio } from "@composio/core";
import { existsSync } from "fs";
import { readFile, writeFile, mkdir } from "fs/promises";
import type { RawTool } from "./types";

const DATA_DIR = new URL("../data/", import.meta.url).pathname;

async function ensureDataDir() {
  if (!existsSync(DATA_DIR)) await mkdir(DATA_DIR, { recursive: true });
}

async function fetchToolkit(composio: Composio, toolkit: string): Promise<RawTool[]> {
  console.log(`  Fetching ${toolkit} tools from Composio API...`);
  const tools = await composio.tools.getRawComposioTools({
    toolkits: [toolkit],
    limit: 1000,
  });
  console.log(`  Got ${tools.length} ${toolkit} tools`);
  return tools as unknown as RawTool[];
}

export async function fetchTools(fresh = false): Promise<{ googlesuper: RawTool[]; github: RawTool[] }> {
  await ensureDataDir();

  const gsPath = `${DATA_DIR}googlesuper_tools.json`;
  const ghPath = `${DATA_DIR}github_tools.json`;

  if (!fresh && existsSync(gsPath) && existsSync(ghPath)) {
    console.log("Using cached tool data from data/");
    const [gs, gh] = await Promise.all([
      readFile(gsPath, "utf-8").then(JSON.parse),
      readFile(ghPath, "utf-8").then(JSON.parse),
    ]);
    console.log(`  Google Super: ${gs.length} tools, GitHub: ${gh.length} tools`);
    return { googlesuper: gs, github: gh };
  }

  console.log("Fetching tools from Composio API...");
  const composio = new Composio();

  const [googlesuper, github] = await Promise.all([
    fetchToolkit(composio, "googlesuper"),
    fetchToolkit(composio, "github"),
  ]);

  await Promise.all([
    writeFile(gsPath, JSON.stringify(googlesuper, null, 2)),
    writeFile(ghPath, JSON.stringify(github, null, 2)),
  ]);
  console.log("Cached tool data to data/");

  return { googlesuper, github };
}
