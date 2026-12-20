'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

/** Marca Athenys: a coluna sobe e a chama acende. */
function Mark({ lit, done, size }: { lit?: boolean; done?: boolean; size?: number }) {
  return (
    <div className={`ath-mark${lit ? ' lit' : ''}${done ? ' done' : ''}`} style={size ? ({ '--w': `${size}px` } as React.CSSProperties) : undefined}>
      <div className="glow" />
      <img className="col" src="/img/logo.svg" alt="" />
      <div className="fl-wrap">
        <img className="fl" src="/img/logo.svg" alt="" />
      </div>
    </div>
  );
}

const SALES: [string, string][] = [
  ['Venda aprovada · Pix', 'Mentoria Black · R$ 997,00'],
  ['Saque concluído', 'R$ 12.480,00 caiu na sua conta'],
  ['Venda aprovada · Pix', 'Comunidade VIP · R$ 49,90'],
  ['Pix recebido', 'Curso Escala · R$ 1.497,00'],
];

function Feed() {
  const [i, setI] = useState(-1);
  useEffect(() => {
    const t0 = setTimeout(() => setI(0), 900);
    const t = setInterval(() => setI((v) => v + 1), 3400);
    return () => { clearTimeout(t0); clearInterval(t); };
  }, []);
  if (i < 0) return <div className="ath-feed" />;
  const [a, b] = SALES[i % SALES.length];
  return (
    <div className="ath-feed">
      <div className="ath-nt" key={i}>
        <span className="ic"><i /></span>
        <span><b>{a}</b><small>{b}</small></span>
        <time>agora</time>
      </div>
    </div>
  );
}

function Embers({ from }: { from: React.RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cv = ref.current!;
    const cx = cv.getContext('2d')!;
    let W = 0, H = 0, D = 1, raf = 0;
    type P = { x: number; y: number; vx: number; vy: number; r: number; life: number; d: number; ph: number };
    let parts: P[] = [];
    const size = () => { D = Math.min(devicePixelRatio || 1, 2); W = cv.width = innerWidth * D; H = cv.height = innerHeight * D; };
    size(); addEventListener('resize', size);
    const tick = () => {
      cx.clearRect(0, 0, W, H);
      const el = from.current;
      if (el && parts.length < 70 && Math.random() < 0.5) {
        const r = el.getBoundingClientRect();
        parts.push({ x: (r.left + Math.random() * r.width) * D, y: Math.min(r.bottom, innerHeight) * D, vx: (Math.random() - 0.5) * 0.5 * D, vy: -(0.6 + Math.random() * 1.6) * D, r: (0.6 + Math.random() * 1.6) * D, life: 1, d: 0.0025 + Math.random() * 0.005, ph: Math.random() * 6 });
      }
      cx.globalCompositeOperation = 'lighter';
      parts = parts.filter((p) => {
        p.ph += 0.05; p.x += p.vx + Math.sin(p.ph) * 0.35 * D; p.y += p.vy; p.life -= p.d;
        if (p.life <= 0) return false;
        const a = p.life * 0.9;
        const g = cx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 4);
        g.addColorStop(0, `rgba(255,236,190,${a})`); g.addColorStop(0.35, `rgba(217,168,78,${a * 0.6})`); g.addColorStop(1, 'rgba(140,100,32,0)');
        cx.fillStyle = g; cx.beginPath(); cx.arc(p.x, p.y, p.r * 4, 0, 7); cx.fill();
        return true;
      });
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); };
  }, [from]);
  return <canvas ref={ref} className="ath-embers" aria-hidden />;
}

/**
 * Moldura animada das telas de login e cadastro.
 * O formulário real (server action) vem como children; ao enviar, a tocha acende até a resposta chegar.
 */
export function AuthStage({ mode, children }: { mode: 'login' | 'cadastro'; children: React.ReactNode }) {
  const [intro, setIntro] = useState<'pending' | 'play' | 'off'>('pending');
  const [igniting, setIgniting] = useState(false);
  const stage = useRef<HTMLElement>(null);

  useEffect(() => {
    const seen = sessionStorage.getItem('ath_intro') || matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (seen) { setIntro('off'); return; }
    setIntro('play');
    const t = setTimeout(() => { setIntro('off'); sessionStorage.setItem('ath_intro', '1'); }, 2700);
    return () => clearTimeout(t);
  }, []);

  // A tocha acende quando o formulário é enviado (e o navegador já validou os campos).
  const onSubmit = () => {
    sessionStorage.setItem('ath_enter', '1');
    setIgniting(true);
  };
  // Se a página voltar com erro (mesma rota), apaga a tocha.
  useEffect(() => {
    const off = () => setIgniting(false);
    addEventListener('pageshow', off);
    return () => removeEventListener('pageshow', off);
  }, []);

  const ready = intro === 'off';
  return (
    <div className={`ath-auth${ready ? ' ready' : ''}`}>
      {intro !== 'off' ? (
        <div className="ath-intro" aria-hidden>
          <div className="in">
            {intro === 'play' ? <Mark lit size={96} /> : null}
            <div className="ath-word">{'ATHENYS PAY'.split('').map((c, i) => <span key={i} style={{ '--i': i } as React.CSSProperties}>{c === ' ' ? '\u00a0' : c}</span>)}</div>
            <div className="bar"><i /></div>
          </div>
          <button type="button" className="skip" onClick={() => { setIntro('off'); sessionStorage.setItem('ath_intro', '1'); }}>Pular</button>
        </div>
      ) : null}
      <Embers from={stage} />
      <section className="ath-stage" ref={stage}>
        <Link className="ath-brand rise" href="/"><i className="mark" /><b>ATHENYS <em>PAY</em></b></Link>
        <div className="ath-hero">
          <h1 className="rise d1">Acenda suas <span className="g">vendas.</span></h1>
          <p className="rise d2">Pix na hora, checkout com a sua marca e saque sem espera. Tudo em um só painel.</p>
          <div className="rise d3"><Feed /></div>
        </div>
        <div className="ath-stats rise d4">
          <div><b>Pix</b>na hora</div>
          <div><b>D+0</b>saque</div>
          <div><b>API</b>e webhooks</div>
        </div>
      </section>
      <section className="ath-side">
        <div className="ath-card rise d1">
          <div className="ath-tabs" data-on={mode}>
            <span className="pill" />
            <Link href="/login" className={mode === 'login' ? 'on' : ''}>Entrar</Link>
            <Link href="/cadastro" className={mode === 'cadastro' ? 'on' : ''}>Criar conta</Link>
          </div>
          <div className="ath-view" onSubmit={onSubmit}>{children}</div>
          <div className="ath-secure">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
            Conexão protegida · dados criptografados
          </div>
        </div>
      </section>
      <div className={`ath-ignite${igniting ? ' go' : ''}`} aria-hidden>
        <div className="bg" />
        {igniting ? <Mark lit size={110} /> : null}
        <div className="msg">{mode === 'login' ? 'ENTRANDO NO SEU PAINEL' : 'CRIANDO SUA CONTA'}</div>
      </div>
    </div>
  );
}

/** Na primeira abertura do painel depois do login, um clarão dourado se desfaz. */
export function DashboardEntrance() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (sessionStorage.getItem('ath_enter')) {
      sessionStorage.removeItem('ath_enter');
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setOn(true);
    }
  }, []);
  return on ? <div className="ath-enter" aria-hidden onAnimationEnd={() => setOn(false)} /> : null;
}
