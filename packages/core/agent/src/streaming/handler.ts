import type { AgentExecutionEvent } from "../types.js";

export type StreamSink = (event: AgentExecutionEvent) => void;

export class AgentStreamHandler {
  constructor(private readonly sink: StreamSink) {}

  publish(event: AgentExecutionEvent): void {
    this.sink(event);
  }

  publishMany(events: AgentExecutionEvent[]): void {
    for (const event of events) {
      this.publish(event);
    }
  }
}
