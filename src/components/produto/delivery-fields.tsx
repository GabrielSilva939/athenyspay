'use client';

import { useState } from 'react';

type Delivery = 'email' | 'external' | 'physical';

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
      <div className="choice-grid three">
        {([
          ['email', 'Acesso por e-mail', 'Link de acesso liberado ao comprador'],
          ['external', 'Área de membros externa', 'Seu curso em outra plataforma'],
          ['physical', 'Produto físico', 'Enviado pelo correio ou transportadora'],
        ] as const).map(([v, t, s]) => (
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
      ) : (
        <div style={{ marginTop: 16 }}>
          <label>Link de acesso{d === 'external' ? '' : ' (opcional)'}<input name="accessUrl" type="url" required={d === 'external'} maxLength={500} defaultValue={props.accessUrl} placeholder="https://membros.seusite.com" /></label>
          <label>Instruções de acesso (opcional)<input name="accessNote" maxLength={400} defaultValue={props.accessNote} placeholder="Use o e-mail da compra para entrar." /></label>
          <p className="small muted">Depois que o Pix é confirmado, o comprador vê o botão de acesso na tela do pedido.</p>
        </div>
      )}
    </>
  );
}
