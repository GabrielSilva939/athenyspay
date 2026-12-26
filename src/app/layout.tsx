import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Athenys Pay', template: '%s · Athenys Pay' },
  description: 'Athenys Pay: gateway de pagamentos Pix com checkout, saldo, saques, webhooks e API.',
  robots: { index: false, follow: false },
  manifest: '/manifest.webmanifest',
  applicationName: 'Athenys Pay',
  appleWebApp: { capable: true, title: 'Athenys Pay', statusBarStyle: 'black-translucent' },
  icons: {
    icon: [{ url: '/icon-192.png?v=2', sizes: '192x192', type: 'image/png' }],
    apple: [{ url: '/apple-touch-icon.png?v=2', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0A0A0B',
};

// Aplica o tema salvo antes da primeira pintura, evitando flash de cor.
const themeScript = `try{var t=localStorage.getItem('chacalpay_theme');if(t==='light'){document.documentElement.setAttribute('data-theme','light')}}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@500;700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
