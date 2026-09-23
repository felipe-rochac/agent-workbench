export type Kind = 'agent' | 'skill' | 'instruction' | 'prompt';
export type Scope = 'global' | 'project' | 'extension' | 'custom';
export interface Item {
  id: string;
  sourceId: string;
  name: string;
  description: string;
  kind: Kind;
  scope: Scope;
  projectId: string | null;
  path: string;
  relativePath: string;
  projectRelativePath: string | null;
  isWorktree: boolean;
  duplicateIds: string[];
  readonly: boolean;
  archived: boolean;
  modified: string;
  version: string;
  content: string;
  body: string;
  model: string;
  tools: string[];
  metadata: Record<string, unknown>;
  issue: string;
}
export interface Source {
  id: string;
  name: string;
  path: string;
  scope: Scope;
  projectId: string | null;
  readonly: boolean;
  available: boolean;
  count: number;
  custom: boolean;
}
export interface Project { id: string; name: string; path: string; isWorktree: boolean }
export interface Catalog { items: Item[]; sources: Source[]; projects: Project[]; warnings: string[]; scannedAt: string }

export async function api<Type>(url: string, options: RequestInit = {}): Promise<Type> {
  const response = await fetch(`/api${url}`, { ...options, headers: { 'Content-Type': 'application/json', 'X-Agent-Workbench': 'local', ...options.headers } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data as Type;
}