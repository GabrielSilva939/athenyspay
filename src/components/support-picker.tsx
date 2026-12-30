'use client';

import { useState } from 'react';
import { SubmitButton } from './client-ui';
import { SUPPORT_PHONES, SUPPORT_TOPICS, supportUrl, type SupportTopic } from '@/lib/support';

export function SupportPicker({ initial, store, email, action }: { initial: SupportTopic; store: string; email: string; action: (fd: FormData) => Promise<void> }) {
  const [id, setId] = useState<SupportTopic>(initial);
  const topic = SUPPORT_TOPICS.find((t) => t.id === id)!;
  const message = `Olá! Sou da loja ${store} (conta ${email}) e ${topic.text}`;

  return (
    <div className="sup">
      <fieldset className="sup-topics">
        <legend>Sobre o que você quer falar?</legend>
        {SUPPORT_TOPICS.map((t) => (
          <label key={t.id} className={t.id === id ? 'on' : ''}>
            <input type="radio" name="assunto" value={t.id} checked={t.id === id} onChange={() => setId(t.id)} />
            <i aria-hidden="true" />
            <span><b>{t.title}</b><small>{t.hint}</small></span>
          </label>
        ))}
      </fieldset>
      <section className="sup-talk" aria-label="Falar no WhatsApp">
        <h2>Falar no WhatsApp</h2>
        <p className="sup-msg" key={id}>{message}</p>
        {SUPPORT_PHONES.map((p, i) => (
          <a key={p.number} className="btn-primary" href={supportUrl(p.number, message)} target="_blank" rel="noopener noreferrer">
            <span>Atendimento {i + 1}</span><b>{p.label}</b>
          </a>
        ))}
        <form action={action} className="sup-write">
          <h2>Ou escreva por aqui</h2>
          <input type="hidden" name="topic" value={id} />
          <textarea name="body" required minLength={2} maxLength={2000} rows={3} placeholder="Conte o que aconteceu" aria-label="Mensagem para o suporte" />
          <SubmitButton className="btn-sm" pendingLabel="Enviando…">Enviar mensagem</SubmitButton>
        </form>
        <p className="small muted">
          {id === 'documentos' ? 'Envie os documentos só pela tela Minha conta. ' : ''}Nunca informe sua senha, código ou chave de API na conversa.
        </p>
      </section>
    </div>
  );
}
