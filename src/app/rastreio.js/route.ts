import { appUrl } from '@/lib/util';

export const dynamic = 'force-static';

/**
 * Script para a página de vendas do produtor: guarda as UTMs da URL e as repassa
 * para todos os links do checkout Athenys na página (e para os que surgirem depois).
 */
export function GET() {
  const host = new URL(appUrl()).host;
  const js = `(function(){try{
var K=['utm_source','utm_medium','utm_campaign','utm_content','utm_term','src','sck','fbclid'];
var q=new URLSearchParams(location.search),p={},n=0;K.forEach(function(k){var v=q.get(k);if(v){p[k]=v;n++;}});
try{if(n){localStorage.setItem('ath_trk_lp',JSON.stringify({at:Date.now(),v:p}));}else{var s=JSON.parse(localStorage.getItem('ath_trk_lp')||'null');if(s&&Date.now()-s.at<6048e5){p=s.v;}}}catch(e){}
var H=${JSON.stringify(host)};
function fix(a){try{var u=new URL(a.href,location.href);if(u.host!==H&&u.host.indexOf('athenys')<0)return;if(u.pathname.indexOf('/l/')!==0)return;Object.keys(p).forEach(function(k){if(!u.searchParams.get(k))u.searchParams.set(k,p[k]);});a.href=u.toString();}catch(e){}}
function all(){document.querySelectorAll('a[href]').forEach(fix);}
if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',all);}else{all();}
new MutationObserver(all).observe(document.documentElement,{childList:true,subtree:true});
}catch(e){}})();`;
  return new Response(js, { headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
