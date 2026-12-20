'use client';

import { useEffect } from 'react';

/** Monta ao exibir um segredo de uso único e pede ao servidor para descartá-lo (um recarregamento já não o mostra). */
export function ConsumeSecret() {
  useEffect(() => {
    void fetch('/api/internal/consume-secret', { method: 'POST', credentials: 'same-origin', keepalive: true });
  }, []);
  return null;
}
