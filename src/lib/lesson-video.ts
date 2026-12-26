import { videoEmbed } from './checkout-layout';

/** Players que os produtores usam para hospedar aulas e que já entregam um endereço pronto para incorporar. */
const PLAYERS: { host: RegExp; path: RegExp }[] = [
  { host: /^player-vz-[\w-]+\.tv\.pandavideo\.com\.br$/, path: /^\/embed\/?$/ },
  { host: /^(iframe|player)\.mediadelivery\.net$/, path: /^\/(embed|play)\/\d+\/[\w-]+$/ },
  { host: /^player\.vimeo\.com$/, path: /^\/video\/\d+$/ },
];

/** Vídeo da aula: YouTube, Vimeo, Google Drive, Panda Video, Bunny ou um arquivo .mp4. */
export function lessonVideo(url: string | null): { type: 'iframe' | 'video'; src: string } | null {
  const known = videoEmbed(url);
  if (known || !url) return known;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return null;
    if (u.hostname === 'drive.google.com') {
      const id = u.pathname.match(/^\/file\/d\/([\w-]{10,})/)?.[1];
      return id ? { type: 'iframe', src: `https://drive.google.com/file/d/${id}/preview` } : null;
    }
    if (PLAYERS.some((p) => p.host.test(u.hostname) && p.path.test(u.pathname))) return { type: 'iframe', src: u.toString() };
  } catch {
    /* inválido */
  }
  return null;
}
