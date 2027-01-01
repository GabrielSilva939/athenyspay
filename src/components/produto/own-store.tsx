'use client';

import Link from 'next/link';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { CopyButton } from '@/components/client-ui';
import { Seg } from '@/components/seg';
import { ASK_ALL, type Ask, type AskGroup } from '@/lib/handoff';
import { formCode, formTag, storeFields } from '@/lib/own-store-code';

const GROUPS: { id: AskGroup; name: string; fields: string[] }[] = [
  { id: 'customer', name: 'Nome, e-mail e celular', fields: ['Nome', 'E-mail', 'Celular'] },
  { id: 'document', name: 'CPF ou CNPJ', fields: ['CPF ou CNPJ'] },
  { id: 'address', name: 'Endereço de entrega', fields: ['Endereço'] },
];
const SITE_ASKS: Ask = { customer: false, document: false, address: false };
/** Comprador inventado, usado só no botão de teste. Nunca entra no código que o vendedor copia. */
const TEST_BUYER: Record<string, string> = { nome: 'Marina Duarte', email: 'marina@email.com', celular: '61999990000', cpf: '52998224725', cep: '70040010', rua: 'SBN Quadra 1', numero: '100', complemento: '', bairro: 'Asa Norte', cidade: 'Brasília', uf: 'DF' };
const isLight = (hex: string) => [1, 3, 5].reduce((s, i, k) => s + parseInt(hex.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0) > 140;
const Check = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg>;

/** Um passo por vez: o aberto mostra a pergunta, os outros só a resposta. */
function Step({ n, title, answer, at, go, children }: { n: number; title: string; answer: string; at: number; go: (n: number) => void; children: ReactNode }) {
  const open = n === at;
  return (
    <li className={open ? 'on' : n < at ? 'done' : ''}>
      <button type="button" className="ow-head" aria-expanded={open} aria-controls={`ow-${n}`} onClick={() => go(n)}>
        <i>{n < at ? <Check /> : n}</i>
        <span><b>{title}</b>{n < at ? <small>{answer}</small> : null}</span>
        {n < at ? <em>Alterar</em> : null}
      </button>
      <div id={`ow-${n}`} className={`fold${open ? '' : ' off'}`} inert={!open}><div><div className="ow-body">{children}</div></div></div>
    </li>
  );
}

/** Liga o checkout de um produto ao site da loja: ela pergunta, o checkout recebe. O código e o desenho acompanham as escolhas. */
export function OwnStore({ product, offers, accent, base }: {
  /** `variants` é o endereço da página de variações, quando o produto tem alguma. */
  product: { name: string; price: string; image: string | null; physical: boolean; variants: string | null };
  offers: { id: string; label: string }[];
  accent: string;
  base: string;
}) {
  const groups = GROUPS.filter((g) => g.id !== 'address' || product.physical);
  const [at, setAt] = useState(1);
  const [link, setLink] = useState(offers[0].id);
  const [ask, setAsk] = useState<Ask>(SITE_ASKS);
  const [has, setHas] = useState(true);
  const inSite = groups.filter((g) => !ask[g.id]);
  const inCheckout = groups.filter((g) => ask[g.id]);
  const site = inSite.length > 0;
  const sends: Ask = product.physical ? ask : { ...ask, address: true };
  const sent = storeFields(sends);
  const url = `${base}/${link}`;
  const code = site && has ? formTag(url) : formCode(url, sends);

  return (
    <div className="ow">
      <ol className="ow-steps">
        <Step n={1} at={at} go={setAt} title="Onde o cliente preenche os dados?" answer={!site ? 'No checkout da Athenys' : inCheckout.length ? 'Parte no seu site, parte no checkout' : 'No seu site'}>
          <div className="ow-pick">
            <label className={site ? 'on' : ''}>
              <input type="radio" name="ow-where" checked={site} onChange={() => setAsk(SITE_ASKS)} />
              <span><b>No meu site</b><small>O checkout abre com tudo pronto. Só falta pagar.</small></span>
            </label>
            <label className={site ? '' : 'on'}>
              <input type="radio" name="ow-where" checked={!site} onChange={() => setAsk(ASK_ALL)} />
              <span><b>No checkout da Athenys</b><small>O meu site só tem o botão de comprar.</small></span>
            </label>
          </div>
          <div className={`fold${site ? '' : ' off'}`} inert={!site}>
            <div>
              <p className="ow-ask">O que o seu site pergunta? Toque para tirar o que ele não pergunta.</p>
              <div className="ow-chips">
                {groups.map((g) => (
                  <button key={g.id} type="button" aria-pressed={!ask[g.id]} onClick={() => setAsk({ ...ask, [g.id]: !ask[g.id] })}><Check />{g.name}</button>
                ))}
              </div>
            </div>
          </div>
          <button type="button" className="btn-primary" onClick={() => setAt(2)}>Continuar</button>
        </Step>

        <Step n={2} at={at} go={setAt} title="Cole o código no seu site" answer={!site ? 'Botão de comprar' : has ? 'No formulário que já existe' : 'Formulário pronto'}>
          {offers.length > 1 ? (
            <label className="ow-offer">Qual oferta?
              <select value={link} onChange={(e) => setLink(e.target.value)}>{offers.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
            </label>
          ) : null}
          {site ? (
            <div className="ow-q">
              <span>O seu site já tem esse formulário?</span>
              <Seg role="group" aria-label="O seu site já tem esse formulário?">
                <button type="button" aria-pressed={has} onClick={() => setHas(true)}>Já tem</button>
                <button type="button" aria-pressed={!has} onClick={() => setHas(false)}>Ainda não</button>
              </Seg>
            </div>
          ) : null}
          <p>{!site ? 'Copie e cole onde fica o botão de comprar.' : has ? <>No código do site, ache a linha que começa com <code>&lt;form</code> e troque por esta:</> : 'Copie e cole na página em que o cliente compra. Ele segue o visual do seu site.'}</p>
          <div className="code-block">
            <div className="code-head"><span className="small muted">{!site ? 'Botão de comprar' : has ? 'Linha nova' : 'Formulário pronto'}</span><CopyButton text={code} label="Copiar" /></div>
            <pre><code>{code}</code></pre>
          </div>
          {site && has ? (
            <details>
              <summary>Algum dado não chegou no checkout?</summary>
              <p>O checkout entende os nomes de campo mais usados. Se um dado não chegar, use estes no <code>name</code> de cada campo:</p>
              <ul className="ow-names">{sent.map((f) => <li key={f.name}><span>{f.label}</span><code>{f.name}</code></li>)}</ul>
            </details>
          ) : null}
          {product.variants ? (
            <details>
              <summary>O cliente escolhe cor ou tamanho no site?</summary>
              <p>Cada escolha tem um final de endereço próprio. Copie em <Link href={product.variants}>Variações</Link> a parte que começa com <code>?</code> e cole {site ? <>depois de <code>/pedido</code></> : 'no fim do endereço'}.</p>
            </details>
          ) : null}
          <button type="button" className="btn-primary" onClick={() => setAt(3)}>Já colei</button>
        </Step>

        <Step n={3} at={at} go={setAt} title="Veja como o cliente chega" answer="">
          <p>{site ? 'Abre o checkout com um comprador inventado, como se ele tivesse vindo do seu site.' : 'Abre o checkout como o cliente vai ver.'} Só não gere o Pix: ele seria de verdade.</p>
          <form action={`/l/${link}${site ? '/pedido' : ''}`} method={site ? 'post' : 'get'} target="_blank">
            {sent.map((f) => <input key={f.name} type="hidden" name={f.name} value={TEST_BUYER[f.name]} />)}
            <button type="submit" className="btn-primary">Testar o checkout</button>
          </form>
          <p className="muted">Depois, entre no seu site e faça o caminho de um cliente. Não precisa salvar nada aqui{site ? ', e se faltar algum dado o checkout pergunta só o que faltou' : ''}.</p>
        </Step>
      </ol>

      <aside className="ow-see" style={{ '--c': accent, '--on': isLight(accent) ? '#0a0a0b' : '#fff' } as CSSProperties}>
        <h3>O que o cliente vê</h3>
        <div className="ow-flow">
          <figure>
            <figcaption>No seu site</figcaption>
            <div className="ow-screen">
              <span className="ow-bar"><i /><i /><i /></span>
              {product.image ? <img src={product.image} alt="" /> : null}
              <b>{product.name}</b>
              <ul>{groups.flatMap((g) => g.fields.map((f) => <li key={f} className={`fold${ask[g.id] ? ' off' : ''}`}><span>{f}</span></li>))}</ul>
              <em>Comprar</em>
            </div>
          </figure>
          <svg className="ow-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6" /></svg>
          <figure>
            <figcaption>No checkout</figcaption>
            <div className="ow-screen pay">
              <small>Resumo do seu pedido</small>
              {product.image ? <img src={product.image} alt="" /> : null}
              <b>{product.name}</b>
              <strong>{product.price}</strong>
              <div className={`fold${site ? '' : ' off'}`}><p><Check />{inCheckout.length ? 'Parte dos dados já veio' : 'Dados já preenchidos'}</p></div>
              <ul>{groups.flatMap((g) => g.fields.map((f) => <li key={f} className={`fold${ask[g.id] ? '' : ' off'}`}><span>{f}</span></li>))}</ul>
              <em>Gerar Pix</em>
            </div>
          </figure>
        </div>
      </aside>
    </div>
  );
}
