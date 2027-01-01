'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { CopyButton } from '@/components/client-ui';
import { Seg } from '@/components/seg';

/** O mesmo exemplo em mais de uma linguagem. O código já vem colorido do servidor. */
export function CodeTabs({ items }: { items: { id: string; label: string; text: string; view: ReactNode }[] }) {
  const [at, setAt] = useState(items[0].id);
  const on = items.find((i) => i.id === at) ?? items[0];
  return (
    <div className="dc">
      <div className="dc-head">
        <Seg aria-label="Linguagem do exemplo" role="group">
          {items.map((i) => <button key={i.id} type="button" aria-pressed={i.id === on.id} onClick={() => setAt(i.id)}>{i.label}</button>)}
        </Seg>
        <CopyButton key={on.id} text={on.text} className="dc-copy" />
      </div>
      {on.view}
    </div>
  );
}

/** Desenho da abertura: a Athenys na lista de gateways de um checkout e, na outra opção, o Pix dentro da conversa de um bot. */
export function DocsScene({ qr }: { qr: string }) {
  const [bot, setBot] = useState(false);
  return (
    <div className="ds">
      <Seg aria-label="Onde a Athenys aparece" role="group">
        <button type="button" aria-pressed={!bot} onClick={() => setBot(false)}>No checkout</button>
        <button type="button" aria-pressed={bot} onClick={() => setBot(true)}>No bot</button>
      </Seg>
      <div className="ds-stage" key={bot ? 'bot' : 'checkout'} role="img" aria-label={bot
        ? 'Exemplo: o bot envia o QR Code do Pix na conversa e libera o acesso quando o pagamento cai.'
        : 'Exemplo: o vendedor escolhe a Athenys Pay na lista de gateways do checkout e cola a chave.'}>
        {bot ? (
          <div className="ds-chat" aria-hidden="true">
            <p className="ds-me">Quero o plano mensal</p>
            <div className="ds-bot">
              <span className="ds-qr" dangerouslySetInnerHTML={{ __html: qr }} />
              <span><b>Pix de R$ 49,90</b><small>Leia o QR Code ou copie o código</small><em>Copiar código Pix</em></span>
            </div>
            <p className="ds-bot ds-ok"><Check /> Pagamento aprovado. Seu acesso está liberado.</p>
          </div>
        ) : (
          <div className="ds-pick" aria-hidden="true">
            <b>Escolha o gateway</b>
            <div className="ds-row on"><i className="mark" /><span>Athenys Pay<small>Pix</small></span><Check /></div>
            <div className="ds-row"><i /><span><u /></span></div>
            <div className="ds-row"><i /><span><u /></span></div>
            <b>Chave secreta</b>
            <div className="ds-key"><code>sk_live_••••••••••••••••</code></div>
            <p className="ds-ok"><Check /> Athenys conectada</p>
          </div>
        )}
      </div>
    </div>
  );
}

const Check = () => <svg className="ds-check" viewBox="0 0 16 16" width="16" height="16"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** Índice que marca a parte na tela. Um endereço com #função abre a linha dela. */
export function DocsNav({ items }: { items: { id: string; title: string }[] }) {
  const [at, setAt] = useState(items[0]?.id);

  useEffect(() => {
    const open = () => {
      const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (!(el instanceof HTMLDetailsElement)) return;
      el.open = true;
      el.scrollIntoView();
    };
    open();
    addEventListener('hashchange', open);
    return () => removeEventListener('hashchange', open);
  }, []);

  useEffect(() => {
    const parts = items.map((i) => document.getElementById(i.id)).filter((e): e is HTMLElement => Boolean(e));
    let frame = 0;
    const read = () => {
      frame = 0;
      const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
      const on = end ? parts.at(-1) : parts.findLast((p) => p.getBoundingClientRect().top < 160);
      setAt((on ?? parts[0])?.id);
    };
    const later = () => { frame ||= requestAnimationFrame(read); };
    read();
    addEventListener('scroll', later, { passive: true });
    return () => { removeEventListener('scroll', later); cancelAnimationFrame(frame); };
  }, [items]);

  return (
    <nav className="dn" aria-label="Nesta página">
      {items.map((i) => <a key={i.id} href={`#${i.id}`} aria-current={i.id === at ? 'true' : undefined}>{i.title}</a>)}
    </nav>
  );
}
