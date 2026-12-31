'use client';

import { useState, useTransition } from 'react';
import { CopyButton } from '@/components/client-ui';

/** Chaves de uma loja. A nova aparece uma vez só; apagar pede confirmação, porque o site para na hora. */
export function StoreKeys({ keys, create, revoke }: {
  keys: { id: string; prefix: string; text: string }[];
  create: () => Promise<{ key: string } | { error: string }>;
  revoke: (id: string) => Promise<{ error: string | null }>;
}) {
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const make = () => start(async () => {
    const r = await create();
    if ('key' in r) setSecret(r.key);
    setError('error' in r ? r.error : null);
  });
  const drop = (id: string) => start(async () => {
    setError((await revoke(id)).error);
    setAsking(null);
    setSecret(null);
  });
  return (
    <>
      {secret ? (
        <div className="ca-key">
          <code>{secret}</code>
          <CopyButton text={secret} label="Copiar chave" className="btn btn-primary" />
          <p>Copie agora: ela não aparece de novo. Guarde no servidor do site com o nome <b>ATHENYS_KEY</b>, nunca no código que abre no navegador.</p>
        </div>
      ) : keys.length ? null : <p className="muted">É ela que diz de qual loja veio o pedido. Só cria e consulta cobranças desta loja: não vê saldo, saque nem as outras lojas.</p>}
      {keys.length ? (
        <ul className="st-keys">
          {keys.map((k) => (
            <li key={k.id}>
              <span><code>{k.prefix}…</code><small className="muted">{k.text}</small></span>
              {asking === k.id ? (
                <span className="row"><button type="button" className="btn-sm btn-danger" disabled={pending} onClick={() => drop(k.id)}>Apagar mesmo</button><button type="button" className="btn-sm btn-quiet" onClick={() => setAsking(null)}>Cancelar</button></span>
              ) : <button type="button" className="btn-sm" onClick={() => setAsking(k.id)}>Apagar</button>}
            </li>
          ))}
        </ul>
      ) : null}
      {secret ? null : <button type="button" className="ca-make" disabled={pending} onClick={make}>{pending ? 'Aguarde…' : keys.length ? 'Gerar outra chave' : 'Gerar chave'}</button>}
      {error ? <p className="ca-err" role="alert">{error}</p> : null}
    </>
  );
}
