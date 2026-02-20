import type { ChannelMessageEnvelope, MessageHandler } from "./types.js";

export abstract class BaseChannelAdapter {
  protected messageHandler: MessageHandler | null = null;

  abstract readonly name: string;
  abstract connect(): Promise<void>;
  abstract disconnect(): Promise<void>;
  abstract sendMessage(envelope: ChannelMessageEnvelope): Promise<void>;

  onMessage(handler: MessageHandler): void {
    this.messageHandler = handler;
  }

  protected async emitMessage(envelope: ChannelMessageEnvelope): Promise<void> {
    if (!this.messageHandler) {
      return;
    }

    await this.messageHandler(envelope);
  }
}
