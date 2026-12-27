'use client';

import { useState } from 'react';
import type { ShippingSetup } from '@/lib/physical';
import { ShippingMethods } from './shipping-methods';
import type { Delivery } from '@/lib/domain/product-shell';

/** Canais de entrega, na ordem em que aparecem no cadastro e na página Entrega. */
const CHOICES: { id: Delivery; title: string; text: string; tag: string }[] = [
  { id: 'members', title: 'Área de membros Athenys', text: 'Suas aulas e materiais aqui, com login do aluno', tag: 'Acesso automático' },
  { id: 'email', title: 'Acesso por e-mail', text: 'Enviamos o seu link para o comprador', tag: 'Acesso automático' },
  { id: 'external', title: 'Área de membros externa', text: 'Seu curso em outra plataforma', tag: 'Acesso automático' },
  { id: 'physical', title: 'Produto físico', text: 'Enviado pelo correio ou transportadora', tag: 'Você envia' },
];

/** O que acontece em cada canal depois que o Pix é pago. */
const AFTER_PAID: Record<Delivery, string> = {
  members: 'A Athenys cria o acesso do aluno e manda o link de entrada para o e-mail dele. Você monta as aulas em Área de membros, no menu do produto.',
  email: 'A Athenys manda o seu link direto para o e-mail do comprador. O botão de acesso também aparece na tela do pedido.',
  external: 'A Athenys manda o seu link direto para o e-mail do comprador. O botão de acesso também aparece na tela do pedido.',
  physical: 'O pedido aparece em Produtos → Pedidos para enviar, com o endereço que o comprador informou no checkout.',
};

/** Escolha do canal de entrega: um cartão ilustrado por canal e, embaixo, o que acontece depois do Pix. */
export function DeliveryPicker({ value, onChange }: { value: Delivery; onChange: (d: Delivery) => void }) {
  return (
    <div className="dv-wrap">
      <div className="dv" role="radiogroup" aria-label="Canal de entrega">
        {CHOICES.map((c) => (
          <label key={c.id} className={`dv-card${value === c.id ? ' on' : ''}`}>
            <input type="radio" name="delivery" value={c.id} checked={value === c.id} onChange={() => onChange(c.id)} />
            <span className="dv-art"><img src={`/img/entrega/${c.id}.webp`} alt="" width={600} height={450} /></span>
            <span className="dv-text">
              <strong>{c.title}</strong>
              <small>{c.text}</small>
              <em>{c.tag}</em>
            </span>
            <i className="dv-check" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M3.5 8.4l3 3 6-6.6" /></svg></i>
          </label>
        ))}
      </div>
      <p className="dv-after" aria-live="polite"><strong>Quando o Pix é pago</strong><span>{AFTER_PAID[value]}</span></p>
    </div>
  );
}

export function DeliveryFields(props: {
  delivery: Delivery;
  accessUrl: string;
  accessNote: string;
  shipping: ShippingSetup;
  stock: string;
  sku: string;
  weight: string;
}) {
  const [d, setD] = useState<Delivery>(props.delivery);
  return (
    <>
      <DeliveryPicker value={d} onChange={setD} />
      {d === 'physical' ? (
        <div style={{ marginTop: 16 }}>
          <ShippingMethods initial={props.shipping} />
          <div className="form-row sf-extra">
            <label>Estoque total (vazio = ilimitado)<input name="stock" inputMode="numeric" defaultValue={props.stock} placeholder="100" /></label>
            <label>SKU (opcional)<input name="sku" maxLength={40} defaultValue={props.sku} /></label>
            <label>Peso em gramas (opcional)<input name="weight" inputMode="numeric" defaultValue={props.weight} /></label>
          </div>
          <p className="small muted">O estoque por cor ou tamanho fica em Variações, no menu do produto.</p>
        </div>
      ) : d === 'members' ? null : (
        <div style={{ marginTop: 16 }}>
          <label>Link de acesso<input name="accessUrl" type="url" required maxLength={500} defaultValue={props.accessUrl} placeholder="https://membros.seusite.com" /></label>
          <label>Instruções de acesso (opcional)<input name="accessNote" maxLength={400} defaultValue={props.accessNote} placeholder="Use o e-mail da compra para entrar." /></label>
        </div>
      )}
    </>
  );
}
