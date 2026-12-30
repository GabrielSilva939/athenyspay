import { isPasswordOnly } from '@/lib/domain/hub';

/** Campo que confirma uma ação: o código do celular ou, para quem entra sem código, a senha. */
export async function HubConfirm({ userId, mini, optional, hint }: { userId: string; mini?: boolean; optional?: boolean; hint?: string }) {
  const password = await isPasswordOnly(userId);
  const label = password ? 'Sua senha' : 'Código do seu celular';
  const input = (
    <input name="code" type={password ? 'password' : 'text'} required={!optional} autoComplete={password ? 'current-password' : 'one-time-code'}
      maxLength={password ? 200 : 14} placeholder={hint ?? (mini ? label : undefined)} aria-label={mini ? label : undefined} className={mini ? 'hub-mini' : undefined} />
  );
  return mini ? input : <label>{label}{input}</label>;
}
