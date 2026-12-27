import list from './municipios.json';
import type { City } from '../physical';

/** Municípios do Brasil com o ponto no mapa (dados de kelvins/municipios-brasileiros, licença MIT). */
const CITIES = list as unknown as Record<string, [string, number, number][]>;
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function findCity(city: string | null | undefined, uf: string | null | undefined): City | null {
  const wanted = plain(city ?? '');
  const state = (uf ?? '').trim().toUpperCase();
  const found = wanted ? CITIES[state]?.find(([name]) => plain(name) === wanted) : undefined;
  return found ? { city: found[0], uf: state, lat: found[1], lng: found[2] } : null;
}
