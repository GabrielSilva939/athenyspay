export type CepAddress = { street: string; district: string; city: string; state: string };

/** Busca o endereço de um CEP (8 números) no ViaCEP. Devolve null quando o CEP não existe; lança erro se a busca falhar. */
export async function lookupCep(digits: string): Promise<CepAddress | null> {
  const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  const json = res.ok ? await res.json() : null;
  if (!json || json.erro) return null;
  return { street: json.logradouro ?? '', district: json.bairro ?? '', city: json.localidade ?? '', state: String(json.uf ?? '').toUpperCase() };
}

export function maskZip(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}
