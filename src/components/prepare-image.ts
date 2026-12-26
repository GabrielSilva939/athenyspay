/** Lê a imagem escolhida e reduz no navegador, para caber no envio. Os erros já vêm prontos para mostrar. */
export async function prepareImage(file: File, { max = 1000, keepAlpha = false } = {}): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use uma imagem JPG, PNG ou WebP.');
  if (file.size > 10 * 1024 * 1024) throw new Error('Imagem acima de 10 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('load'));
      img.src = url;
    });
    const draw = (limit: number, background: boolean) => {
      const scale = Math.min(1, limit / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d')!;
      if (background) {
        ctx.fillStyle = '#0A0A0B';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas;
    };
    const fits = (data: string) => data.length <= 580_000;
    if (keepAlpha && file.type !== 'image/jpeg') {
      // Nem todo navegador grava WebP: nesse caso ele devolve PNG, que também guarda a transparência.
      const out = draw(max, false).toDataURL('image/webp', 0.85);
      if (fits(out)) return out;
    }
    for (const [limit, quality] of [[max, 0.85], [max, 0.7], [Math.round(max * 0.7), 0.65]]) {
      const out = draw(limit, true).toDataURL('image/jpeg', quality);
      if (fits(out)) return out;
    }
    throw new Error('size');
  } catch {
    throw new Error('Não foi possível ler esta imagem.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
