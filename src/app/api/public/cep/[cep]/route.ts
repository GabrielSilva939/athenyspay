import { errorResponse, ok } from '@/lib/api';
import { AppError } from '@/lib/util';

/** O ponto de um CEP quase não muda: a resposta fica guardada por 30 dias. */
const load = async <T,>(url: string): Promise<T | null> => {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6000), next: { revalidate: 60 * 60 * 24 * 30 } });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
};

type Cep = { street?: string; neighborhood?: string; city?: string; location?: { coordinates?: { latitude?: string; longitude?: string } } };
type Streets = { features: { geometry: { coordinates: [number, number] }; properties: { type?: string; postcode?: string; city?: string } }[] };

/** Quantos números do começo do CEP são iguais: quanto mais, mais perto. */
const same = (a: string, b: string) => {
  let i = 0;
  while (i < 8 && a[i] === b[i]) i++;
  return i;
};

/**
 * GET público: onde fica um CEP, para o mapa da entrega. O CEP só traz o centro da cidade;
 * o trecho certo da rua vem do OpenStreetMap (Photon). Nenhum dado do comprador sai daqui, só a rua do CEP.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ cep: string }> }) {
  try {
    const { cep } = await ctx.params;
    if (!/^\d{8}$/.test(cep)) throw new AppError('CEP inválido.', 400, 'invalid_cep');
    const found = await load<Cep>(`https://brasilapi.com.br/api/cep/v2/${cep}`);
    if (!found?.city) throw new AppError('Não achamos este CEP no mapa.', 404, 'not_found');
    const lat = Number(found.location?.coordinates?.latitude);
    const lng = Number(found.location?.coordinates?.longitude);
    const bias = lat && lng ? `&lat=${lat}&lon=${lng}` : '';
    const ask = (words: (string | undefined)[], tag: string) => load<Streets>(`https://photon.komoot.io/api?q=${encodeURIComponent(words.filter(Boolean).join(', '))}${bias}&limit=20&osm_tag=${tag}`);
    if (found.street) {
      const streets = await ask([found.street, found.neighborhood, found.city], 'highway');
      const best = (streets?.features ?? [])
        .filter((f) => f.properties.type === 'street' && f.properties.city === found.city)
        .sort((a, b) => same((b.properties.postcode ?? '').replace('-', ''), cep) - same((a.properties.postcode ?? '').replace('-', ''), cep))[0];
      if (best) return ok({ lat: best.geometry.coordinates[1], lng: best.geometry.coordinates[0], exact: true });
    }
    // Só o centro da cidade: serve se a rua estiver por perto (o mapa confere pelo nome).
    if (lat && lng) return ok({ lat, lng, exact: false });
    throw new AppError('Não achamos este CEP no mapa.', 404, 'not_found');
  } catch (err) {
    return errorResponse(err);
  }
}
