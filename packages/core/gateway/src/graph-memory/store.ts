import type {
  Channel,
  GraphEntityRecord,
  GraphRelationRecord,
  GraphRelationType
} from "@clawos/shared-types";

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase();
}

function tokenize(content: string): string[] {
  const matches = content.match(/[\p{L}\p{N}_-]{3,}/gu) ?? [];
  const unique: string[] = [];
  const seen = new Set<string>();

  for (const match of matches) {
    const normalized = normalizeToken(match);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    unique.push(normalized);
    if (unique.length >= 24) {
      break;
    }
  }

  return unique;
}

interface WorkspaceGraphState {
  entitiesById: Map<string, GraphEntityRecord>;
  entityIdByToken: Map<string, string>;
  relationsById: Map<string, GraphRelationRecord>;
  relationIdByKey: Map<string, string>;
}

function cloneEntity(record: GraphEntityRecord): GraphEntityRecord {
  return {
    ...record,
    ...(record.metadata ? { metadata: { ...record.metadata } } : {})
  };
}

function cloneRelation(record: GraphRelationRecord): GraphRelationRecord {
  return {
    ...record,
    ...(record.metadata ? { metadata: { ...record.metadata } } : {})
  };
}

export class InMemoryGraphMemoryStore {
  private readonly byWorkspace = new Map<string, WorkspaceGraphState>();

  ingest(input: {
    workspaceId: string;
    userId: string;
    content: string;
    channel?: Channel;
    metadata?: Record<string, unknown>;
  }): {
    entities: GraphEntityRecord[];
    relations: GraphRelationRecord[];
  } {
    const state = this.ensureWorkspace(input.workspaceId);
    const tokens = tokenize(input.content);
    const entities: GraphEntityRecord[] = [];
    const relations: GraphRelationRecord[] = [];

    for (const token of tokens) {
      const entity = this.upsertEntity(state, {
        workspaceId: input.workspaceId,
        value: token,
        metadata: {
          userId: input.userId,
          ...(input.channel ? { channel: input.channel } : {}),
          ...(input.metadata ? input.metadata : {})
        }
      });
      entities.push(cloneEntity(entity));
    }

    for (let index = 0; index < entities.length - 1; index += 1) {
      const source = entities[index];
      const target = entities[index + 1];
      if (!source || !target) {
        continue;
      }
      const relation = this.upsertRelation(state, {
        workspaceId: input.workspaceId,
        sourceEntityId: source.id,
        targetEntityId: target.id,
        type: "co_occurs",
        metadata: {
          userId: input.userId,
          ...(input.channel ? { channel: input.channel } : {})
        }
      });
      relations.push(cloneRelation(relation));
    }

    return {
      entities,
      relations
    };
  }

  search(input: {
    workspaceId: string;
    query: string;
    limit?: number;
  }): {
    entities: GraphEntityRecord[];
    relations: GraphRelationRecord[];
  } {
    const state = this.byWorkspace.get(input.workspaceId);
    if (!state) {
      return {
        entities: [],
        relations: []
      };
    }

    const tokens = tokenize(input.query);
    const limit = this.normalizeLimit(input.limit);
    const scored = [...state.entitiesById.values()].map((entity) => {
      let score = entity.score;
      for (const token of tokens) {
        if (entity.value.includes(token)) {
          score += 1;
        }
      }
      return {
        entity,
        score
      };
    });

    const entities = scored
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || b.entity.updatedAtMs - a.entity.updatedAtMs)
      .slice(0, limit)
      .map((entry) => cloneEntity(entry.entity));

    const entityIds = new Set(entities.map((entity) => entity.id));
    const relations = [...state.relationsById.values()]
      .filter(
        (relation) =>
          entityIds.has(relation.sourceEntityId) || entityIds.has(relation.targetEntityId)
      )
      .slice(0, limit * 2)
      .map((relation) => cloneRelation(relation));

