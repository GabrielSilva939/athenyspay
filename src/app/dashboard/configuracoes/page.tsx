import { requireMerchant } from '@/lib/auth';
import { saveBrandingAction } from '../actions';
import { savePixelsAction } from '../growth-actions';
import { listPixels, PIXEL_PROVIDERS } from '@/lib/domain/growth';
import { Flash, PageHead } from '@/components/ui';
import { appUrl } from '@/lib/util';

export const dynamic = 'force-dynamic';

export default async function BrandingPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  const pixels = await listPixels(merchant.id);
  const pixelValue = (p: string) => pixels.find((x) => x.provider === p)?.pixel_id ?? '';
  return (
    <>
      <PageHead title="Marca e checkout" description="Personalize a página de pagamento que o seu cliente vê. Ela não mostra a marca Athenys Pay em destaque." />
      <Flash ok={sp.ok} erro={sp.erro} />

      <div className="grid grid-2">
        <div className="card">
          <h2>Identidade visual</h2>
          <form action={saveBrandingAction}>
            <div className="form-row">
              <label>
                Cor principal
                <input name="brand_color" type="color" defaultValue={merchant.brand_color} style={{ height: 44, padding: 4 }} />
              </label>
              <label>
                Nome exibido no checkout
                <input value={merchant.brand_name} disabled />
              </label>
            </div>
            <label>
              URL do logotipo (HTTPS, opcional)
              <input name="brand_logo_url" type="url" defaultValue={merchant.brand_logo_url ?? ''} placeholder="https://seusite.com.br/logo.png" />
            </label>
            <button className="btn-primary" type="submit">Salvar marca</button>
          </form>
        </div>

        <div className="card">
          <h2>Pré-visualização</h2>
          <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 18, background: 'var(--panel-2)' }}>
            <div className="brand-head">
              <div className="brand-mark" style={{ background: merchant.brand_color }}>
                {merchant.brand_logo_url ? <img src={merchant.brand_logo_url} alt="" /> : merchant.brand_name.slice(0, 1).toUpperCase()}
              </div>
              <div>
                <strong>{merchant.brand_name}</strong>
                <div className="small muted">Pagamento via Pix</div>
              </div>
            </div>
            <div className="amount-big" style={{ color: merchant.brand_color }}>R$ 100,00</div>
            <button className="btn-primary btn-block" style={{ background: merchant.brand_color, borderColor: merchant.brand_color }} type="button">
              Pagar com Pix
            </button>
          </div>
          <p className="small" style={{ marginTop: 12 }}>
            Link público de checkout: <span className="mono">{appUrl()}/pay/&lt;id&gt;</span>
          </p>
        </div>
      </div>

      <div className="card section">
        <h2>Pixels de conversão</h2>
        <p>Rastreie visitas e compras no checkout. Os IDs são validados antes de salvar; deixe em branco para remover.</p>
        <form action={savePixelsAction} className="stack">
          {(Object.keys(PIXEL_PROVIDERS) as (keyof typeof PIXEL_PROVIDERS)[]).map((p) => (
            <label key={p}>
              {PIXEL_PROVIDERS[p].label}
              <input name={`pixel_${p}`} defaultValue={pixelValue(p)} placeholder={PIXEL_PROVIDERS[p].hint} maxLength={40} />
            </label>
          ))}
          <button className="btn-primary" type="submit">Salvar pixels</button>
        </form>
      </div>
    </>
  );
}
