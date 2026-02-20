import type { AdminStreamEvent, AdminStreamEventType } from "@clawos/shared-types";

type EventSink = (event: AdminStreamEvent) => void;

function createSubscriptionId(): string {
  return `sub_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

export class AdminEventBus {
  private readonly subscriptions = new Map<string, EventSink>();

  publish(type: AdminStreamEventType, payload?: Record<string, unknown>): AdminStreamEvent {
    const event: AdminStreamEvent = {
      type,
      timestamp: Date.now(),
      ...(payload ? { payload } : {})
    };

    for (const sink of this.subscriptions.values()) {
      sink(event);
    }

    return event;
  }

  subscribe(sink: EventSink): () => void {
    const id = createSubscriptionId();
    this.subscriptions.set(id, sink);
    return () => {
      this.subscriptions.delete(id);
    };
  }

  size(): number {
    return this.subscriptions.size;
  }
}
