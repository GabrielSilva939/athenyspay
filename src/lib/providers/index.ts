import { AppError } from '../util';
import { efiConfigFromEnv, EfiProvider } from './efi';
import { elevaConfigFromEnv, ElevaProvider } from './eleva';
import type { PixProvider } from './types';

export * from './types';

let override: PixProvider | null | undefined;
const instances = new Map<string, PixProvider>();

const BUILD: Record<string, () => PixProvider | null> = {
  efi: () => {
    const cfg = efiConfigFromEnv();
    return cfg && new EfiProvider(cfg);
  },
  eleva: () => {
    const cfg = elevaConfigFromEnv();
    return cfg && new ElevaProvider(cfg);
  },
};

/** Usado só nos testes. Em produção, o provedor vem da variável PIX_PROVIDER. */
export function setPixProviderForTests(p: PixProvider | null | undefined): void {
  override = p;
}

/**
 * Parceiro pelo nome, mesmo que não seja o ativo: uma cobrança é sempre conferida em quem a gerou.
 * Assim, trocar de parceiro não perde o Pix que ainda estava em aberto no anterior.
 */
export function pixProviderNamed(name: string): PixProvider | null {
  if (override !== undefined) return override?.name === name ? override : null;
  const known = instances.get(name);
  if (known) return known;
  const made = BUILD[name]?.() ?? null;
  if (made) instances.set(name, made);
  return made;
}

/**
 * Provedor de Pix ativo. `null` = modo atual (chave Pix estática da plataforma, confirmação manual/simulada).
 * Com PIX_PROVIDER=efi ou eleva, todas as cobranças novas passam pelo parceiro.
 */
export function getPixProvider(): PixProvider | null {
  if (override !== undefined) return override;
  const name = process.env.PIX_PROVIDER ?? '';
  if (!(name in BUILD)) return null;
  const provider = pixProviderNamed(name);
  if (!provider) throw new AppError(`Parceiro de Pix não configurado: defina as variáveis ${name.toUpperCase()}_* na Vercel.`, 500, 'provider_not_configured');
  return provider;
}

/** O parceiro ativo exige e-mail e CPF ou CNPJ do comprador? O checkout usa para pedir os dois. */
export function pixNeedsPayer(): boolean {
  return !!(override !== undefined ? override : process.env.PIX_PROVIDER === 'eleva' ? pixProviderNamed('eleva') : null)?.needsPayer;
}
