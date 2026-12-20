/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ['better-sqlite3'],
  experimental: {
    // Três documentos de até 1 MB cada num só envio (o limite da Vercel é 4,5 MB).
    serverActions: { bodySizeLimit: '4mb' },
  },
  async rewrites() {
    // A página inicial é o site institucional Athenys (estático, em public/).
    return { beforeFiles: [{ source: '/', destination: '/landing.html' }] };
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
