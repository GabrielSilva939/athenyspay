import { db } from '../db';
import { addMinutes } from '../util';
import { audit } from './audit';
import { notifyAdmins } from './push';

/** Registra e avisa a equipe no máximo uma vez por hora para o mesmo alvo. Nunca atrapalha o que estava sendo feito. */
export async function alertOnce(action: string, target: string, details: Record<string, unknown>, push: { title: string; body: string }): Promise<void> {
  try {
    if (await db().first('SELECT id FROM audit_logs WHERE action = ? AND target = ? AND created_at > ? LIMIT 1', [action, target, addMinutes(-60)])) return;
    console.error(`${push.title}:`, target, JSON.stringify(details));
    await audit({ merchantId: null, actorType: 'system', action, target, details });
    await notifyAdmins({ ...push, url: '/login/hub/auditoria?ver=tudo', tag: `${action}:${target}` });
  } catch (err) {
    console.error('Alerta não registrado', err instanceof Error ? err.message : '');
  }
}
