'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { CopyButton } from '@/components/client-ui';
import { exampleCode } from '@/lib/checkout-api-example';
import type { Ask, AskGroup } from '@/lib/handoff';

const GROUPS: { id: AskGroup; name: string; what: string; sees: string }[] = [
  { id: 'customer', name: 'Dados do comprador', what: 'Nome, e-mail e celular', sees: 'Nome, e-mail e celular' },
  { id: 'document', name: 'CPF ou CNPJ', what: 'O documento de quem compra', sees: 'CPF ou CNPJ' },
  { id: 'address', name: 'Endereço de entrega', what: 'CEP, rua, número e cidade', sees: 'CEP e endereço' },
];

/** Quem pede cada dado: a Athenys no checkout, ou a loja, que envia junto com o pedido. O exemplo de código acompanha a escolha. */
export function CheckoutApiForm({ ask: saved, returnUrl: savedUrl, base, save, createKey }: {
  ask: Ask;
  returnUrl: string;
  base: string;
  save: (ask: Ask, returnUrl: string) => Promise<{ error: string | null }>;
  createKey: () => Promise<{ key: string } | { error: string }>;
}) {
  const [ask, setAsk] = useState(saved);
  const [url, setUrl] = useState(savedUrl);
  const [lang, setLang] = useState<'js' | 'php'>('js');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [secret, setSecret] = useState<{ key: string } | { error: string } | null>(null);
  const [creating, startKey] = useTransition();
  const dirty = url.trim() !== savedUrl || GROUPS.some((g) => ask[g.id] !== saved[g.id]);
  const code = exampleCode(lang, base, ask, url.trim());
  const sees = [...GROUPS.filter((g) => ask[g.id]).map((g) => g.sees), 'Pagamento por Pix'];

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setNote(null);
    start(async () => {
      const r = await save(ask, url);
      setNote(r.error ? { ok: false, text: r.error } : { ok: true, text: 'Salvo. Vale para os próximos checkouts.' });
    });
  }

  return (
    <div className="ca">
      <form onSubmit={submit}>
        <h2><i>1</i>Quem pede cada dado?</h2>
        <p className="muted">Marque o que a sua loja já pergunta antes de pagar. O checkout não pergunta de novo.</p>
        {GROUPS.map((g) => (
          <fieldset key={g.id}>
            <legend>{g.name}<small>{g.what}</small></legend>
            <div className="ca-pick">
              {([true, false] as const).map((v) => (
                <label key={String(v)} className={ask[g.id] === v ? 'on' : ''}>
                  <input type="radio" name={g.id} checked={ask[g.id] === v} onChange={() => { setAsk({ ...ask, [g.id]: v }); setNote(null); }} />
                  {v ? 'A Athenys pede' : 'Minha loja já pede'}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <label className="ca-url">
          Endereço para voltar à loja (opcional)
          <input type="url" value={url} maxLength={1000} placeholder="https://sualoja.com.br/obrigado" onChange={(e) => { setUrl(e.target.value); setNote(null); }} />
          <small className="muted">O botão &quot;Voltar para a loja&quot; aparece depois do pagamento.</small>
        </label>
        <div className="ca-save">
          <button type="submit" className="btn btn-primary" disabled={pending || !dirty}>{pending ? 'Salvando…' : 'Salvar'}</button>
          {note ? <span role="status" className={note.ok ? 'ca-ok' : 'ca-err'}>{note.text}</span> : null}
        </div>
        <h3>O que o comprador responde</h3>
        <ol className="ca-path">{sees.map((s) => <li key={s}>{s}</li>)}</ol>
        <p className="muted">
          {sees.length === 1 ? 'Ele cai direto no Pix, com os dados dele já na tela. CPF e celular aparecem com parte dos números escondida.' : 'Se a loja enviar algum desses dados, ele já vem preenchido.'}
          {ask.address ? ' Pedido sem entrega não pergunta o endereço.' : null}
        </p>
      </form>

      <section>
        <h2><i>2</i>Gere a chave da sua loja</h2>
        {secret && 'key' in secret ? (
          <div className="ca-key">
            <code>{secret.key}</code>
            <CopyButton text={secret.key} label="Copiar chave" className="btn btn-primary" />
            <p>Copie agora: ela não aparece de novo. Guarde no servidor do site com o nome <b>ATHENYS_KEY</b>, nunca no código que abre no navegador.</p>
          </div>
        ) : (
          <>
            <p className="muted">É ela que liga o site à sua conta. Se você já tem uma, pode usar a mesma.</p>
            <button type="button" className="ca-make" disabled={creating} onClick={() => startKey(async () => setSecret(await createKey()))}>{creating ? 'Gerando…' : 'Gerar chave'}</button>
            {secret ? <p className="ca-err" role="alert">{secret.error}</p> : null}
          </>
        )}

        <h2 className="ca-next"><i>3</i>Coloque o código no site</h2>
        <p className="muted">O exemplo já segue as suas escolhas. Troque os dados de exemplo pelos do pedido.</p>
        <div className="code-block">
          <div className="code-head">
            <span className="ca-tabs" role="group" aria-label="Linguagem do exemplo">
              {(['js', 'php'] as const).map((l) => <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>{l === 'js' ? 'Node.js' : 'PHP'}</button>)}
            </span>
            <CopyButton text={code} label="Copiar" />
          </div>
          <pre>{code}</pre>
        </div>
        <p className="muted">
          Todos os campos estão na <Link href="/dashboard/docs#create-checkout">documentação</Link>. Para trocar ou apagar uma chave, abra <Link href="/dashboard/api-keys">Athenys API</Link>.
        </p>
      </section>
    </div>
  );
}
