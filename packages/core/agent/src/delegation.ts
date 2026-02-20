export interface DelegationTask {
  id: string;
  content: string;
  depth: number;
  role: "coordinator" | "worker";
  parentId?: string;
  parallelGroup?: string;
  childIds?: string[];
}

export interface DelegationHierarchy {
  rootTaskIds: string[];
  maxDepthObserved: number;
  coordinatorCount: number;
  workerCount: number;
  leafTaskIds: string[];
}

export interface DelegationPlan {
  tasks: DelegationTask[];
  droppedLoops: number;
  reachedDepthLimit: boolean;
  hierarchy: DelegationHierarchy;
}

export interface DelegationOptions {
  maxDepth?: number;
  maxTasks?: number;
}

const DEFAULT_MAX_DEPTH = 2;
const DEFAULT_MAX_TASKS = 12;

const SEPARATORS: RegExp[] = [
  /\n+/g,
  /;+/g,
  /\band then\b/gi,
  /\bthen\b/gi,
  /\bve sonra\b/gi,
  /\bsonra\b/gi
];

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function normalize(value: number | undefined, fallback: number, min: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return fallback;
  }

  return Math.max(min, Math.floor(value));
}

function normalizeSignature(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function splitTask(input: string): string[] {
  let chunks = [input.trim()];

  for (const separator of SEPARATORS) {
    chunks = chunks
      .flatMap((chunk) => chunk.split(separator))
      .map((chunk) => chunk.trim())
      .filter((chunk) => chunk.length > 0);
  }

  if (chunks.length <= 1) {
    return [input.trim()];
  }

  return chunks;
}

interface VisitInput {
  content: string;
  depth: number;
  parentId?: string;
  parallelGroup?: string;
}

function upsertTask(tasks: DelegationTask[], next: DelegationTask): void {
  const existingIndex = tasks.findIndex((task) => task.id === next.id);
  if (existingIndex === -1) {
    tasks.push(next);
    return;
  }
  tasks[existingIndex] = next;
}

export function createDelegationPlan(
  content: string,
  options: DelegationOptions = {}
): DelegationPlan {
  const maxDepth = normalize(options.maxDepth, DEFAULT_MAX_DEPTH, 0);
  const maxTasks = normalize(options.maxTasks, DEFAULT_MAX_TASKS, 1);
  const tasks: DelegationTask[] = [];
  const seen = new Set<string>();
  let droppedLoops = 0;
  let reachedDepthLimit = false;

  const visit = (input: VisitInput): string | null => {
    if (tasks.length >= maxTasks) {
      return null;
    }

    const trimmed = input.content.trim();
    if (trimmed.length === 0) {
      return null;
    }

    const signature = normalizeSignature(trimmed);
    if (signature.length > 0) {
      if (seen.has(signature)) {
        droppedLoops += 1;
        return null;
      }
      seen.add(signature);
    }

    const split = splitTask(trimmed);
    if (input.depth >= maxDepth || split.length <= 1) {
      if (input.depth >= maxDepth && split.length > 1) {
        reachedDepthLimit = true;
      }

      const taskId = createId("sub");
      tasks.push({
        id: taskId,
        role: "worker",
        content: trimmed,
        depth: input.depth,
        ...(input.parentId ? { parentId: input.parentId } : {}),
        ...(input.parallelGroup ? { parallelGroup: input.parallelGroup } : {})
      });
      return taskId;
    }

    const coordinatorId = createId("sub");
    tasks.push({
      id: coordinatorId,
      role: "coordinator",
      content: trimmed,
      depth: input.depth,
      ...(input.parentId ? { parentId: input.parentId } : {}),
      ...(input.parallelGroup ? { parallelGroup: input.parallelGroup } : {})
    });

    const parallelGroup = createId("parallel");
    const childIds: string[] = [];
    for (const part of split) {
      const childId = visit({
        content: part,
        depth: input.depth + 1,
        parentId: coordinatorId,
        parallelGroup
      });
      if (childId) {
        childIds.push(childId);
      }
    }

    upsertTask(tasks, {
      id: coordinatorId,
      role: "coordinator",
      content: trimmed,
      depth: input.depth,
      ...(input.parentId ? { parentId: input.parentId } : {}),
      ...(input.parallelGroup ? { parallelGroup: input.parallelGroup } : {}),
      ...(childIds.length > 0 ? { childIds } : {})
    });

    return coordinatorId;
  };

  visit({
    content,
    depth: 0
  });

  const hasWorkerTask = tasks.some((task) => task.role === "worker");
  if (tasks.length === 0 || !hasWorkerTask) {
    tasks.push({
      id: createId("sub"),
      role: "worker",
      content: content.trim().length > 0 ? content.trim() : content,
      depth: 0
    });
  }

  const rootTaskIds = tasks
    .filter((task) => !task.parentId)
    .map((task) => task.id);
  const leafTaskIds = tasks
    .filter((task) => task.role === "worker" && (!task.childIds || task.childIds.length === 0))
    .map((task) => task.id);
  const maxDepthObserved = tasks.reduce((maxDepthValue, task) => {
    return Math.max(maxDepthValue, task.depth);
  }, 0);
  const coordinatorCount = tasks.filter((task) => task.role === "coordinator").length;
  const workerCount = tasks.filter((task) => task.role === "worker").length;

  if (maxDepthObserved >= maxDepth) {
    reachedDepthLimit = true;
  }

  return {
    tasks,
    droppedLoops,
    reachedDepthLimit,
    hierarchy: {
      rootTaskIds,
      maxDepthObserved,
      coordinatorCount,
      workerCount,
      leafTaskIds
    }
  };
}
