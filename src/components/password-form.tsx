import { changePasswordAction } from '@/app/actions/account';

/** Formulário de troca de senha. Serve a lojistas (area="merchant") e administradores (area="admin"). */
export function PasswordForm({ area }: { area: 'merchant' | 'admin' }) {
  return (
    <form action={changePasswordAction} className="stack">
      <input type="hidden" name="area" value={area} />
      <label>
        Senha atual
        <input name="current_password" type="password" required autoComplete="current-password" />
      </label>
      <label>
        Nova senha (mínimo 8 caracteres)
        <input name="new_password" type="password" required minLength={8} autoComplete="new-password" />
      </label>
      <label>
        Confirmar nova senha
        <input name="confirm_password" type="password" required minLength={8} autoComplete="new-password" />
      </label>
      <div>
        <button type="submit" className="btn-primary">Alterar senha</button>
      </div>
      <p className="small muted">Ao trocar, as outras sessões desta conta são encerradas.</p>
    </form>
  );
}
