'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { CountedTextarea, ImagePicker } from './image-picker';

const STEPS = ['Informações de produto', 'Modelo de pagamento', 'Configurações'] as const;

/** Adicionar produto em 3 passos. Um só formulário: os passos só mostram e escondem as partes. */
export function ProductWizard({
  action,
  categories,
  supportEmail,
  disabled,
}: {
  action: (fd: FormData) => void | Promise<void>;
  categories: readonly string[];
  supportEmail: string;
  disabled?: boolean;
}) {
  const [step, setStep] = useState(0);
  const [delivery, setDelivery] = useState<'email' | 'external' | 'physical'>('email');
  const [sending, setSending] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  // Antes de avançar, confere só os campos do passo atual.
  function next() {
    const section = form.current?.querySelector<HTMLElement>(`[data-step="${step}"]`);
    const fields = section ? Array.from(section.querySelectorAll<HTMLInputElement>('input, textarea, select')) : [];
    for (const f of fields) {
      if (!f.checkValidity()) {
        f.reportValidity();
        return;
      }
    }
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <form ref={form} action={action} onSubmit={(e) => {
        // Enter num campo dos primeiros passos avança em vez de criar o produto.
        if (step < STEPS.length - 1) {
          e.preventDefault();
          next();
          return;
        }
        setSending(true);
      }} className="wiz">
      <div className="wiz-head">
        <h1>Adicionar produto</h1>
        <ol className="wiz-steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? 'on' : i < step ? 'done' : undefined}>
              <span>{i < step ? '✓' : i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
      </div>

      <section data-step="0" hidden={step !== 0} className="wiz-grid">
        <div className="wiz-panel">
          <h2>Informações de produto</h2>
          <p className="small muted">A aprovação do produto é na hora: você cadastra e já pode começar a vender.</p>
          <label>Nome do produto<input name="name" required minLength={2} maxLength={100} placeholder="Ex.: Mentoria Athenys Black" /></label>
          <label>
            Nome interno (opcional)
            <input name="internalName" maxLength={100} />
            <span className="small muted" style={{ display: 'block', marginTop: 4 }}>Só você vê. Aparece na sua lista de produtos no lugar do nome. O comprador continua vendo o nome do produto.</span>
          </label>
          <label>Descrição<CountedTextarea name="description" max={100} placeholder="O que o comprador recebe" /></label>
          <label>
            Categoria
            <select name="category" defaultValue="">
              <option value="">Selecione</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <div className="small muted" style={{ marginBottom: 8 }}>Onde está o seu público?</div>
          <div className="choice-grid">
            <label className="choice on"><input type="radio" name="audience" value="br" defaultChecked /><strong>Brasil</strong><small>Compradores no Brasil, em real</small></label>
            <div className="choice off" aria-disabled="true"><strong>Internacional</strong><small>Em breve</small></div>
          </div>
        </div>
        <div className="wiz-panel">
          <h2>Imagem do produto</h2>
          <p className="small muted">Aparece no checkout e na lista de produtos.</p>
          <ImagePicker />
        </div>
      </section>

      <section data-step="1" hidden={step !== 1} className="wiz-panel">
        <h2>Como você vai cobrar?</h2>
        <div className="choice-grid">
          <label className="choice on"><input type="radio" name="model" value="single" defaultChecked /><strong>Pagamento único</strong><small>Cobra uma vez, à vista no Pix</small></label>
          <div className="choice off" aria-disabled="true"><strong>Assinatura</strong><small>Em breve</small></div>
        </div>
        <div className="form-row" style={{ marginTop: 16 }}>
          <label>Valor à vista (R$)<input name="price" required inputMode="decimal" pattern="[0-9.,]+" placeholder="197,00" /></label>
          <label>Período de acesso<select name="access" defaultValue="vitalicio"><option value="vitalicio">Vitalício</option></select></label>
        </div>
        <h3 className="wiz-sub">Métodos de pagamento</h3>
        <ul className="method-list">
          <li className="on"><span className="m-ord">1</span><div><strong>Pix</strong><small>Padrão · já vem selecionado no checkout</small></div><span className="badge badge-success">Ligado</span></li>
          <li><span className="m-ord">2</span><div><strong>Cartão de crédito</strong><small>Parcelado em até 12x</small></div><span className="badge">Em breve</span></li>
          <li><span className="m-ord">3</span><div><strong>Boleto</strong><small>Compensação em até 2 dias úteis</small></div><span className="badge">Em breve</span></li>
        </ul>
      </section>

      <section data-step="2" hidden={step !== 2} className="wiz-panel">
        <h2>Configurações</h2>
        <h3 className="wiz-sub">Canal de entrega</h3>
        <div className="choice-grid three">
          {([
            ['email', 'Acesso por e-mail', 'Link de acesso liberado ao comprador'],
            ['external', 'Área de membros externa', 'Seu curso em outra plataforma'],
            ['physical', 'Produto físico', 'Enviado pelo correio ou transportadora'],
          ] as const).map(([v, t, d]) => (
            <label key={v} className={`choice${delivery === v ? ' on' : ''}`}>
              <input type="radio" name="delivery" value={v} checked={delivery === v} onChange={() => setDelivery(v)} />
              <strong>{t}</strong>
              <small>{d}</small>
            </label>
          ))}
        </div>
        {delivery === 'physical' ? (
          <div className="form-row" style={{ marginTop: 16 }}>
            <label>Frete fixo (R$, vazio = grátis)<input name="shipping" inputMode="decimal" placeholder="19,90" /></label>
            <label>Estoque (vazio = ilimitado)<input name="stock" inputMode="numeric" pattern="[0-9]*" placeholder="100" /></label>
          </div>
        ) : (
          <label style={{ marginTop: 16 }}>
            Link de acesso {delivery === 'external' ? '' : '(opcional)'}
            <input name="accessUrl" type="url" required={delivery === 'external'} maxLength={500} placeholder="https://membros.seusite.com" />
          </label>
        )}
        <div className="form-row">
          <label>
            Garantia
            <select name="guaranteeDays" defaultValue="7">
              <option value="0">Sem garantia</option>
              <option value="7">7 dias</option>
              <option value="14">14 dias</option>
              <option value="21">21 dias</option>
              <option value="30">30 dias</option>
            </select>
          </label>
          <label>E-mail de suporte<input name="supportEmail" type="email" defaultValue={supportEmail} placeholder="suporte@seusite.com" /></label>
        </div>
      </section>

      <div className="wiz-foot">
        {step === 0 ? <Link key="cancel" href="/dashboard/produtos" className="btn">Cancelar</Link> : <button key="back" type="button" className="btn" onClick={() => setStep((s) => s - 1)}>Voltar</button>}
        {step < STEPS.length - 1 ? (
          <button key="next" type="button" className="btn-primary" onClick={next}>Avançar</button>
        ) : (
          <button key="submit" type="submit" className="btn-primary" disabled={disabled || sending}>{sending ? 'Criando…' : 'Criar produto'}</button>
        )}
      </div>
    </form>
  );
}
