import type { RawTool, ToolNode } from "./types";
import { classifyCategory, classifyService, flattenParams } from "./utils";

export function classifyTools(rawTools: RawTool[], toolkit: "googlesuper" | "github"): ToolNode[] {
  return rawTools.map(tool => {
    const inputParams = flattenParams(tool.inputParameters);
    return {
      slug: tool.slug,
      name: tool.name,
      description: tool.description ?? "",
      service: classifyService(tool.slug, toolkit, tool.description, tool.tags),
      toolkit,
      category: classifyCategory(tool.slug, toolkit),
      inputParams,
      requiredParams: inputParams.filter(p => p.required).map(p => p.name),
    };
  });
}

export function groupByService(nodes: ToolNode[]): Map<string, ToolNode[]> {
  const groups = new Map<string, ToolNode[]>();
  for (const node of nodes) {
    const key = `${node.toolkit}:${node.service}`;
    const list = groups.get(key) ?? [];
    list.push(node);
    groups.set(key, list);
  }
  return groups;
}
