'use client';

import { useState } from 'react';

/** Formulário de criação de conta: escolha entre CPF (pessoa física) e CNPJ (pessoa jurídica), como nos gateways de referência. */
export function RegisterForm({ action }: { action: (fd: FormData) => void | Promise<void> }) {
  const [type, setType] = useState<'pf' | 'pj'>('pf');
  const isPJ = type === 'pj';
  return (
    <form action={action}>
      <input type="hidden" name="person_type" value={type} />
      <fieldset style={{ border: 0, padding: 0, margin: '0 0 14px' }}>
        <legend className="small muted" style={{ marginBottom: 8 }}>Tipo de conta</legend>
        <div className="form-row">
          <label className="check" style={{ cursor: 'pointer' }}>
            <input type="radio" name="person_type_choice" checked={type === 'pf'} onChange={() => setType('pf')} />
            CPF · Pessoa física
          </label>
          <label className="check" style={{ cursor: 'pointer' }}>
            <input type="radio" name="person_type_choice" checked={type === 'pj'} onChange={() => setType('pj')} />
            CNPJ · Pessoa jurídica
          </label>
        </div>
      </fieldset>

      <label>
        {isPJ ? 'CNPJ' : 'CPF'}
        <input
          name="document"
          required
          inputMode="numeric"
          autoComplete="off"
          placeholder={isPJ ? '00.000.000/0000-00' : '000.000.000-00'}
          key={type}
        />
      </label>

      {isPJ ? (
        <label>
          Razão social
          <input name="legal_name" required maxLength={120} placeholder="Empresa LTDA" />
        </label>
      ) : null}

      <label>
        Nome da loja (marca)
        <input name="name" required minLength={2} maxLength={80} placeholder="Minha Loja" />
      </label>

      <label>
        {isPJ ? 'Nome completo do representante legal' : 'Nome completo'}
        <input name="responsible_name" required minLength={5} maxLength={120} autoComplete="name" />
      </label>

      <div className="form-row">
        <label>
          E-mail
          <input name="email" type="email" required autoComplete="email" />
        </label>
        <label>
          Telefone
          <input name="phone" inputMode="tel" required placeholder="31 99999-0000" autoComplete="tel" />
        </label>
      </div>

      <div className="form-row">
        <label>
          Senha
          <input name="password" type="password" required minLength={8} autoComplete="new-password" />
        </label>
        <label>
          Confirmar senha
          <input name="password_confirm" type="password" required minLength={8} autoComplete="new-password" />
        </label>
      </div>

      <label className="check">
        <input name="terms" type="checkbox" required /> Li e aceito os termos de uso da plataforma.
      </label>
      <button className="btn-primary btn-block" type="submit">
        Criar conta
      </button>
    </form>
  );
}
