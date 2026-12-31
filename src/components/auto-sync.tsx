'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useTransition } from 'react';

/** Atualiza os números da Meta com a página já aberta. Página só deixada pronta pelo menu não busca nada. */
export function AutoSync({ action, from, to }: { action: (from: string, to: string) => Promise<void>; from: string; to: string }) {
  const router = useRouter();
  const done = useRef(false);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    start(async () => {
      await action(from, to);
      router.refresh();
    });
  }, [action, from, to, router]);
  return pending ? <p className="small muted" role="status">Buscando os números novos na Meta…</p> : null;
}
