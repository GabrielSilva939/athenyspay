'use client';

import { useFormStatus } from 'react-dom';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

/** Alterna entre tema escuro e claro e lembra a escolha no navegador. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  useEffect(() => {
    setTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
  }, []);

  function toggle() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (next === 'light') document.documentElement.setAttribute('data-theme', 'light');
    else document.documentElement.removeAttribute('data-theme');
    try {
      localStorage.setItem('chacalpay_theme', next);
    } catch {
      /* navegador sem armazenamento */
    }
  }

  return (
    <button type="button" className="theme-toggle" onClick={toggle} aria-label="Alternar tema">
      {theme === 'dark' ? '☀ Claro' : '☾ Escuro'}
    </button>
  );
}

/** Copia um texto para a área de transferência com feedback visual. */
export function CopyButton({ text, label = 'Copiar', className = 'btn btn-sm' }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          /* permissão negada */
        }
      }}
    >
      {copied ? 'Copiado ✓' : label}
    </button>
  );
}

/** Atualiza a página enquanto a cobrança estiver pendente, para refletir o pagamento. */
export function StatusPoller({ active, intervalMs = 5000 }: { active: boolean; intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => router.refresh(), intervalMs);
    return () => clearInterval(timer);
  }, [active, intervalMs, router]);
  return active ? <span className="small muted">Atualizando automaticamente…</span> : null;
}

/** Botão de envio que trava enquanto o formulário está sendo enviado (evita cliques repetidos). */
export function SubmitButton({ children, pendingLabel = 'Criando…', className = 'btn-primary', disabled }: { children: React.ReactNode; pendingLabel?: string; className?: string; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} type="submit" disabled={disabled || pending} aria-busy={pending}>
      {pending ? pendingLabel : children}
    </button>
  );
}
