import type { ParamInfo } from "./types";

const VERB_PATTERNS: Record<string, string[]> = {
  create: ["CREATE", "ADD", "INSERT", "NEW", "MAKE", "GENERATE", "INIT"],
  read: ["GET", "LIST", "FETCH", "SEARCH", "FIND", "RETRIEVE", "READ", "LOOKUP", "CHECK", "SHOW", "VIEW", "QUERY"],
  update: ["UPDATE", "MODIFY", "EDIT", "PATCH", "SET", "CHANGE", "RENAME", "MOVE", "MERGE", "ASSIGN"],
  delete: ["DELETE", "REMOVE", "DESTROY", "CLEAR", "PURGE", "REVOKE", "UNASSIGN"],
  action: ["SEND", "REPLY", "FORWARD", "PUBLISH", "SUBMIT", "APPROVE", "REJECT", "CLOSE", "OPEN", "LOCK", "UNLOCK", "STAR", "UNSTAR", "ARCHIVE", "MARK", "ENABLE", "DISABLE", "TRIGGER", "SYNC", "EXPORT", "IMPORT", "DOWNLOAD", "UPLOAD", "COPY", "CLONE", "FORK", "WATCH", "UNWATCH", "SUBSCRIBE", "UNSUBSCRIBE", "TRANSFER", "INVITE", "ACCEPT", "DECLINE", "REQUEST", "CANCEL", "RERUN", "RESTART", "STOP", "DISMISS", "PIN", "UNPIN"],
};

const GOOGLE_SERVICE_KEYWORDS: Record<string, string[]> = {
  gmail: ["GMAIL", "EMAIL", "MAIL", "MESSAGE", "THREAD", "DRAFT", "LABEL", "INBOX"],
  drive: ["DRIVE", "FILE", "FOLDER", "PERMISSION", "SHARED_DRIVE"],
  calendar: ["CALENDAR", "EVENT", "FREEBUSY", "ATTENDEE"],
  sheets: ["SHEET", "SPREADSHEET", "CELL", "ROW", "COLUMN", "RANGE", "NAMED_RANGE"],
  docs: ["DOC", "DOCUMENT", "PARAGRAPH", "HEADER", "FOOTER", "TABLE_OF_CONTENTS"],
  tasks: ["TASK", "TASKLIST", "TASK_LIST"],
  contacts: ["CONTACT", "PEOPLE", "PERSON", "DIRECTORY"],
  photos: ["PHOTO", "ALBUM", "MEDIA_ITEM"],
  meet: ["MEET", "CONFERENCE"],
  analytics: ["ANALYTICS", "REPORT", "METRIC"],
  ads: ["ADS", "CAMPAIGN", "AD_GROUP", "CUSTOMER_LIST"],
  forms: ["FORM", "RESPONSE"],
  slides: ["SLIDE", "PRESENTATION"],
  keep: ["KEEP", "NOTE"],
  chat: ["CHAT", "SPACE", "MEMBERSHIP"],
};

const GITHUB_SERVICE_KEYWORDS: Record<string, string[]> = {
  issues: ["ISSUE"],
  pulls: ["PULL", "PULL_REQUEST", "PR", "REVIEW", "REVIEW_COMMENT"],
  repos: ["REPO", "REPOSITORY", "COLLABORATOR", "BRANCH", "TAG", "RELEASE", "TOPIC", "AUTOLINK"],
  actions: ["WORKFLOW", "WORKFLOW_RUN", "ACTION", "ARTIFACT", "JOB", "RUNNER", "SECRET", "VARIABLE", "ENVIRONMENT"],
  gists: ["GIST"],
  orgs: ["ORG", "ORGANIZATION", "TEAM", "MEMBER", "MEMBERSHIP"],
  users: ["USER", "FOLLOWER", "FOLLOWING", "SSH_KEY", "GPG_KEY"],
  commits: ["COMMIT", "STATUS", "CHECK_RUN", "CHECK_SUITE"],
  git: ["GIT_REF", "GIT_TAG", "GIT_TREE", "GIT_BLOB", "GIT_COMMIT"],
  projects: ["PROJECT", "PROJECT_CARD", "PROJECT_COLUMN"],
  packages: ["PACKAGE"],
  codespaces: ["CODESPACE"],
  webhooks: ["WEBHOOK", "HOOK"],
  deployments: ["DEPLOYMENT", "DEPLOY"],
  notifications: ["NOTIFICATION"],
  stars: ["STAR", "STARGAZER"],
  migrations: ["MIGRATION"],
  labels: ["LABEL"],
  milestones: ["MILESTONE"],
  comments: ["COMMENT"],
};

