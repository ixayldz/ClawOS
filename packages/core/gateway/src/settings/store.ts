import type {
  Channel,
  ChannelSetting,
  GeneralSettings,
  UpdateGeneralSettingsRequest
} from "@clawos/shared-types";
import postgres, { type Sql } from "postgres";

const CHANNELS: Channel[] = [
  "webchat",
  "slack",
  "whatsapp",
  "telegram",
  "discord",
  "teams",
  "signal",
  "lark",
  "feishu",
  "imessage"
];

const DEFAULT_GENERAL_SETTINGS: GeneralSettings = {
  defaultModel: "openai/gpt-5.2-2025-12-11",
  auditRetentionDays: 30,
  maintenanceMode: false
};

function toGeneralSettings(row: {
  default_model: string;
  audit_retention_days: string | number;
  maintenance_mode: boolean;
}): GeneralSettings {
  return {
    defaultModel: row.default_model,
    auditRetentionDays:
      typeof row.audit_retention_days === "number"
        ? row.audit_retention_days
        : Number.parseInt(row.audit_retention_days, 10),
    maintenanceMode: row.maintenance_mode
  };
}

export interface ChannelSettingsStore {
  list(): Promise<ChannelSetting[]>;
  set(channel: Channel, enabled: boolean): Promise<ChannelSetting>;
  getGeneral(): Promise<GeneralSettings>;
  updateGeneral(input: UpdateGeneralSettingsRequest): Promise<GeneralSettings>;
}

export class InMemoryChannelSettingsStore implements ChannelSettingsStore {
  private readonly state = new Map<Channel, boolean>(
    CHANNELS.map((channel) => [channel, true] as const)
  );
  private general: GeneralSettings = { ...DEFAULT_GENERAL_SETTINGS };

  async list(): Promise<ChannelSetting[]> {
    return CHANNELS.map((channel) => ({
      channel,
      enabled: this.state.get(channel) ?? false
    }));
  }

  async set(channel: Channel, enabled: boolean): Promise<ChannelSetting> {
    this.state.set(channel, enabled);
    return {
      channel,
      enabled
    };
  }

  async getGeneral(): Promise<GeneralSettings> {
    return { ...this.general };
  }

  async updateGeneral(input: UpdateGeneralSettingsRequest): Promise<GeneralSettings> {
    this.general = {
      ...this.general,
      ...(input.defaultModel !== undefined ? { defaultModel: input.defaultModel } : {}),
      ...(input.auditRetentionDays !== undefined
        ? { auditRetentionDays: input.auditRetentionDays }
        : {}),
      ...(input.maintenanceMode !== undefined ? { maintenanceMode: input.maintenanceMode } : {})
    };

    return { ...this.general };
  }
}

type ChannelSettingsRow = {
  channel: Channel;
  enabled: boolean;
};

type GeneralSettingsRow = {
  id: string;
  default_model: string;
  audit_retention_days: string | number;
  maintenance_mode: boolean;
  updated_at_ms: string | number;
};

export interface PostgresChannelSettingsStoreOptions {
  connectionString?: string;
  sql?: Sql;
  maxConnections?: number;
}

export class PostgresChannelSettingsStore implements ChannelSettingsStore {
  private readonly sql: Sql;
  private readonly ownsClient: boolean;
  private readonly initializePromise: Promise<void>;
  private readonly channelSettingsTable = "clawos_channel_settings";
  private readonly generalSettingsTable = "clawos_general_settings";
  private readonly generalSettingsId = "default";

  constructor(options: PostgresChannelSettingsStoreOptions) {
    if (options.sql) {
      this.sql = options.sql;
      this.ownsClient = false;
    } else if (options.connectionString) {
      this.sql = postgres(options.connectionString, {
        max: options.maxConnections ?? 2,
        onnotice: () => { }
      });
      this.ownsClient = true;
    } else {
      throw new Error("PostgresChannelSettingsStore requires sql client or connectionString");
    }

    this.initializePromise = this.initialize();
    void this.initializePromise.catch(() => { });
  }

  async list(): Promise<ChannelSetting[]> {
    await this.ensureInitialized();
    const rows = await this.sql<ChannelSettingsRow[]>`
      select
        channel,
        enabled
      from ${this.sql(this.channelSettingsTable)}
    `;
    const enabledByChannel = new Map(rows.map((row) => [row.channel, Boolean(row.enabled)]));

    return CHANNELS.map((channel) => ({
      channel,
      enabled: enabledByChannel.get(channel) ?? true
    }));
  }

