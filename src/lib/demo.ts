/** Conta de demonstração para o time de marketing. Exibe aviso de dados fictícios. */
export const DEMO_EMAIL = 'testechacalpay@gmail.com';
export const isDemoEmail = (email: string | null | undefined) => (email ?? '').toLowerCase() === DEMO_EMAIL;
