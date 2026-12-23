import type { UserSyncDO } from './do/userSyncDO.ts';
import type { ProjectScopeDO } from './do/projectScopeDO.ts';

export type JsonPrimitive = string | number | boolean | null;
// Bounded non-recursive JSON type to satisfy Cloudflare Workers RPC Serializable type checks without TS2589 recursion.
export type JsonValue = JsonPrimitive | JsonPrimitive[] | { [key: string]: JsonPrimitive | JsonPrimitive[] | { [k: string]: JsonPrimitive } };
export type JsonObject = { [key: string]: JsonValue };

export type ProjectRole = 'owner' | 'admin' | 'editor' | 'viewer';
export type WorkspaceRole = 'owner' | 'admin' | 'member';

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  BLOBS: R2Bucket;
  CF_ACCESS_TEAM_DOMAIN: string;
  CF_ACCESS_AUD: string;
  ACCESS_ALLOWED_EMAILS?: string;
  AGENT_CLIENT_IDS?: string;
  SOURCE_URL?: string;
  KILL_SWITCH?: string;
  MAX_ATTACHMENT_BYTES?: string;
  ATTACHMENT_QUOTA_BYTES?: string;
  MAX_OPS_PER_USER?: string;
  VERSION?: WorkerVersionMetadata;
  OBSERVATION_URL?: string;
  OBSERVATION_CLIENT_ID?: string;
  OBSERVATION_CLIENT_SECRET?: string;
  YONABE_URL?: string;
}

export interface WorkerExports {
  UserSyncDO: DurableObjectNamespace<UserSyncDO>;
  ProjectScopeDO: DurableObjectNamespace<ProjectScopeDO>;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'member';
  status?: string;
  createdAt: number;
}

export interface WireOp {
  id: string;
  entity: string;
  entityId: string;
  field: string;
  value: JsonValue;
  ts: number;
  device: string;
  seq?: number;
  actor?: string;
}

export interface StoredOp {
  seq: number;
  op_id: string;
  user_id: string;
  entity: string;
  entity_id: string;
  field: string;
  value_json: string;
  ts: number;
  device: string;
  received_at: number;
}

export interface Rejection {
  id: string;
  reason: string;
  serverTime?: number;
}

export interface PurgedEntity {
  entity: string;
  id: string;
}

export interface WorkspacePerson {
  userId: string;
  name: string;
  role: WorkspaceRole;
  kind?: string;
}

export interface WorkspaceGroup {
  id: string;
  name: string;
  members: string[];
}

export interface WorkspaceView {
  id: string;
  name: string;
  icon: string;
  color: string;
  default: boolean;
  role: WorkspaceRole;
  ownerId: string;
  features: Record<string, boolean>;
  members: WorkspacePerson[];
  groups: WorkspaceGroup[];
}

export interface MembershipMember {
  userId: string;
  name: string;
  email?: string;
  role: ProjectRole;
  via: Array<{ id: string; name: string }>;
}

export interface MembershipGrant {
  kind: 'group';
  groupId: string;
  name: string;
  role: ProjectRole;
}

export interface MembershipView {
  projectId: string;
  role: ProjectRole;
  ownerId: string;
  members: MembershipMember[];
  grants: MembershipGrant[];
}
