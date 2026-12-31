import Link from 'next/link';
import { HUB } from '@/lib/domain/hub';
import type { NowSeller } from '@/lib/domain/hub-data';
import { formatBRL } from '@/lib/util';

/** Esteira dos 5 sellers que mais vendem agora. Só aparece quando há venda nas últimas 24 horas. Para com o mouse em cima. */
export function HubBelt({ sellers }: { sellers: NowSeller[] }) {
  if (!sellers.length) return null;
  return (
    <section className="hb-now">
      <h2>Vendendo mais agora <small>últimas 24 horas</small></h2>
      <div className="hb-belt">
        <div className="hb-track" style={{ animationDuration: `${Math.max(3, sellers.length) * 9}s` }}>
          {/* A segunda metade é igual à primeira, para a volta não aparecer. */}
          {[0, 1].map((half) => (
            <div key={half} aria-hidden={half > 0 || undefined}>
              {sellers.map((s) => (
                <Link key={s.id} href={`${HUB}/sellers/${s.id}`} tabIndex={half ? -1 : undefined}>
                  <b>{s.name}</b><strong>{formatBRL(s.sold)}</strong><span>{s.rate === null ? 'sem conversão ainda' : `${Math.round(Math.min(1, s.rate) * 100)}% de conversão`}</span><em>Ver perfil</em>
                </Link>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
