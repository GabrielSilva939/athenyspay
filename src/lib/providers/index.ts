import { AppError } from '../util';
import { asaasConfigFromEnv, AsaasProvider } from './asaas';
import { efiConfigFromEnv, EfiProvider } from './efi';
import { elevaConfigFromEnv, ElevaProvider } from './eleva';
import { medusaConfigFromEnv, MedusaProvider } from './medusa';
import type { PixProvider } from './types';

export * from './types';

let override: PixProvider | null | undefined;
let overrideOthers: PixProvider[] = [];
const instances = new Map<string, PixProvider>();

/** A posição vira o número que o vendedor vê (Adquirente 1, 2...): parceiro novo entra sempre no fim. */
const BUILD: Record<string, () => PixProvider | null> = {
  efi: () => {
    const cfg = efiConfigFromEnv();
    return cfg && new EfiProvider(cfg);
  },
  eleva: () => eleva('eleva'),
  medusa: () => {
    const cfg = medusaConfigFromEnv();
    return cfg && new MedusaProvider(cfg);
  },
  asaas: () => {
    const cfg = asaasConfigFromEnv();
    return cfg && new AsaasProvider(cfg);
  },
  eleva2: () => eleva('eleva2'),
  eleva3: () => eleva('eleva3'),
  eleva4: () => eleva('eleva4'),
};

function eleva(route: string): PixProvider | null {
  const cfg = elevaConfigFromEnv(process.env, route);
  return cfg && new ElevaProvider(cfg, undefined, route);
}

/** Todas as rotas que a plataforma conhece, com ou sem chaves. */
export const PROVIDER_NAMES = Object.keys(BUILD);

/** Usado só nos testes. Em produção, o provedor vem da variável PIX_PROVIDER. */
export function setPixProviderForTests(p: PixProvider | null | undefined, others: PixProvider[] = []): void {
  override = p;
  overrideOthers = others;
}

/**
 * Parceiro pelo nome, mesmo que não seja o ativo: uma cobrança é sempre conferida em quem a gerou.
 * Assim, trocar de parceiro não perde o Pix que ainda estava em aberto no anterior.
 */
export function pixProviderNamed(name: string): PixProvider | null {
  if (override !== undefined) return [override, ...overrideOthers].find((p) => p?.name === name) ?? null;
  const known = instances.get(name);
  if (known) return known;
  const made = BUILD[name]?.() ?? null;
  if (made) instances.set(name, made);
  return made;
}

/**
 * Provedor de Pix padrão. `null` = modo atual (chave Pix estática da plataforma, confirmação manual/simulada).
 * Com PIX_PROVIDER=efi, eleva, medusa ou asaas, as cobranças novas passam por ele, a não ser que a conta tenha escolhido
 * outra rota (veja domain/pix-route.ts).
 */
export function getPixProvider(): PixProvider | null {
  if (override !== undefined) return override;
  const name = process.env.PIX_PROVIDER ?? '';
  if (!(name in BUILD)) return null;
  const provider = pixProviderNamed(name);
  if (!provider) {
    console.error(`Parceiro de Pix não configurado: defina as variáveis ${name.toUpperCase()}_* na Vercel.`);
    throw new AppError('O Pix está indisponível no momento. Tente de novo mais tarde.', 500, 'provider_not_configured');
  }
  return provider;
}

/** Número do parceiro na lista, a partir de 1. */
export const providerNumber = (name: string): number => PROVIDER_NAMES.indexOf(name) + 1;

/** Parceiros com as chaves configuradas: são as rotas que podem ser oferecidas. A padrão vem primeiro. */
export function configuredProviders(): PixProvider[] {
  const main = getPixProvider();
  if (!main) return [];
  const names = override !== undefined ? overrideOthers.map((p) => p.name) : PROVIDER_NAMES;
  return [main, ...names.filter((n) => n !== main.name).map(pixProviderNamed).filter((p) => p !== null)];
}
