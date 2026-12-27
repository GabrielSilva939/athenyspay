/**
 * Animação de quando o comprador gera o Pix: a caixa entra no caminhão enquanto a cobrança é criada (`loading`);
 * com o Pix pronto (`leaving`), as portas fecham e ele pega a estrada. Os tempos ficam em px-truck, no globals.css.
 */
export const TRUCK_LOAD_MS = 1300;
export const TRUCK_LEAVE_MS = 2300;

/** Nome da loja na placa: só palavras inteiras, enquanto couber. */
function plate(brand: string): string {
  const [first = '', ...rest] = brand.trim().split(/\s+/);
  return rest.reduce((name, w) => (name.length + w.length < 13 ? `${name} ${w}` : name), first.slice(0, 13));
}

export function TruckScene({ phase, brand, photo }: { phase: 'loading' | 'leaving'; brand: string; photo: string | null }) {
  return (
    <div className={`px-truck ${phase}`}>
      <div className="px-scene" aria-hidden="true">
        <svg className="px-land" viewBox="0 0 400 260" preserveAspectRatio="xMidYMax slice">
          <circle className="sun" cx="200" cy="104" r="46" />
          <path className="hill" d="M0 118c44-30 84-30 126-6 40 22 70-26 118-20 58 8 96 34 156 14v30H0z" />
          <path className="ground" d="M0 124h400v136H0z" />
          <path className="road" d="M188 124h24l132 136H56z" />
          <path className="edge" d="M188 124 56 260M212 124l132 136" />
          <path className="dash" d="M200 124v136" pathLength="100" />
        </svg>
        <div className="px-lorry">
          <div className="hold">
            <div className="parcel">{photo ? <img src={photo} alt="" /> : null}<i /></div>
          </div>
          <div className="door left"><b /><i /></div>
          <div className="door right"><b /><i /></div>
          <div className="frame" />
          <div className="bumper"><i /><span>{plate(brand)}</span><i /></div>
          <div className="wheels"><i /><i /></div>
        </div>
        <div className="px-puffs"><i /><i /><i /></div>
      </div>
      <div className="px-truck-text" role="status">
        <strong>{phase === 'loading' ? 'Separando seu pedido…' : 'Tudo pronto para a entrega!'}</strong>
        <span>{phase === 'loading' ? 'Estamos gerando o seu Pix.' : 'Agora é só pagar o Pix.'}</span>
      </div>
    </div>
  );
}
