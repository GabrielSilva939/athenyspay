'use client';

import { useState } from 'react';

export function DemoPopup() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="demo-title"
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'grid', placeItems: 'center', zIndex: 1000, padding: 16 }}>
      <div style={{ background: 'var(--panel, #141414)', color: 'var(--text, #f7f7f7)', border: '1px solid var(--orange, #ff7a00)', borderRadius: 14, maxWidth: 440, width: '100%', padding: 24 }}>
        <h2 id="demo-title" style={{ marginTop: 0 }}>Conta de demonstração</h2>
        <p>
          <b>Os dados desta conta são fictícios</b>, incluindo saldo, pedidos e clientes. Eles são apenas ilustrativos.
        </p>
        <p>A Athenys Pay será lançada ao público em breve.</p>
        <button type="button" className="btn-primary" onClick={() => setOpen(false)} style={{ width: '100%', marginTop: 8 }}>
          Entendi
        </button>
      </div>
    </div>
  );
}
