/**
 * Códigos de rastreamento que o lojista cola no anúncio, um por plataforma.
 * Cada plataforma troca as macros pelos dados reais quando alguém clica. Todos seguem o mesmo mapa:
 *   utm_campaign = campanha, utm_medium = conjunto/grupo, utm_content = anúncio, utm_term = posicionamento.
 * Fontes: ajuda do TikTok ("track offsite web events with UTM parameters"), ValueTrack do Google Ads
 * e tabelas de macros do Kwai publicadas por parceiros de mensuração.
 */
export type AdPlatform = 'meta' | 'google' | 'tiktok' | 'kwai';

export const AD_PLATFORMS: { id: AdPlatform; name: string }[] = [
  { id: 'meta', name: 'Meta' },
  { id: 'google', name: 'Google' },
  { id: 'tiktok', name: 'TikTok' },
  { id: 'kwai', name: 'Kwai' },
];

const CODES: Record<AdPlatform, string> = {
  meta: 'utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}',
  // O Google não informa nomes, só os números de identificação.
  google: 'utm_source=google&utm_campaign={campaignid}&utm_medium={adgroupid}&utm_content={creative}&utm_term={keyword}',
  tiktok:
    'utm_source=tiktok&utm_campaign=__CAMPAIGN_NAME__|__CAMPAIGN_ID__&utm_medium=__AID_NAME__|__AID__&utm_content=__CID_NAME__|__CID__&utm_term=__PLACEMENT__',
  kwai: 'utm_source=kwai&utm_campaign=__CMPN__|__CMPNID__&utm_medium=__ADSET__|__ADSETID__&utm_content=__AD__|__ADID__',
};

/** Código da plataforma. No Google, o nome digitado entra antes do ID para a campanha aparecer com nome no relatório. */
export function utmCode(platform: AdPlatform, googleCampaignName = ''): string {
  const name = googleCampaignName.replace(/[|{}]/g, ' ').replace(/\s+/g, ' ').trim();
  if (platform !== 'google' || !name) return CODES[platform];
  return CODES.google.replace('{campaignid}', () => `${encodeURIComponent(name)}%7C{campaignid}`);
}
