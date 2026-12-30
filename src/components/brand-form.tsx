'use client';

import { useState, type ReactNode } from 'react';
import { inkOn } from '@/lib/checkout-layout';
import { ImagePicker } from './produto/image-picker';
import { StoreBrand } from './checkout/store-brand';

/** Marca da loja com a prévia do checkout ao lado: cor e logo mudam na hora, antes de salvar. */
export function BrandForm({ name, color, logo, action, children }: { name: string; color: string; logo: string | null; action: (fd: FormData) => void | Promise<void>; children?: ReactNode }) {
  const [accent, setAccent] = useState(color);
  const [image, setImage] = useState(logo);
  return (
    <div className="grid grid-2">
      <div className="card">
        <h2>Identidade visual</h2>
        <form action={action}>
          <div className="form-row">
            <label>
              Cor principal
              <span className="bf-color">
                <input name="brand_color" type="color" value={accent} onChange={(e) => setAccent(e.target.value)} />
                <code>{accent.toUpperCase()}</code>
              </span>
            </label>
            <label>
              Nome exibido no checkout
              <input value={name} disabled />
            </label>
          </div>
          <div className="brand-logo">
            <span className="small muted">Logo da loja (opcional)</span>
            <ImagePicker current={logo} allowRemove alt="Logo da loja" hint="PNG sem fundo fica melhor" ratio="5 / 2" keepAlpha onPreview={setImage} />
            <p className="small muted">Aparece no topo do checkout e, em produto físico, no caminhão da animação. Sem logo, o checkout mostra o nome da loja.</p>
          </div>
          <button className="btn-primary" type="submit">Salvar marca</button>
          {accent !== color || image !== logo ? <span className="bf-note" role="status">Falta salvar para valer no checkout</span> : null}
        </form>
      </div>

      <div className="card">
        <h2>Pré-visualização</h2>
        <div className="bf-preview">
          <StoreBrand name={name} logo={image} accent={accent} />
          <div className="amount-big" style={{ color: accent }}>R$ 100,00</div>
          <span className="bf-pay" style={{ background: accent, color: inkOn(accent) }}>Pagar com Pix</span>
        </div>
        {children}
      </div>
    </div>
  );
}