    return {
      entities,
      relations
    };
  }

  subgraph(input: {
    workspaceId: string;
    entityId: string;
  }): {
    entity: GraphEntityRecord | null;
    relatedEntities: GraphEntityRecord[];
    relations: GraphRelationRecord[];
  } {
    const state = this.byWorkspace.get(input.workspaceId);
    if (!state) {
      return {
        entity: null,
        relatedEntities: [],
        relations: []
      };
    }

    const entity = state.entitiesById.get(input.entityId);
    if (!entity) {
      return {
        entity: null,
        relatedEntities: [],
        relations: []
      };
    }

    const relations = [...state.relationsById.values()].filter(
      (relation) =>
        relation.sourceEntityId === input.entityId || relation.targetEntityId === input.entityId
    );
    const relatedIds = new Set<string>();
    for (const relation of relations) {
      if (relation.sourceEntityId !== input.entityId) {
        relatedIds.add(relation.sourceEntityId);
      }
      if (relation.targetEntityId !== input.entityId) {
        relatedIds.add(relation.targetEntityId);
      }
    }

    const relatedEntities = [...relatedIds]
      .map((entityId) => state.entitiesById.get(entityId))
      .filter((value): value is GraphEntityRecord => Boolean(value))
      .map((value) => cloneEntity(value));

    return {
      entity: cloneEntity(entity),
      relatedEntities,
      relations: relations.map((relation) => cloneRelation(relation))
    };
  }

  private upsertEntity(
    state: WorkspaceGraphState,
    input: {
      workspaceId: string;
      value: string;
      metadata?: Record<string, unknown>;
    }
  ): GraphEntityRecord {
    const token = normalizeToken(input.value);
    const existingId = state.entityIdByToken.get(token);
    const now = Date.now();
    if (existingId) {
      const existing = state.entitiesById.get(existingId);
      if (!existing) {
        state.entityIdByToken.delete(token);
      } else {
        const updated: GraphEntityRecord = {
          ...existing,
          score: existing.score + 1,
          updatedAtMs: now,
          ...(input.metadata ? { metadata: input.metadata } : {})
        };
        state.entitiesById.set(existingId, updated);
        return updated;
      }
    }

    const entity: GraphEntityRecord = {
      id: createId("gentity"),
      workspaceId: input.workspaceId,
      value: token,
      score: 1,
      createdAtMs: now,
      updatedAtMs: now,
      ...(input.metadata ? { metadata: input.metadata } : {})
    };
    state.entitiesById.set(entity.id, entity);
    state.entityIdByToken.set(token, entity.id);
    return entity;
  }

  private upsertRelation(
    state: WorkspaceGraphState,
    input: {
      workspaceId: string;
      sourceEntityId: string;
      targetEntityId: string;
      type: GraphRelationType;
      metadata?: Record<string, unknown>;
    }
  ): GraphRelationRecord {
    const key = `${input.sourceEntityId}:${input.targetEntityId}:${input.type}`;
    const existingId = state.relationIdByKey.get(key);
    const now = Date.now();
    if (existingId) {
      const existing = state.relationsById.get(existingId);
      if (!existing) {
        state.relationIdByKey.delete(key);
      } else {
        const updated: GraphRelationRecord = {
          ...existing,
          weight: existing.weight + 1,
          updatedAtMs: now,
          ...(input.metadata ? { metadata: input.metadata } : {})
        };
        state.relationsById.set(existingId, updated);
        return updated;
      }
    }

    const relation: GraphRelationRecord = {
      id: createId("grel"),
      workspaceId: input.workspaceId,
      sourceEntityId: input.sourceEntityId,
      targetEntityId: input.targetEntityId,
      type: input.type,
      weight: 1,
      createdAtMs: now,
      updatedAtMs: now,
      ...(input.metadata ? { metadata: input.metadata } : {})
    };
    state.relationsById.set(relation.id, relation);
    state.relationIdByKey.set(key, relation.id);
    return relation;
  }

  private normalizeLimit(value: number | undefined): number {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return 12;
    }

    return Math.max(1, Math.min(100, Math.floor(value)));
  }

  private ensureWorkspace(workspaceId: string): WorkspaceGraphState {
    const existing = this.byWorkspace.get(workspaceId);
    if (existing) {
      return existing;
    }

    const created: WorkspaceGraphState = {
      entitiesById: new Map(),
      entityIdByToken: new Map(),
      relationsById: new Map(),
      relationIdByKey: new Map()
    };
    this.byWorkspace.set(workspaceId, created);
    return created;
  }
}
