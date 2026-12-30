/** Demonstração de cada foto em um celular: o documento encaixa, as bordas acendem e a foto sai. Só desenho e CSS. */

const Card = ({ back }: { back?: boolean }) => (
  <g className="da-card">
    <rect x="29" y="112" width="142" height="92" rx="8" fill="url(#da-paper)" />
    <path d="M29 132c40-18 70 26 142-6v-6a8 8 0 0 0-8-8H37a8 8 0 0 0-8 8z" fill="#b98f3f" opacity=".32" />
    {back ? (
      <>
        <g fill="#4b4334" opacity=".72"><rect x="39" y="124" width="58" height="4" rx="2" /><rect x="39" y="134" width="70" height="4" rx="2" /><rect x="39" y="144" width="48" height="4" rx="2" /><rect x="39" y="154" width="64" height="4" rx="2" /></g>
        <g fill="#2a251c"><rect x="122" y="122" width="38" height="38" rx="3" fill="#fffaf0" /><path d="M126 126h10v10h-10zM146 126h10v10h-10zM126 146h10v10h-10zM140 128h3v6h-3zM140 140h6v4h-6zM150 142h6v5h-6zM142 150h5v6h-5zM151 151h5v5h-5zM128 140h6v3h-6z" /></g>
        <g fill="#4b4334" opacity=".55"><rect x="39" y="178" width="122" height="4" rx="2" /><rect x="39" y="188" width="122" height="4" rx="2" /></g>
      </>
    ) : (
      <>
        <rect x="39" y="134" width="42" height="54" rx="4" fill="#cdbf9f" /><circle cx="60" cy="154" r="10" fill="#6f6049" /><path d="M43 188c1-14 8-20 17-20s16 6 17 20z" fill="#6f6049" />
        <g fill="#4b4334" opacity=".8"><rect x="91" y="138" width="66" height="5" rx="2.5" /><rect x="91" y="151" width="48" height="5" rx="2.5" /><rect x="91" y="164" width="58" height="5" rx="2.5" /><rect x="91" y="177" width="36" height="5" rx="2.5" /></g>
      </>
    )}
    <g clipPath="url(#da-edge)"><path className="da-shine" d="M8 104h24L2 214h-24z" fill="#fff" opacity=".5" /></g>
  </g>
);

export function DocArt({ kind }: { kind: string }) {
  const selfie = kind === 'selfie_documento', page = kind === 'contrato_social';
  return (
    <svg className={`da ${selfie ? 'da-selfie' : ''}`} viewBox="0 0 200 320" fill="none" aria-hidden>
      <defs>
        <linearGradient id="da-paper" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#f6eedb" /><stop offset="1" stopColor="#d9c9a4" /></linearGradient>
        <linearGradient id="da-rim" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#8d8570" /><stop offset=".45" stopColor="#2b2924" /><stop offset="1" stopColor="#6f6751" /></linearGradient>
        <radialGradient id="da-glass" cx=".5" cy=".4" r=".8"><stop stopColor="#33302a" /><stop offset="1" stopColor="#121110" /></radialGradient>
        <clipPath id="da-screen"><rect x="12" y="10" width="176" height="300" rx="24" /></clipPath>
        <clipPath id="da-edge"><rect x="29" y="112" width="142" height="92" rx="8" /></clipPath>
      </defs>
      <rect x="6" y="4" width="188" height="312" rx="30" fill="#0c0b0a" stroke="url(#da-rim)" strokeWidth="2.5" />
      <g clipPath="url(#da-screen)">
        <rect x="12" y="10" width="176" height="300" fill="url(#da-glass)" />
        {selfie ? (
          <>
            <path d="M34 262c2-46 26-62 60-62s58 16 60 62z" fill="#59503f" />
            <g className="da-head"><path d="M82 176h24v30c-6 8-18 8-24 0z" fill="#b08a62" /><ellipse cx="94" cy="146" rx="31" ry="39" fill="#cfa77c" /><path d="M62 144c-4-34 12-46 32-46s37 12 32 46c-4-16-10-22-16-25-14 6-30 6-38 1-5 4-8 12-10 24z" fill="#2a211a" /><g className="da-eyes"><circle cx="82" cy="146" r="2.8" fill="#2a211a" /><circle cx="106" cy="146" r="2.8" fill="#2a211a" /><path d="M94 148v10h-4M84 168c6 5 14 5 20 0" stroke="#7d5a3c" strokeWidth="2.4" strokeLinecap="round" /></g></g>
            <g className="da-held"><rect x="122" y="178" width="56" height="38" rx="5" fill="url(#da-paper)" /><rect x="127" y="185" width="16" height="22" rx="2" fill="#a08e6c" /><path d="M148 189h24M148 196h18M148 203h22" stroke="#4b4334" strokeWidth="2.6" strokeLinecap="round" /><path d="M136 222c4-10 12-12 22-8l-2 34h-18z" fill="#cfa77c" /></g>
            <ellipse className="da-ring" cx="94" cy="146" rx="46" ry="58" /><ellipse className="da-ring on" cx="94" cy="146" rx="46" ry="58" pathLength="100" />
          </>
        ) : page ? (
          <>
            <g className="da-card"><path d="M46 62h82l26 26v144H46z" fill="url(#da-paper)" /><path d="M128 62v26h26z" fill="#b7a67f" /><g fill="#4b4334" opacity=".7"><rect x="58" y="80" width="54" height="6" rx="3" />{[104, 116, 128, 140, 152, 164].map((y, i) => <rect key={y} x="58" y={y} width={i % 3 === 2 ? 58 : 84} height="4" rx="2" />)}</g><path d="M60 208c8-16 14 12 24-4s12 8 22-2" stroke="#8a6420" strokeWidth="2.4" strokeLinecap="round" /></g>
            <path className="da-corner c1" d="M38 78V60a6 6 0 0 1 6-6h18" /><path className="da-corner c2" d="M138 54h18a6 6 0 0 1 6 6v18" /><path className="da-corner c3" d="M162 216v18a6 6 0 0 1-6 6h-18" /><path className="da-corner c4" d="M62 240H44a6 6 0 0 1-6-6v-18" />
          </>
        ) : (
          <>
            <Card back={kind === 'doc_verso'} />
            <path className="da-corner c1" d="M22 126v-14a7 7 0 0 1 7-7h16" /><path className="da-corner c2" d="M155 105h16a7 7 0 0 1 7 7v14" /><path className="da-corner c3" d="M178 190v14a7 7 0 0 1-7 7h-16" /><path className="da-corner c4" d="M45 211H29a7 7 0 0 1-7-7v-14" />
          </>
        )}
        <circle cx="100" cy="282" r="14" stroke="#fff" strokeWidth="2.5" opacity=".9" /><circle className="da-shot" cx="100" cy="282" r="9.5" fill="#fff" />
        <rect className="da-flash" x="12" y="10" width="176" height="300" fill="#fff" />
        <g className="da-ok"><circle cx="100" cy={selfie ? 60 : page ? 40 : 76} r="13" fill="#1b1914" stroke="#e8c67a" strokeWidth="1.8" /><path d={`M94 ${selfie ? 60 : page ? 40 : 76}l4.5 4.5 8-9`} stroke="#e8c67a" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></g>
      </g>
      <rect x="78" y="17" width="44" height="11" rx="5.5" fill="#0c0b0a" />
    </svg>
  );
}
