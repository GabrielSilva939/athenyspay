import { listPixels, PIXEL_PROVIDERS, assertPixelId, type PixelProvider } from '@/lib/domain/growth';

export interface PixelConfig {
  provider: PixelProvider;
  pixel_id: string;
}

/** Carrega os pixels configurados pelo lojista. */
export async function loadPixels(merchantId: string): Promise<PixelConfig[]> {
  const rows = await listPixels(merchantId);
  const out: PixelConfig[] = [];
  for (const r of rows) {
    try {
      out.push({ provider: r.provider, pixel_id: assertPixelId(r.provider, r.pixel_id) });
    } catch {
      /* ID inválido gravado antes da validação: ignorado por segurança */
    }
  }
  return out;
}

export interface PurchaseEvent {
  orderId: string;
  valueCents: number;
}

/**
 * Scripts de rastreamento. Os IDs já foram validados por regex; mesmo assim são
 * serializados com JSON.stringify antes de entrar no script inline.
 */
export function PixelScripts({ pixels, purchase }: { pixels: PixelConfig[]; purchase?: PurchaseEvent }) {
  if (pixels.length === 0 && !purchase) return null;
  const value = purchase ? (purchase.valueCents / 100).toFixed(2) : '0';
  const code: string[] = [];
  for (const p of pixels) {
    const id = JSON.stringify(p.pixel_id);
    if (p.provider === 'meta') {
      code.push(
        `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init',${id});fbq('track','PageView');${
          purchase ? `fbq('track','Purchase',{value:${value},currency:'BRL'},{eventID:${JSON.stringify(purchase.orderId)}});` : ''
        }`,
      );
    } else if (p.provider === 'google') {
      code.push(
        `(function(){var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id='+${id};document.head.appendChild(s);window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}window.gtag=gtag;gtag('js',new Date());gtag('config',${id});${
          purchase
            ? `gtag('event','purchase',{transaction_id:${JSON.stringify(purchase.orderId)},value:${value},currency:'BRL'});`
            : ''
        }})();`,
      );
    } else {
      code.push(
        `!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=['page','track','identify','instances','debug','on','off','once','ready','alias','group','enableCookie','disableCookie'];ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e};ttq.load=function(e,n){var i='https://analytics.tiktok.com/i18n/pixel/events.js';ttq._i=ttq._i||{};ttq._i[e]=[];ttq._i[e]._u=i;ttq._t=ttq._t||{};ttq._t[e]=+new Date;ttq._o=ttq._o||{};ttq._o[e]=n||{};var o=document.createElement('script');o.type='text/javascript';o.async=!0;o.src=i+'?sdkid='+e+'&lib='+t;var a=document.getElementsByTagName('script')[0];a.parentNode.insertBefore(o,a)};ttq.load(${id});ttq.page();${
          purchase ? `ttq.track('CompletePayment',{value:${value},currency:'BRL',content_id:${JSON.stringify(purchase.orderId)}});` : ''
        }}(window,document,'ttq');`,
      );
    }
  }
  if (code.length === 0) return null;
  return <script dangerouslySetInnerHTML={{ __html: code.join('\n') }} />;
}

export const PIXEL_LABELS = PIXEL_PROVIDERS;
