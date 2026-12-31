import path from 'node:path';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ['better-sqlite3'],
  experimental: {
    // Margem para formulários com imagens (o limite da Vercel é 4,5 MB).
    serverActions: { bodySizeLimit: '4mb' },
    // Página deixada pronta pelo menu (src/components/side-nav.tsx) fica até 10 minutos no navegador e abre na hora.
    // Com mais de 90 segundos ela se atualiza logo depois de abrir. Venda nova ou ação do lojista descarta antes.
    // Não ligar `dynamic`: ele guarda também a tela que mostra a chave da API uma única vez, e a chave recém-criada deixa de aparecer.
    staleTimes: { static: 600 },
  },
  webpack(config, { dev, isServer }) {
    // Clique que às vezes não abria a página: ver o arquivo da correção.
    if (!dev && !isServer) config.module.rules.push({ test: /next[\\/]dist[\\/]compiled[\\/]react-dom[\\/]cjs[\\/]react-dom-client\.production\.js$/, loader: path.resolve('scripts/react-ping-loader.cjs') });
    return config;
  },
  async rewrites() {
    // A página inicial é o site institucional Athenys (estático, em public/).
    return { beforeFiles: [{ source: '/', destination: '/landing.html' }] };
  },
  async redirects() {
    // O painel da equipe mora em /login/hub. Os endereços curtos e os nomes antigos das páginas levam para o lugar certo.
    const to = (source, page) => ({ source, destination: `/login/hub${page}`, permanent: false });
    return [to('/hub', ''), to('/hub/merchants/:path*', '/sellers/:path*'), to('/hub/transacoes', '/vendas'), to('/hub/:path*', '/:path*')];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // Câmera só para as páginas da própria Athenys (fotos dos documentos). O navegador ainda pede a permissão da pessoa.
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
