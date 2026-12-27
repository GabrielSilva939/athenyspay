'use client';

import { useState } from 'react';

import type { Delivery } from '@/lib/domain/product-shell';

/** Canais de entrega, na ordem em que aparecem no cadastro e na página Entrega. */
export const DELIVERY_CHOICES: [Delivery, string, string][] = [
  ['members', 'Área de membros Athenys', 'Suas aulas e materiais aqui, com login do aluno'],
  ['email', 'Acesso por e-mail', 'Enviamos o seu link para o comprador'],
  ['external', 'Área de membros externa', 'Seu curso em outra plataforma'],
  ['physical', 'Produto físico', 'Enviado pelo correio ou transportadora'],
];

/** O que a Athenys faz em cada canal depois que o Pix é pago. */
export function DeliveryNote({ delivery }: { delivery: Delivery }) {
  if (delivery === 'physical') return null;
  return (
    <p className="small muted">
      {delivery === 'members'
        ? 'Quando o Pix é pago, a Athenys cria o acesso do aluno e manda o link de entrada para o e-mail dele. Você monta as aulas em Área de membros, no menu do produto.'
        : 'Quando o Pix é pago, a Athenys manda este link direto para o e-mail do comprador. O botão de acesso também aparece na tela do pedido.'}
    </p>
  );
}

export function DeliveryFields(props: {
  delivery: Delivery;
  accessUrl: string;
  accessNote: string;
  shipping: string;
  stock: string;
  sku: string;
  weight: string;
}) {
  const [d, setD] = useState<Delivery>(props.delivery);
  return (
    <>
      <div className="choice-grid">
        {DELIVERY_CHOICES.map(([v, t, s]) => (
          <label key={v} className={`choice${d === v ? ' on' : ''}`}>
            <input type="radio" name="delivery" value={v} checked={d === v} onChange={() => setD(v)} />
            <strong>{t}</strong>
            <small>{s}</small>
          </label>
        ))}
      </div>
      {d === 'physical' ? (
        <div style={{ marginTop: 16 }}>
          <div className="form-row">
            <label>Frete fixo (R$, vazio = grátis)<input name="shipping" inputMode="decimal" defaultValue={props.shipping} placeholder="19,90" /></label>
            <label>Estoque (vazio = ilimitado)<input name="stock" inputMode="numeric" defaultValue={props.stock} placeholder="100" /></label>
          </div>
          <div className="form-row">
            <label>SKU (opcional)<input name="sku" maxLength={40} defaultValue={props.sku} /></label>
            <label>Peso em gramas (opcional)<input name="weight" inputMode="numeric" defaultValue={props.weight} /></label>
          </div>
          <p className="small muted">O checkout pede o endereço de entrega e soma o frete. Os pedidos pagos aparecem em Produtos → Pedidos para enviar.</p>
        </div>
      ) : d === 'members' ? (
        <div style={{ marginTop: 16 }}><DeliveryNote delivery={d} /></div>
      ) : (
        <div style={{ marginTop: 16 }}>
          <label>Link de acesso<input name="accessUrl" type="url" required maxLength={500} defaultValue={props.accessUrl} placeholder="https://membros.seusite.com" /></label>
          <label>Instruções de acesso (opcional)<input name="accessNote" maxLength={400} defaultValue={props.accessNote} placeholder="Use o e-mail da compra para entrar." /></label>
          <DeliveryNote delivery={d} />
        </div>
      )}
    </>
  );
}
