import { requireMerchant } from '@/lib/auth';
import { saveBrandingAction } from '../actions';
import { savePixelsAction } from '../growth-actions';
import { listPixels, PIXEL_PROVIDERS } from '@/lib/domain/growth';
import { BrandForm } from '@/components/brand-form';
import { Flash, PageHead } from '@/components/ui';
import { appUrl } from '@/lib/util';

export const dynamic = 'force-dynamic';

export default async function BrandingPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const { merchant } = await requireMerchant();
  const sp = await searchParams;
  // Sem cor escolhida (o padrão do cadastro), o checkout usa o dourado: a prévia mostra o mesmo.
  const color = merchant.brand_color && merchant.brand_color !== '#ff7a00' ? merchant.brand_color : '#D9A84E';
  const pixels = await listPixels(merchant.id);
  const pixelValue = (p: string) => pixels.find((x) => x.provider === p)?.pixel_id ?? '';
  return (
    <>
      <PageHead title="Marca e checkout" description="Personalize a página de pagamento que o seu cliente vê. Ela não mostra a marca Athenys Pay em destaque." />
      <Flash ok={sp.ok} erro={sp.erro} />

      <BrandForm key={`${merchant.brand_color}|${merchant.brand_logo_url ?? ''}`} name={merchant.brand_name} color={color.toLowerCase()} logo={merchant.brand_logo_url} action={saveBrandingAction}>
        <p className="small" style={{ marginTop: 12 }}>
          Link público de checkout: <span className="mono">{appUrl()}/pay/&lt;id&gt;</span>
        </p>
      </BrandForm>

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
