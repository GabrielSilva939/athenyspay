'use client';

import Link from 'next/link';
import { useState, type CSSProperties } from 'react';
import { CopyButton } from '@/components/client-ui';
import { Seg } from '@/components/seg';
import type { Ask, AskGroup } from '@/lib/handoff';
import { formCode, formTag, storeFields } from '@/lib/own-store-code';

const GROUPS: { id: AskGroup; name: string; what: string; sees: string[] }[] = [
  { id: 'customer', name: 'Dados do comprador', what: 'Nome, e-mail e celular', sees: ['Nome', 'E-mail', 'Celular'] },
  { id: 'document', name: 'CPF ou CNPJ', what: 'O documento de quem compra', sees: ['CPF ou CNPJ'] },
  { id: 'address', name: 'Endereço de entrega', what: 'CEP, rua, número e cidade', sees: ['CEP e endereço'] },
];
/** Comprador inventado, usado só no botão de teste. Nunca entra no código que o vendedor copia. */
const TEST_BUYER: Record<string, string> = { nome: 'Marina Duarte', email: 'marina@email.com', celular: '61999990000', cpf: '52998224725', cep: '70040010', rua: 'SBN Quadra 1', numero: '100', complemento: '', bairro: 'Asa Norte', cidade: 'Brasília', uf: 'DF' };
const isLight = (hex: string) => [1, 3, 5].reduce((s, i, k) => s + parseInt(hex.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0) > 140;

/** Liga o checkout de um produto ao site da loja: ela pergunta, o checkout recebe. O código e a prévia acompanham as escolhas. */
export function OwnStore({ product, offers, accent, base }: {
  product: { name: string; price: string; image: string | null; physical: boolean; variants: string | null };
  offers: { id: string; label: string }[];
  accent: string;
  base: string;
}) {
  const [link, setLink] = useState(offers[0].id);
  const [ask, setAsk] = useState<Ask>({ customer: false, document: false, address: !product.physical });
  const [has, setHas] = useState(true);
  const groups = GROUPS.filter((g) => g.id !== 'address' || product.physical);
  const url = `${base}/${link}`;
  const sent = storeFields(product.physical ? ask : { ...ask, address: true });
  const asked = groups.filter((g) => ask[g.id]);
  const code = has && sent.length ? formTag(url) : formCode(url, product.physical ? ask : { ...ask, address: true });

  return (
    <div className="ca ol">
      <section>
        {offers.length > 1 ? (
          <label className="ol-offer">Oferta
            <select value={link} onChange={(e) => setLink(e.target.value)}>{offers.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
          </label>
        ) : null}
        <h2><i>1</i>Quem pede cada dado</h2>
        <p className="muted">Marque o que o seu site já pergunta antes de pagar.</p>
        {groups.map((g) => (
          <fieldset key={g.id}>
            <legend>{g.name}<small>{g.what}</small></legend>
            <Seg className="ca-pick">
              {([[true, 'A Athenys pede'], [false, 'A loja já pede']] as const).map(([v, label]) => (
                <label key={label} className={ask[g.id] === v ? 'on' : ''}>
                  <input type="radio" name={`ol-${g.id}`} checked={ask[g.id] === v} onChange={() => setAsk({ ...ask, [g.id]: v })} />
                  {label}
                </label>
              ))}
            </Seg>
          </fieldset>
        ))}

        <h2 className="ca-next"><i>2</i>Coloque no seu site</h2>
        {sent.length ? (
          <>
            <Seg className="ol-tabs" role="group" aria-label="Como está o seu site">
              <button type="button" aria-pressed={has} onClick={() => setHas(true)}>Já tenho o formulário</button>
              <button type="button" aria-pressed={!has} onClick={() => setHas(false)}>Quero o formulário pronto</button>
            </Seg>
            <p className="muted ol-hint">{has ? 'Troque a primeira linha do formulário do seu site por esta.' : 'Cole na página em que o cliente compra. O visual segue o do seu site.'}</p>
          </>
        ) : <p className="muted ol-hint">A Athenys pede tudo. O seu site só precisa do botão de compra.</p>}
        <div className="code-block">
          <div className="code-head"><span className="small muted">HTML</span><CopyButton text={code} label="Copiar" /></div>
          <pre><code>{code}</code></pre>
        </div>
        {has && sent.length ? (
          <>
            <p className="muted">Confira se cada campo do formulário tem o nome da direita, em <code>name</code>:</p>
            <ul className="ol-names">{sent.map((f) => <li key={f.name}><span>{f.label}</span><code>{f.name}</code></li>)}</ul>
          </>
        ) : null}
        {product.variants ? <p className="muted ol-hint">O cliente escolhe cor, tamanho ou quantidade no seu site? Pegue o final do endereço em <Link href={product.variants}>Variações</Link> e coloque depois de <code>/pedido</code>.</p> : null}
      </section>

      <section>
        <div className="st-view" data-mode="checkout" style={{ '--c': accent, '--on': isLight(accent) ? '#0a0a0b' : '#fff' } as CSSProperties}>
          <div className="st-slide" role="img" aria-label="Como fica o checkout">
            <div className="st-side">{product.image ? <img src={product.image} alt="" /> : null}<small>Resumo do seu pedido</small><b>{product.name}</b><span>{product.price}</span></div>
            <div className="st-main">
              <b key={asked.length ? 'ask' : 'ready'} className="sw-up">{asked.length ? 'O comprador preenche' : 'Tudo pronto. Falta o Pix.'}</b>
              <div className={`fold${asked.length ? ' off' : ''}`}><p>Os dados que vieram do seu site já aparecem, com parte dos números escondida.</p></div>
              <ul>{groups.flatMap((g) => g.sees.map((f) => <li key={f} className={`fold${ask[g.id] ? '' : ' off'}`}><span>{f}</span></li>))}</ul>
              <em>Gerar Pix</em>
            </div>
          </div>
        </div>

        <h2 className="ca-next"><i>3</i>Teste antes</h2>
        <p className="muted">Abre o seu checkout como se um cliente tivesse vindo do site, com um comprador inventado.</p>
        <form className="ca-save" action={`/l/${link}${sent.length ? '/pedido' : ''}`} method={sent.length ? 'post' : 'get'} target="_blank">
          {sent.map((f) => <input key={f.name} type="hidden" name={f.name} value={TEST_BUYER[f.name]} />)}
          <button type="submit" className="btn-primary">Testar o checkout</button>
          <span className="muted">Só não gere o Pix: ele seria de verdade.</span>
        </form>
        <p className="muted ol-hint">Se o site esquecer de enviar algum dado, a venda não se perde: o checkout pergunta só o que faltou.</p>
      </section>
    </div>
  );
}
