export interface ParamInfo {
  name: string;
  type: string;
  description: string;
  required: boolean;
}

export interface ToolNode {
  slug: string;
  name: string;
  description: string;
  service: string;
  toolkit: "googlesuper" | "github";
  category: "create" | "read" | "update" | "delete" | "action" | "other";
  inputParams: ParamInfo[];
  requiredParams: string[];
}

export interface DependencyEdge {
  source: string;
  target: string;
  parameter: string;
  confidence: number;
  reason: string;
  tier: "heuristic" | "llm";
}

export interface DependencyGraph {
  nodes: ToolNode[];
  edges: DependencyEdge[];
  metadata: {
    totalTools: number;
    totalEdges: number;
    generatedAt: string;
    services: string[];
  };
}

export interface RawTool {
  slug: string;
  name: string;
  description?: string;
  inputParameters?: {
    type: "object";
    properties: Record<string, any>;
    required?: string[];
    title?: string;
    description?: string;
  };
  outputParameters?: {
    type: "object";
    properties: Record<string, any>;
    required?: string[];
    description?: string;
  };
  tags?: string[];
  toolkit?: { slug: string; name: string; logo?: string };
  version?: string;
  isDeprecated?: boolean;
  isNoAuth?: boolean;
}
