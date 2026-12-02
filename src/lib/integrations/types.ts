// Connector contract: every provider is one module with the same shape, the sync engine only
// talks to this interface. Framework-free (no React, no Next, no database) so the module can move
// into a shared package for emuchat later.

import type { ProviderId } from "./providers";

/** An account the token can see (ClickUp: a Workspace, called "team" in the API). */
export type ExternalAccount = { id: string; name: string };

export type AccountInfo = { accounts: ExternalAccount[] };

export type ExternalStatus = { name: string; type: string; color: string | null };

/** Selectable containers as a tree: space → folder → list (folderless lists sit on the space). */
export type ContainerNode = {
  id: string;
  name: string;
  kind: "space" | "folder" | "list";
  /** Statuses defined on this container (spaces in ClickUp). */
  statuses?: ExternalStatus[];
  children: ContainerNode[];
};

export type ExternalPerson = { id: string; name: string; email: string | null };

/** A group of people (ClickUp user group, e.g. "Grafik"); `members` only from listGroups. */
export type ExternalGroup = { id: string; name: string; color: string | null; members: ExternalPerson[] };

/** Option of a dropdown/labels field. ClickUp dropdown values point at `orderindex`, labels at `id`. */
export type ExternalFieldOption = { id: string; name: string; color: string | null; orderindex: number | null };

/**
 * A custom field of a task with its value as the provider sends it (shape depends on `type`).
 * Definitions arrive with every task, so no extra request per list is needed.
 */
export type ExternalField = {
  id: string;
  name: string;
  /** Provider type, e.g. ClickUp "drop_down", "labels", "currency". */
  type: string;
  options: ExternalFieldOption[];
  /** Currency code of money fields ("EUR"), null otherwise. */
  currency: string | null;
  /** Decimal places of number/money fields, when set. */
  precision: number | null;
  /** Raw value; null/undefined = empty. */
  value: unknown;
};

export type ExternalChecklist = { name: string; items: Array<{ name: string; done: boolean }> };

/** Provider-neutral task as the engine consumes it. Dates as Date or null. */
export type ExternalTask = {
  id: string;
  /** Human key in the other tool (custom id) or the id. */
  ref: string;
  url: string | null;
  title: string;
  description: string;
  status: ExternalStatus;
  /** 0 = none … 4 = urgent (inhouseticket scale). */
  priority: number;
  assignees: ExternalPerson[];
  /** Groups the task is assigned to (ClickUp `group_assignees`), without members; empty in CSV. */
  groupAssignees: ExternalGroup[];
  /** Who created the task (ClickUp `creator`); null when unknown (CSV). */
  creator: ExternalPerson | null;
  tags: string[];
  parentId: string | null;
  spaceId: string;
  listId: string | null;
  listName: string | null;
  /** Null for folderless lists. */
  folderName: string | null;
  /** Null for folderless lists and in sources without ids (CSV). */
  folderId: string | null;
  /** Custom fields of the task's list with their values (ADR 018); empty in sources without them (CSV). */
  customFields: ExternalField[];
  milestone: boolean;
  checklists: ExternalChecklist[];
  createdAt: Date | null;
  updatedAt: Date | null;
  doneAt: Date | null;
  startAt: Date | null;
  dueAt: Date | null;
};

/** A file on a task (ClickUp: `attachments` of GET /task/{id}). */
export type ExternalAttachment = { id: string; name: string; url: string; bytes: number | null; createdAt: Date | null; author: ExternalPerson | null };

export type ExternalComment = { id: string; body: string; author: ExternalPerson | null; createdAt: Date | null };

/** What to pull: whole spaces and/or single lists of one account. */
export type PullScope = { accountId: string; spaceIds: string[]; listIds: string[] };

/** One page of a pull. `query` and `page` together are the resume position. */
export type PullPage = { query: number; page: number; tasks: ExternalTask[]; last: boolean };

export type PullOptions = {
  /** Delta: only items changed after this instant. */
  since?: Date | null;
  /** Resume: first query (provider-defined sub-request) and page (0-based) to fetch. */
  startQuery?: number;
  startPage?: number;
};

export interface Connector {
  readonly id: ProviderId;
  readonly auth: "token" | "oauth";
  /** Checks the credentials and returns the accounts they reach. Throws ConnectorError. */
  testConnection(): Promise<AccountInfo>;
  /** `shallow`: top level only (names and statuses, one request) – what every sync run needs. */
  listContainers(accountId: string, options?: { shallow?: boolean }): Promise<ContainerNode[]>;
  listPeople(accountId: string): Promise<ExternalPerson[]>;
  /** Groups of people with their members (ADR 024); optional – without it groups come without members. */
  listGroups?(accountId: string): Promise<ExternalGroup[]>;
  /** Pages of tasks, in a stable order so a crashed run can resume at a page. */
  pull(scope: PullScope, options?: PullOptions): AsyncIterable<PullPage>;
  /** Comments of one task (second, lower-priority phase). */
  pullComments(taskId: string): AsyncIterable<ExternalComment>;
  /** Files of one task (detail phase, ADR 021); only downloadable files of the provider. */
  pullAttachments?(taskId: string): Promise<ExternalAttachment[]>;
  /** The bytes of one file from pullAttachments; throws ConnectorError when it is gone or too slow. */
  downloadAttachment?(file: ExternalAttachment): Promise<ReadableStream<Uint8Array>>;
  /**
   * Columns of the list view of a list or space (raw, provider shape; src/lib/view-columns.ts);
   * null when it has no list view. Throws ConnectorError (not_found when the container is gone).
   */
  listViewColumns?(kind: "space" | "list", id: string): Promise<unknown[] | null>;
  /** One task as it is now; null when the provider no longer has it (deleted, no access). */
  getTask?(taskId: string): Promise<ExternalTask | null>;
  /** Real-time events (optional): register, inspect and remove the provider webhook. */
  webhooks?: WebhookApi;
}

/** A registered webhook. `secret` signs every event; it is stored sealed, never shown. */
export type RegisteredWebhook = { id: string; secret: string };

export type WebhookHealth = { id: string; endpoint: string; status: string; failCount: number };

export interface WebhookApi {
  /** `spaceId` narrows the events to one space (only when the whole selection is one space). */
  create(accountId: string, endpoint: string, options?: { spaceId?: string }): Promise<RegisteredWebhook>;
  /** Webhooks of this token in the account, with the provider's health. */
  list(accountId: string): Promise<WebhookHealth[]>;
  /** Removing one that is already gone is no error. */
  remove(webhookId: string): Promise<void>;
}

/** A verified event, reduced to what the engine needs: which task, and what to do with it. */
export type WebhookEvent = { webhookId: string; taskId: string; kind: "task" | "deleted" | "comment" };

export type ConnectorErrorCode = "unauthorized" | "not_found" | "rate_limited" | "unavailable" | "bad_response";

/** Error of a provider call; the message never contains the token or response bodies. */
export class ConnectorError extends Error {
  constructor(
    readonly code: ConnectorErrorCode,
    readonly status?: number,
  ) {
    super(`connector_${code}${status ? `_${status}` : ""}`);
  }
}

export type ConnectorOptions = {
  token: string;
  /** Injected in tests; defaults to global fetch. */
  fetch?: typeof fetch;
  baseUrl?: string;
  requestsPerMinute?: number;
};