  async set(channel: Channel, enabled: boolean): Promise<ChannelSetting> {
    await this.ensureInitialized();
    await this.sql`
      insert into ${this.sql(this.channelSettingsTable)} (
        channel,
        enabled
      )
      values (
        ${channel},
        ${enabled}
      )
      on conflict (channel)
      do update set
        enabled = excluded.enabled
    `;

    return {
      channel,
      enabled
    };
  }

  async getGeneral(): Promise<GeneralSettings> {
    await this.ensureInitialized();
    const rows = await this.sql<GeneralSettingsRow[]>`
      select
        id,
        default_model,
        audit_retention_days,
        maintenance_mode,
        updated_at_ms
      from ${this.sql(this.generalSettingsTable)}
      where id = ${this.generalSettingsId}
      limit 1
    `;
    const row = rows[0];
    if (row) {
      return toGeneralSettings(row);
    }

    const now = Date.now();
    await this.sql`
      insert into ${this.sql(this.generalSettingsTable)} (
        id,
        default_model,
        audit_retention_days,
        maintenance_mode,
        updated_at_ms
      )
      values (
        ${this.generalSettingsId},
        ${DEFAULT_GENERAL_SETTINGS.defaultModel},
        ${DEFAULT_GENERAL_SETTINGS.auditRetentionDays},
        ${DEFAULT_GENERAL_SETTINGS.maintenanceMode},
        ${now}
      )
      on conflict (id)
      do nothing
    `;

    return { ...DEFAULT_GENERAL_SETTINGS };
  }

  async updateGeneral(input: UpdateGeneralSettingsRequest): Promise<GeneralSettings> {
    await this.ensureInitialized();
    const current = await this.getGeneral();
    const next: GeneralSettings = {
      ...current,
      ...(input.defaultModel !== undefined ? { defaultModel: input.defaultModel } : {}),
      ...(input.auditRetentionDays !== undefined
        ? { auditRetentionDays: input.auditRetentionDays }
        : {}),
      ...(input.maintenanceMode !== undefined ? { maintenanceMode: input.maintenanceMode } : {})
    };

    await this.sql`
      insert into ${this.sql(this.generalSettingsTable)} (
        id,
        default_model,
        audit_retention_days,
        maintenance_mode,
        updated_at_ms
      )
      values (
        ${this.generalSettingsId},
        ${next.defaultModel},
        ${next.auditRetentionDays},
        ${next.maintenanceMode},
        ${Date.now()}
      )
      on conflict (id)
      do update set
        default_model = excluded.default_model,
        audit_retention_days = excluded.audit_retention_days,
        maintenance_mode = excluded.maintenance_mode,
        updated_at_ms = excluded.updated_at_ms
    `;

    return next;
  }

  async close(): Promise<void> {
    if (!this.ownsClient) {
      return;
    }

    await this.sql.end({ timeout: 5 });
  }

  private async ensureInitialized(): Promise<void> {
    await this.initializePromise;
  }

  private async initialize(): Promise<void> {
    await this.sql`
      create table if not exists ${this.sql(this.channelSettingsTable)} (
        channel text primary key,
        enabled boolean not null
      )
    `;

    for (const channel of CHANNELS) {
      await this.sql`
        insert into ${this.sql(this.channelSettingsTable)} (
          channel,
          enabled
        )
        values (
          ${channel},
          ${true}
        )
        on conflict (channel)
        do nothing
      `;
    }

    await this.sql`
      create table if not exists ${this.sql(this.generalSettingsTable)} (
        id text primary key,
        default_model text not null,
        audit_retention_days integer not null,
        maintenance_mode boolean not null,
        updated_at_ms bigint not null
      )
    `;

    const now = Date.now();
    await this.sql`
      insert into ${this.sql(this.generalSettingsTable)} (
        id,
        default_model,
        audit_retention_days,
        maintenance_mode,
        updated_at_ms
      )
      values (
        ${this.generalSettingsId},
        ${DEFAULT_GENERAL_SETTINGS.defaultModel},
        ${DEFAULT_GENERAL_SETTINGS.auditRetentionDays},
        ${DEFAULT_GENERAL_SETTINGS.maintenanceMode},
        ${now}
      )
      on conflict (id)
      do nothing
    `;
  }
}