export function parseSlug(slug: string, toolkit: "googlesuper" | "github"): { verb: string; noun: string; rawParts: string[] } {
  const prefix = toolkit === "googlesuper" ? "GOOGLESUPER_" : "GITHUB_";
  const stripped = slug.startsWith(prefix) ? slug.slice(prefix.length) : slug;
  const parts = stripped.split("_");

  let verb = parts[0] ?? "";
  let nounParts: string[] = [];

  // Handle multi-word verbs like "REPLY_TO"
  if (parts[1] === "TO" || parts[1] === "FOR" || parts[1] === "BY" || parts[1] === "FROM" || parts[1] === "IN" || parts[1] === "ON" || parts[1] === "WITH" || parts[1] === "AN" || parts[1] === "A" || parts[1] === "THE" || parts[1] === "ALL" || parts[1] === "OR") {
    verb = `${parts[0]}_${parts[1]}`;
    nounParts = parts.slice(2);
  } else {
    nounParts = parts.slice(1);
  }

  const noun = nounParts.join("_").toLowerCase();
  return { verb: verb.toUpperCase(), noun, rawParts: parts };
}

export function classifyCategory(slug: string, toolkit: "googlesuper" | "github"): "create" | "read" | "update" | "delete" | "action" | "other" {
  const { verb } = parseSlug(slug, toolkit);

  for (const [category, verbs] of Object.entries(VERB_PATTERNS)) {
    if (verbs.some(v => verb === v || verb.startsWith(v + "_"))) {
      return category as "create" | "read" | "update" | "delete" | "action";
    }
  }
  return "other";
}

export function classifyService(slug: string, toolkit: "googlesuper" | "github", description?: string, tags?: string[]): string {
  const prefix = toolkit === "googlesuper" ? "GOOGLESUPER_" : "GITHUB_";
  const stripped = slug.startsWith(prefix) ? slug.slice(prefix.length) : slug;
  const upperStripped = stripped.toUpperCase();
  const upperDesc = (description ?? "").toUpperCase();

  const keywords = toolkit === "googlesuper" ? GOOGLE_SERVICE_KEYWORDS : GITHUB_SERVICE_KEYWORDS;

  // Check tags first
  if (tags?.length) {
    for (const tag of tags) {
      const upperTag = tag.toUpperCase();
      for (const [service, kws] of Object.entries(keywords)) {
        if (kws.some(kw => upperTag.includes(kw))) return service;
      }
    }
  }

  // Check slug
  for (const [service, kws] of Object.entries(keywords)) {
    if (kws.some(kw => upperStripped.includes(kw))) return service;
  }

  // Check description
  for (const [service, kws] of Object.entries(keywords)) {
    if (kws.some(kw => upperDesc.includes(kw))) return service;
  }

  return "general";
}

export function extractEntityType(paramName: string): string | null {
  const lower = paramName.toLowerCase();

  // Strip common suffixes
  if (lower.endsWith("_id") || lower.endsWith("_ids")) {
    const entity = lower.replace(/_ids?$/, "");
    return normalizeEntity(entity);
  }
  if (lower.endsWith("_number") || lower.endsWith("_numbers")) {
    const entity = lower.replace(/_numbers?$/, "");
    return normalizeEntity(entity);
  }
  if (lower.endsWith("_name") || lower.endsWith("_names")) {
    const entity = lower.replace(/_names?$/, "");
    return normalizeEntity(entity);
  }
  if (lower.endsWith("_slug") || lower.endsWith("_key")) {
    const entity = lower.replace(/_(slug|key)$/, "");
    return normalizeEntity(entity);
  }

  return null;
}

function normalizeEntity(entity: string): string {
  return entity
    .replace(/^(the|a|an)_/, "")
    .replace(/ies$/, "y")
    .replace(/ses$/, "s")
    .replace(/s$/, "")
    .replace(/_+/g, "_");
}

export function flattenParams(schema?: { properties?: Record<string, any>; required?: string[] }): ParamInfo[] {
  if (!schema?.properties) return [];

  const required = new Set(schema.required ?? []);
  return Object.entries(schema.properties).map(([name, prop]) => ({
    name,
    type: prop?.type ?? (prop?.enum ? "enum" : "unknown"),
    description: prop?.description ?? "",
    required: required.has(name),
  }));
}

export function singularize(word: string): string {
  if (word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.endsWith("ses")) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}
