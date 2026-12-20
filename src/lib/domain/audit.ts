import { db } from '../db';
import { newId, nowIso } from '../util';

export interface AuditInput {
  merchantId?: string | null;
  actorType: 'merchant' | 'admin' | 'api' | 'public' | 'system';
  actorId?: string | null;
  action: string;
  target?: string | null;
  details?: Record<string, unknown>;
}

export async function audit(input: AuditInput): Promise<void> {
  await db().run(
    `INSERT INTO audit_logs (id, merchant_id, actor_type, actor_id, action, target, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId('aud'),
      input.merchantId ?? null,
      input.actorType,
      input.actorId ?? null,
      input.action,
      input.target ?? null,
      input.details ? JSON.stringify(input.details) : null,
      nowIso(),
    ],
  );
}
