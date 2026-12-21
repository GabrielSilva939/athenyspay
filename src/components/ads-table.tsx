'use client';

import Link from 'next/link';
import { useState } from 'react';
const formatBRL = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export type AdsRow = {
  key: string;
  metaId: string | null;
  name: string;
  status: string | null;
  effectiveStatus: string | null;
  dailyBudgetCents: number | null;
  lifetimeBudgetCents: number | null;
  sales: number;
  pending: number;
  netCents: number;
  ic: number;
  spendCents: number;
  impressions: number;
  clicks: number;
  taxCents: number;
  profitCents: number;
};

type Level = 'campaign' | 'adset' | 'ad';

const money = (c: number) => formatBRL(c);
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
const pct = (v: number | null) => (v === null ? 'N/A' : `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const div = (a: number, b: number) => (b > 0 ? money(Math.round(a / b)) : 'N/A');

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'Ativo',
  PAUSED: 'Pausado',
  CAMPAIGN_PAUSED: 'Campanha pausada',
  ADSET_PAUSED: 'Conjunto pausado',
  ARCHIVED: 'Arquivado',
  DELETED: 'Excluído',
  IN_PROCESS: 'Em análise',
  WITH_ISSUES: 'Com problemas',
  DISAPPROVED: 'Reprovado',
  PENDING_REVIEW: 'Em análise',
};

/** Tabela de campanhas, conjuntos e anúncios no formato da UTMify, com seleção para descer de nível. */
export function AdsTable(props: {
  level: Level;
  rows: AdsRow[];
  total: AdsRow;
  nextHref: string | null;
  nextLabel: string;
  selected: string[];
  canManage: boolean;
  statusAction: (fd: FormData) => Promise<void>;
  budgetAction: (fd: FormData) => Promise<void>;
  back: string;
}) {
  const [sel, setSel] = useState<string[]>(props.selected.filter((s) => props.rows.some((r) => r.key === s)));
  const [editing, setEditing] = useState<string | null>(null);
  const toggle = (k: string) => setSel((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  const all = props.rows.length > 0 && sel.length === props.rows.length;
  const hasBudget = props.level !== 'ad';
  const label = props.level === 'campaign' ? 'Campanha' : props.level === 'adset' ? 'Conjunto' : 'Anúncio';

  const cells = (r: AdsRow) => {
    const roas = ratio(r.netCents, r.spendCents);
    return [
      <td key="v" className="right">{r.sales}</td>,
      <td key="cpa" className="right">{r.sales ? div(r.spendCents, r.sales) : 'N/A'}</td>,
      <td key="g" className="right">{money(r.spendCents)}</td>,
      <td key="ic" className="right">{r.ic}</td>,
      <td key="l" className={`right ${r.profitCents > 0 ? 'ads-pos' : r.profitCents < 0 ? 'ads-neg' : ''}`}>{money(r.profitCents)}</td>,
      <td key="cpi" className="right">{div(r.spendCents, r.ic)}</td>,
      <td key="roas" className="right">{roas === null ? 'N/A' : roas.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}</td>,
      <td key="f" className="right">{money(r.netCents)}</td>,
      <td key="m" className="right">{pct(ratio(r.profitCents, r.netCents))}</td>,
      <td key="roi" className="right">{pct(ratio(r.profitCents, r.spendCents))}</td>,
      <td key="pend" className="right">{r.pending}</td>,
      <td key="imp" className="right">{money(r.taxCents)}</td>,
      <td key="i" className="right">{r.impressions.toLocaleString('pt-BR')}</td>,
      <td key="c" className="right">{r.clicks.toLocaleString('pt-BR')}</td>,
      <td key="ctr" className="right">{pct(ratio(r.clicks, r.impressions))}</td>,
      <td key="cpm" className="right">{r.impressions ? money(Math.round((r.spendCents / r.impressions) * 1000)) : 'N/A'}</td>,
      <td key="cpc" className="right">{div(r.spendCents, r.clicks)}</td>,
    ];
  };

  const next = props.nextHref && sel.length ? `${props.nextHref}&sel=${encodeURIComponent(sel.join(','))}` : props.nextHref;

  return (
    <>
      <div className="ads-selbar">
        {sel.length ? (
          <span className="ads-chip">
            {sel.length} selecionado{sel.length > 1 ? 's' : ''}
            <button type="button" aria-label="Limpar seleção" onClick={() => setSel([])}>×</button>
          </span>
        ) : null}
        {next ? (
          <Link className="btn-sm" href={next}>
            {props.nextLabel}
            {sel.length ? ` (${sel.length})` : ''} →
          </Link>
        ) : null}
      </div>
      <div className="table-wrap ads-wrap">
        <table className="ads-table">
          <thead>
            <tr>
              <th className="ads-check"><input type="checkbox" aria-label="Selecionar todos" checked={all} onChange={() => setSel(all ? [] : props.rows.map((r) => r.key))} /></th>
              <th>Status</th>
              <th className="ads-name">{label}</th>
              {hasBudget ? <th className="right">Orçamento</th> : null}
              <th className="right">Vendas</th>
              <th className="right" title="Custo por venda">CPA</th>
              <th className="right">Gastos</th>
              <th className="right" title="Inicializações de checkout (visitas no checkout da Athenys)">IC</th>
              <th className="right" title="Faturamento líquido − gastos − imposto">Lucro</th>
              <th className="right" title="Custo por inicialização de checkout">CPI</th>
              <th className="right">ROAS</th>
              <th className="right" title="Faturamento líquido (já sem as taxas da Athenys)">Faturamento</th>
              <th className="right">Margem</th>
              <th className="right">ROI</th>
              <th className="right" title="Pix gerados e ainda não pagos">Pendentes</th>
              <th className="right">Imposto</th>
              <th className="right">Impressões</th>
              <th className="right">Cliques</th>
              <th className="right">CTR</th>
              <th className="right">CPM</th>
              <th className="right">CPC</th>
            </tr>
          </thead>
          <tbody>
            {props.rows.map((r) => {
              const active = r.status === 'ACTIVE';
              return (
                <tr key={r.key} className={sel.includes(r.key) ? 'on' : ''}>
                  <td className="ads-check"><input type="checkbox" aria-label={`Selecionar ${r.name}`} checked={sel.includes(r.key)} onChange={() => toggle(r.key)} /></td>
                  <td>
                    {r.metaId && r.status ? (
                      <form action={props.statusAction}>
                        <input type="hidden" name="level" value={props.level} />
                        <input type="hidden" name="id" value={r.metaId} />
                        <input type="hidden" name="active" value={active ? '0' : '1'} />
                        <input type="hidden" name="back" value={props.back} />
                        <button type="submit" className={`ads-switch ${active ? 'on' : ''}`} disabled={!props.canManage} aria-label={active ? 'Pausar' : 'Ativar'} title={active ? 'Pausar na Meta' : 'Ativar na Meta'}>
                          <span />
                        </button>
                      </form>
                    ) : (
                      <span className="small muted" title="Só pelas UTMs (sem conexão com o Meta Ads)">UTM</span>
                    )}
                  </td>
                  <td className="ads-name">
                    <strong>{r.name}</strong>
                    {r.effectiveStatus && r.effectiveStatus !== 'ACTIVE' ? <div className="small muted">{STATUS_LABEL[r.effectiveStatus] ?? r.effectiveStatus}</div> : null}
                  </td>
                  {hasBudget ? (
                    <td className="right">
                      {editing === r.key && r.metaId ? (
                        <form action={props.budgetAction} className="ads-budget-form" onSubmit={() => setEditing(null)}>
                          <input type="hidden" name="level" value={props.level} />
                          <input type="hidden" name="id" value={r.metaId} />
                          <input type="hidden" name="back" value={props.back} />
                          <input name="budget" inputMode="decimal" autoFocus defaultValue={r.dailyBudgetCents ? (r.dailyBudgetCents / 100).toFixed(2).replace('.', ',') : ''} aria-label="Orçamento diário" />
                          <button type="submit" className="btn-sm">OK</button>
                        </form>
                      ) : r.dailyBudgetCents ? (
                        <button type="button" className="ads-budget" disabled={!props.canManage} onClick={() => setEditing(r.key)} title="Editar orçamento diário">
                          ✎ {money(r.dailyBudgetCents)}
                          <small>Diário</small>
                        </button>
                      ) : r.lifetimeBudgetCents ? (
                        <span>{money(r.lifetimeBudgetCents)}<small className="ads-sub">Total</small></span>
                      ) : (
                        <span className="muted">{r.metaId ? (props.level === 'adset' ? 'Na campanha' : 'No conjunto') : 'N/A'}</span>
                      )}
                    </td>
                  ) : null}
                  {cells(r)}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td>N/A</td>
              <td>N/A</td>
              <td className="ads-name"><strong>{props.total.name}</strong></td>
              {hasBudget ? <td className="right">{props.total.dailyBudgetCents ? money(props.total.dailyBudgetCents) : 'N/A'}</td> : null}
              {cells(props.total)}
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}
