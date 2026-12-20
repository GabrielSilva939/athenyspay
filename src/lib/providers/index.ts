import { AppError } from '../util';
import { efiConfigFromEnv, EfiProvider } from './efi';
import type { PixProvider } from './types';

export * from './types';

let override: PixProvider | null | undefined;
let efiInstance: EfiProvider | null = null;

/** Usado só nos testes. Em produção, o provedor vem da variável PIX_PROVIDER. */
export function setPixProviderForTests(p: PixProvider | null | undefined): void {
  override = p;
}

/**
 * Provedor de Pix ativo. `null` = modo atual (chave Pix estática da plataforma, confirmação manual/simulada).
 * Com PIX_PROVIDER=efi, todas as cobranças passam pelo parceiro.
 */
export function getPixProvider(): PixProvider | null {
  if (override !== undefined) return override;
  if (process.env.PIX_PROVIDER === 'efi') {
    if (!efiInstance) {
      const cfg = efiConfigFromEnv();
      if (!cfg) throw new AppError('Efí não configurada: defina as variáveis EFI_* na Vercel.', 500, 'provider_not_configured');
      efiInstance = new EfiProvider(cfg);
    }
    return efiInstance;
  }
  return null;
}
