import Link from 'next/link';
import type { BeltSeller } from '@/lib/domain/hub-board';
import { HUB } from '@/lib/domain/hub';
import { nextPlaque, PLAQUES } from '@/lib/plaques';
import { formatBRL } from '@/lib/util';

function Card({ seller, ago, off }: { seller: BeltSeller; ago: (iso: string) => string; off: boolean }) {
  const plaque = PLAQUES[nextPlaque(seller.sold)];
  const left = plaque.goalCents - seller.sold;
  const { last } = seller;
  return (
    <Link href={`${HUB}/sellers/${seller.id}`} className="hb-client" tabIndex={off ? -1 : undefined}>
      <img src={plaque.img} width={600} height={840} alt="" />
      <span>
        <b>{seller.name}</b>
        <strong>{formatBRL(seller.sold)}</strong>
        <i><u style={{ width: `${Math.min(100, (seller.sold / plaque.goalCents) * 100)}%` }} /></i>
        <small>{left > 0 ? `Faltam ${formatBRL(left)} para ${plaque.name}` : `Placa ${plaque.name} conquistada`}</small>
        <small className={last && last.kind !== 'sale' ? 'now' : ''}>
          {!last ? 'Ainda não vendeu' : `${last.kind === 'withdrawal' ? `Pediu saque de ${formatBRL(last.cents)}` : last.kind === 'message' ? 'Mandou mensagem' : `Vendeu ${formatBRL(last.cents)}`} ${ago(last.at)}`}
        </small>
      </span>
    </Link>
  );
}

/** Esteira dos clientes: cada um com a próxima placa de conquista. Para com o mouse em cima. */
export function HubBelt({ sellers, ago }: { sellers: BeltSeller[]; ago: (iso: string) => string }) {
  if (!sellers.length) return null;
  return (
    <section className="hb-belt" aria-label="Clientes da Athenys">
      <div className="hb-track" style={{ animationDuration: `${Math.max(5, sellers.length) * 7}s` }}>
        {/* A segunda metade é igual à primeira, para a volta não aparecer. */}
        {[false, true].map((off) => (
          <div key={String(off)} aria-hidden={off || undefined}>{sellers.map((s) => <Card key={s.id} seller={s} ago={ago} off={off} />)}</div>
        ))}
      </div>
    </section>
  );
}
