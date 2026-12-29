'use client';

import { useState } from 'react';
import { Seg } from '@/components/seg';
import { CopyButton } from '@/components/client-ui';
import { AD_PLATFORMS, utmCode, type AdPlatform } from '@/lib/utm-codes';

type Checkout = { id: string; name: string; url: string };

const STEPS: Record<AdPlatform, React.ReactNode[]> = {
  meta: [
    <>No Gerenciador de Anúncios, abra o <b>anúncio</b>.</>,
    <>Desça até <b>Rastreamento</b> e cole em <b>Parâmetros de URL</b>.</>,
    <>Faça isso em cada anúncio e publique.</>,
  ],
  google: [
    <>No Google Ads, abra <b>Campanhas</b> e depois <b>Configurações</b>.</>,
    <>Em <b>Modelo de acompanhamento</b>, cole no campo <b>Sufixo do URL final</b>.</>,
    <>Salve antes de ativar a campanha.</>,
  ],
  tiktok: [
    <>Copie o link com o código. Se o anúncio abre uma página sua, cole só o código no fim do link dela, depois de um <b>?</b></>,
    <>No anúncio, cole em <b>URL de destino</b>.</>,
    <>Em <b>Editar</b>, desligue a opção que anexa parâmetros sozinha (Auto-attach).</>,
  ],
  kwai: [
    <>Copie o link com o código. Se o anúncio abre uma página sua, cole só o código no fim do link dela, depois de um <b>?</b></>,
    <>No anúncio, cole no campo do <b>link de destino</b>.</>,
    <>Faça isso em cada anúncio e publique.</>,
  ],
};

/** Código de rastreamento de cada plataforma, para colar no anúncio antes de publicar. */
export function AdCodes({ checkouts, seen }: { checkouts: Checkout[]; seen: Partial<Record<AdPlatform, string>> }) {
  const [platform, setPlatform] = useState<AdPlatform>('meta');
  const [name, setName] = useState('');
  const [checkout, setCheckout] = useState(checkouts[0]?.url ?? '');
  const code = utmCode(platform, name);
  const label = AD_PLATFORMS.find((p) => p.id === platform)!.name;
  // TikTok e Kwai recebem o código dentro do link do anúncio, então o botão principal já copia o link pronto.
  const ready = (platform === 'tiktok' || platform === 'kwai') && checkouts.length > 0;

  return (
    <div className="adc">
      <Seg className="adc-tabs" role="group" aria-label="Plataforma do anúncio">
        {AD_PLATFORMS.map((p) => (
          <button key={p.id} type="button" aria-pressed={p.id === platform} className={p.id === platform ? 'on' : ''} onClick={() => setPlatform(p.id)}>
            {p.name}
            {seen[p.id] ? <i aria-label="funcionando" /> : null}
          </button>
        ))}
      </Seg>

      {platform === 'google' ? (
        <label className="adc-field">
          Nome da campanha (opcional)
          <input value={name} maxLength={80} placeholder="Ex.: Pesquisa Black" onChange={(e) => setName(e.target.value)} />
          <span className="small muted">O Google só envia o número da campanha. Com o nome aqui, ela aparece com nome no relatório.</span>
        </label>
      ) : null}

      {ready ? (
        <label className="adc-field">
          Checkout que o anúncio abre
          <select value={checkout} onChange={(e) => setCheckout(e.target.value)}>
            {checkouts.map((c) => (
              <option key={c.id} value={c.url}>{c.name}</option>
            ))}
          </select>
        </label>
      ) : null}

      <div className="adc-box">
        <code>{code}</code>
        {ready ? (
          <>
            <CopyButton key={`${platform}-${checkout}`} text={`${checkout}?${code.replaceAll('|', '%7C')}`} label="Copiar link com o código" className="btn btn-primary cfg-big" />
            <CopyButton key={platform} text={code} label="Copiar só o código" className="btn btn-sm adc-alt" />
          </>
        ) : (
          <CopyButton key={platform} text={code} label={`Copiar código ${platform === 'meta' ? 'da' : 'do'} ${label}`} className="btn btn-primary cfg-big" />
        )}
      </div>

      <ol className="cfg-where">
        {STEPS[platform].map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>

      <p className="small muted cfg-line">
        {seen[platform]
          ? `Funcionando. Última visita por um anúncio: ${seen[platform]}.`
          : 'Fica verde quando a primeira pessoa chegar ao checkout por um anúncio com este código.'}
      </p>
    </div>
  );
}
