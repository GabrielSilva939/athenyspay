/** CPF com dígitos verificadores (rejeita sequências repetidas). Recebe só dígitos. */
export function isValidCpf(d: string): boolean {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  for (const len of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const dv = ((sum * 10) % 11) % 10;
    if (dv !== Number(d[len])) return false;
  }
  return true;
}

/** CNPJ com dígitos verificadores. Recebe só dígitos. */
export function isValidCnpj(d: string): boolean {
  if (!/^\d{14}$/.test(d) || /^(\d)\1{13}$/.test(d)) return false;
  const W12 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const W13 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const dv = (len: number, w: number[]) => {
    let s = 0;
    for (let i = 0; i < len; i++) s += Number(d[i]) * w[i];
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12, W12) === Number(d[12]) && dv(13, W13) === Number(d[13]);
}

/** CPF ou CNPJ de verdade, com ou sem pontuação. */
export function isValidDocument(raw: string | null | undefined): boolean {
  const d = (raw ?? '').replace(/\D/g, '');
  return isValidCpf(d) || isValidCnpj(d);
}

/** Telefone brasileiro com DDD, só dígitos e sem o 55. `null` quando falta número. */
export function phoneWithArea(raw: unknown): string | null {
  const d = String(raw ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  return /^[1-9]\d{9,10}$/.test(d) ? d : null;
}
