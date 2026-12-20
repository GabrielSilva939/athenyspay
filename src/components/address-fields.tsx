'use client';

import { useState } from 'react';
import { UF_LIST } from '@/lib/uf';

export interface AddressDefaults {
  zip?: string | null;
  number?: string | null;
  complement?: string | null;
  street?: string | null;
  district?: string | null;
  city?: string | null;
  state?: string | null;
}

type Lookup = 'idle' | 'searching' | 'found' | 'not_found' | 'error';

/**
 * Endereço pelo CEP: ao digitar os 8 números, busca rua, bairro, cidade e UF (ViaCEP).
 * O lojista informa só o número (e o complemento, se tiver). Se a busca falhar, preenche à mão.
 */
export function AddressFields({ defaults, disabled }: { defaults: AddressDefaults; disabled?: boolean }) {
  const [zip, setZip] = useState(defaults.zip ?? '');
  const [street, setStreet] = useState(defaults.street ?? '');
  const [district, setDistrict] = useState(defaults.district ?? '');
  const [city, setCity] = useState(defaults.city ?? '');
  const [state, setState] = useState(defaults.state ?? '');
  const [lookup, setLookup] = useState<Lookup>(defaults.street ? 'found' : 'idle');
  const [manual, setManual] = useState(false);
  const locked = lookup === 'found' && !manual;

  function formatZip(v: string) {
    const d = v.replace(/\D/g, '').slice(0, 8);
    return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
  }

  async function search(value: string) {
    const digits = value.replace(/\D/g, '');
    if (digits.length !== 8) {
      setLookup('idle');
      return;
    }
    setLookup('searching');
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`, { headers: { accept: 'application/json' } });
      const json = res.ok ? await res.json() : null;
      if (!json || json.erro) {
        setLookup('not_found');
        setManual(true);
        return;
      }
      setStreet(json.logradouro ?? '');
      setDistrict(json.bairro ?? '');
      setCity(json.localidade ?? '');
      setState(String(json.uf ?? '').toUpperCase());
      setManual(false);
      setLookup('found');
      document.getElementById('address-number')?.focus();
    } catch {
      setLookup('error');
      setManual(true);
    }
  }

  const status =
    lookup === 'searching' ? 'Buscando endereço...'
      : lookup === 'found' ? 'Endereço encontrado. Informe o número.'
        : lookup === 'not_found' ? 'CEP não encontrado. Preencha o endereço manualmente.'
          : lookup === 'error' ? 'Não foi possível buscar o CEP agora. Preencha o endereço manualmente.'
            : 'Digite o CEP para preencher o endereço automaticamente.';

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="form-row">
        <label>
          CEP
          <input
            name="zip"
            inputMode="numeric"
            autoComplete="postal-code"
            required
            maxLength={9}
            placeholder="00000-000"
            value={zip}
            disabled={disabled}
            onChange={(e) => {
              const v = formatZip(e.target.value);
              setZip(v);
              void search(v);
            }}
          />
        </label>
        <label>
          Número
          <input id="address-number" name="number" required maxLength={12} defaultValue={defaults.number ?? ''} disabled={disabled} />
        </label>
      </div>
      <p className="small muted" style={{ margin: 0 }} aria-live="polite">{status}</p>

      <div className="form-row">
        <label>
          Complemento (opcional)
          <input name="complement" maxLength={60} defaultValue={defaults.complement ?? ''} disabled={disabled} />
        </label>
        <label>
          UF
          {/* Select desabilitado não envia valor: quando travado pelo CEP, a UF vai num campo oculto. */}
          {locked ? <input type="hidden" name="state" value={state} /> : null}
          <select name={locked ? undefined : 'state'} required value={state} disabled={disabled || locked} onChange={(e) => setState(e.target.value)}>
            <option value="">Selecione</option>
            {UF_LIST.map((uf) => (
              <option key={uf} value={uf}>{uf}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Rua
        <input name="street" required maxLength={120} value={street} readOnly={locked} disabled={disabled} onChange={(e) => setStreet(e.target.value)} />
      </label>
      <div className="form-row">
        <label>
          Bairro
          <input name="district" required maxLength={80} value={district} readOnly={locked} disabled={disabled} onChange={(e) => setDistrict(e.target.value)} />
        </label>
        <label>
          Cidade
          <input name="city" required maxLength={80} value={city} readOnly={locked} disabled={disabled} onChange={(e) => setCity(e.target.value)} />
        </label>
      </div>
      {lookup === 'found' && !disabled ? (
        <button type="button" className="btn-sm" style={{ justifySelf: 'start' }} onClick={() => setManual(true)}>
          Endereço errado? Editar
        </button>
      ) : null}
    </div>
  );
}
