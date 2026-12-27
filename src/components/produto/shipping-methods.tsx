'use client';

import { useState } from 'react';
import { PHYSICAL_LIMITS, type ShippingSetup } from '@/lib/physical';
import { UF_LIST } from '@/lib/uf';

const money = (c: number) => (c ? (c / 100).toFixed(2).replace('.', ',') : '');
type Row = { key: number; name: string; price: string; minDays: string; maxDays: string };

/** Opções de frete do produto. Vai no formulário de Entrega, em campos repetidos. */
export function ShippingMethods({ initial }: { initial: ShippingSetup }) {
  const [rows, setRows] = useState<Row[]>(() => initial.methods.map((m, key) => ({ key, name: m.name, price: money(m.cents), minDays: String(m.minDays ?? ''), maxDays: String(m.maxDays ?? '') })));
  return (
    <div className="sf">
      <h4>Opções de frete</h4>
      <p className="small muted">O comprador escolhe uma delas depois de informar o CEP. A primeira já vem marcada.</p>
      {rows.map((r, i) => (
        <div className="sf-row" key={r.key}>
          <label>Nome<input name="freteNome" required maxLength={40} defaultValue={r.name} placeholder="Entrega expressa" /></label>
          <label>Valor (R$)<input name="freteValor" inputMode="decimal" defaultValue={r.price} placeholder="Grátis" /></label>
          <label>Prazo em dias úteis<span className="sf-days"><input name="freteMin" inputMode="numeric" defaultValue={r.minDays} placeholder="3" aria-label="Prazo mínimo" /> a <input name="freteMax" inputMode="numeric" defaultValue={r.maxDays} placeholder="7" aria-label="Prazo máximo" /></span></label>
          <button type="button" className="ed-link" disabled={rows.length === 1} aria-label={`Tirar a opção de frete ${i + 1}`} onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))}>Tirar</button>
        </div>
      ))}
      {rows.length < PHYSICAL_LIMITS.methods ? <button type="button" className="btn btn-sm" onClick={() => setRows((l) => [...l, { key: Math.max(...l.map((x) => x.key)) + 1, name: '', price: '', minDays: '', maxDays: '' }])}>+ Adicionar opção de frete</button> : null}
      <label className="sf-free">Frete grátis a partir de (R$, opcional)<input name="freteGratis" inputMode="decimal" defaultValue={money(initial.freeFromCents ?? 0)} placeholder="199,00" /><span className="small muted">Passando deste valor em produtos, a opção de frete mais barata fica grátis. O checkout mostra quanto falta.</span></label>
      <h4>De onde o pedido sai</h4>
      <p className="small muted">É o começo da rota no mapa que o comprador vê quando o pagamento é aprovado. Em branco, vale a cidade do seu cadastro.</p>
      <div className="sf-from">
        <label>Cidade<input name="origemCidade" maxLength={60} defaultValue={initial.origin?.city} placeholder="São Paulo" /></label>
        <label>UF<select name="origemUf" defaultValue={initial.origin?.uf ?? ''}><option value="">UF</option>{UF_LIST.map((u) => <option key={u}>{u}</option>)}</select></label>
      </div>
    </div>
  );
}
