// Athenys Pay: roteiro de rolagem (mesma estrutura da referência Zuptos, com a marca Athenys).
// GSAP + ScrollTrigger para tudo que depende da rolagem; Lenis para a rolagem suave no mouse.
{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches;
const touch = matchMedia('(pointer:coarse)').matches;
const MOB = innerWidth < 760;
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
gsap.registerPlugin(ScrollTrigger);

/* ---------------- Lenis (rolagem suave só no mouse) ---------------- */
let lenis = null;
if (!reduce && !touch && window.Lenis) {
  lenis = new Lenis({ lerp: 0.09 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  $$('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => { const t = $(a.getAttribute('href')); if (t) { e.preventDefault(); lenis.scrollTo(t, { offset: 0 }); } }));
}

/* ---------------- Header vira pílula ao rolar ---------------- */
ScrollTrigger.create({ start: 80, onUpdate: (s) => $('#top').classList.toggle('pill', s.scroll() > 80) });

/* ---------------- Telas do painel (as mesmas da identidade visual) ---------------- */
const IMG = { dash: 'dashboard', vnd: 'vendas', fin: 'financeiro', chk: 'checkout', plc: 'conquistas' };
const screen = (k) => `<img src="img/${IMG[k]}.webp" alt="Tela ${IMG[k]} do painel Athenys" loading="eager" decoding="async">`;

/* ---------------- Hero: notificação ao vivo + o texto sobe e apaga ---------------- */
const P = [['Venda aprovada!', 'Valor: R$ 197,00'], ['Saque concluído', 'R$ 4.800,00 caiu na sua conta via Pix'], ['Venda aprovada!', 'Valor: R$ 1.497,00 em 12x'], ['Nova conquista', 'Você chegou a R$ 100 mil: placa Dracma']];
let pi = 0;
const showPush = () => { const [a, b] = P[pi++ % P.length]; $('#pushT').textContent = a; $('#pushS').textContent = b; gsap.fromTo('#push', { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: .6, ease: 'expo.out' }); gsap.to('#push', { opacity: 0, duration: .45, delay: 3.4, ease: 'power2.in', onComplete: showPush }); };
setTimeout(showPush, 1400);
if (!reduce) {
  gsap.from('#heroCopy > *', { y: 30, opacity: 0, filter: 'blur(10px)', duration: 1.1, stagger: .12, ease: 'expo.out', delay: .2 });
  gsap.to('#heroCopy', { scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true }, y: 120, opacity: .15, ease: 'none' });
}

/* ---------------- Carrossel 3D preso na rolagem ---------------- */
const T = [['dash', 'Dashboard em tempo real', 'Faturamento, aprovação e saldo na mesma tela.'], ['vnd', 'Cada venda, na hora', 'Cliente, produto, método e status em uma tabela limpa.'], ['fin', 'Saque via Pix na hora', 'O saldo disponível vai para a sua conta em segundos.'], ['chk', 'Checkout com a sua marca', 'Pix, cartão, boleto e carteiras digitais.'], ['plc', 'Conquistas de Óbolo a Olimpo', 'Cada marco vira uma placa na parede.']];
const N = T.length + 1;
$('#stage').innerHTML = T.map(([k]) => `<div class="card3d">${screen(k)}</div>`).join('') + `<div class="card3d last"><div><h2 style="margin:0">Tudo em um só lugar</h2><p class="mut" style="margin:.4em 0 0">Role para entrar</p></div></div>`;
$('#dots').innerHTML = Array.from({ length: N }, () => '<i></i>').join('');
const cards = $$('#stage .card3d'), dots = $$('#dots i');
const CAR = 0.72;
let capI = -1;
const setCap = (i) => { if (i === capI) return; capI = i; const t = T[i] || ['', 'Tudo em um só lugar', 'Checkout, Pix, antifraude, afiliados e saque.']; $('#capT').textContent = t[1]; $('#capS').textContent = t[2]; dots.forEach((d, j) => d.classList.toggle('on', j === i)); };
const carousel = (p) => {
  const f = clamp(p / CAR) * (N - 1);
  const q = ease((p - CAR) / (1 - CAR)); // saída: zoom do último card até cobrir a tela
  const w = cards[0].offsetWidth, h = cards[0].offsetHeight;
  const zoom = Math.max(innerWidth / w, innerHeight / h) * 1.04;
  cards.forEach((c, i) => {
    const d = i - f, ad = Math.abs(d);
    let tx = d * 58, tz = -ad * 320, ry = -clamp(d, -2, 2) * 24, op = clamp(1.25 - ad * 0.45);
    let sc = 1;
    if (i === N - 1) { sc = 1 + (zoom - 1) * q; tx *= 1 - q; tz *= 1 - q; ry *= 1 - q; op = Math.max(op, 1); }
    else op *= 1 - ease(q * 2.2);
    c.style.transform = `translateX(${tx}%) translateZ(${tz}px) rotateY(${ry}deg) scale(${sc})`;
    c.style.opacity = op; c.style.zIndex = 100 - Math.round(ad * 10);
    c.style.visibility = op < 0.01 ? 'hidden' : 'visible';
  });
  $('.card3d.last > div').style.opacity = 1 - ease(q * 1.6);
  $('#telas .cap').style.opacity = 1 - ease(q * 2);
  setCap(Math.round(Math.min(f, N - 1)));
};
if (!reduce) {
  ScrollTrigger.create({ trigger: '#telas', start: 'top top', end: MOB ? '+=320%' : '+=440%', pin: true, scrub: true, onUpdate: (s) => carousel(s.progress) });
  carousel(0);
} else { carousel(0); }

/* tocha real (vídeo) só no hero: acende ao abrir, aproxima da chama ao rolar e acende a seção de baixo */
gsap.to('#torch', { opacity: 1, duration: 2.2, ease: 'power2.out', delay: .1 });
if (!reduce) {
  gsap.to('#tv', { scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: 0.5 }, scale: 1.6, ease: 'none' });
  gsap.to('#tv', { scrollTrigger: { trigger: '.hero', start: '35% top', end: 'bottom top', scrub: true }, opacity: 0.12, ease: 'none' });
} else { const v = $('#tv'); v.removeAttribute('autoplay'); v.pause(); }
ScrollTrigger.create({ trigger: '.hero', start: 'top top', end: 'bottom top', onUpdate: (s) => { if (s.progress > .55) window.athIgnite('62%'); } });
window.athIgnite = (ox) => { const t = $('#telas'); if (t.classList.contains('on')) return; if (ox) t.style.setProperty('--ox', ox); t.classList.add('on'); };
ScrollTrigger.create({ trigger: '#telas', start: 'top top', onEnter: () => window.athIgnite() });
if (reduce) window.athIgnite();

/* ---------------- Nuvem de notificações: portal + voo da câmera ---------------- */
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // posições fixas
const MSG = [['Venda aprovada!', 'Valor: R$ 97,00'], ['Venda aprovada!', 'Valor: R$ 497,00 no Pix'], ['Saque concluído', 'R$ 3.200,00 via Pix'], ['Você vendeu R$ 4.075,00 até agora', 'Bom ritmo para uma quinta'], ['Venda aprovada!', 'Valor: R$ 1.497,00 em 12x'], ['Comissão paga', 'R$ 148,50 para afiliado'], ['Venda aprovada!', 'Valor: R$ 29,90']];
const NC = touch ? 34 : 64;
const cl = []; let html = '';
for (let i = 0; i < NC; i++) { const m = MSG[i % MSG.length]; const a = rnd() * Math.PI * 2, r = 120 + rnd() * 900; cl.push({ x: Math.cos(a) * r * (MOB ? 0.55 : 1.4), y: Math.sin(a) * r * (MOB ? 1.1 : 0.8), z: -200 - (i / NC) * 5200 - rnd() * 200 }); html += `<div class="nc"><div class="ic"><img src="img/logo.svg" alt=""></div><div class="nt"><b>${m[0]}</b><small>${m[1]}</small></div></div>`; }
$('#cloud').innerHTML = html;
const ncs = $$('#cloud .nc');
const cloud = (p) => {
  const open = ease(p / 0.14);
  const ix = (1 - open) * 14, iy = (1 - open) * 14;
  $('#cloud').style.clipPath = `inset(${iy}% ${ix}% round ${(1 - open) * 18}px)`;
  const cam = p * 5600;
  ncs.forEach((n, i) => {
    const c = cl[i]; const z = c.z + cam;
    const vis = z < 520 && z > -4200 && p > 0.001;
    n.style.visibility = vis ? 'visible' : 'hidden';
    if (!vis) return;
    n.style.opacity = clamp((z + 4200) / 1400) * clamp((520 - z) / 300);
    n.style.transform = `translate(-50%,-50%) translate3d(${c.x}px,${c.y}px,${z}px)`;
  });
  $('#nuvemT').style.opacity = ease((p - 0.72) / 0.12) * (1 - ease((p - 0.93) / 0.07));
};
if (!reduce) ScrollTrigger.create({ trigger: '#nuvem', start: 'top top', end: MOB ? '+=230%' : '+=320%', pin: true, scrub: true, onUpdate: (s) => cloud(s.progress) });
cloud(reduce ? 0.8 : 0);

/* ---------------- Manifesto: máquina de escrever na rolagem ---------------- */
const L1 = 'Menos taxas escondidas, ', L2 = 'mais saques na hora.';
const mf = $('#mf');
const words = (t, cls) => t.split(/(?<= )/).map((w) => `<b class="w">${[...w].map((c) => `<span class="${cls}">${c}</span>`).join('')}</b>`).join('');
mf.innerHTML = words(L1, '') + '<br>' + words(L2, 'g2') + '<i class="cur"></i>';
const chars = $$('#mf span'), cur = $('#mf .cur');
const boom = chars.map(() => [(rnd() - .5) * 900, (rnd() - .5) * 600, (rnd() - .5) * 720]);
const type = (p) => {
  const n = Math.round(clamp(p / 0.72) * chars.length);
  const ex = ease((p - 0.82) / 0.16);
  chars.forEach((c, i) => {
    c.classList.toggle('v', i < n);
    c.style.transform = ex ? `translate(${boom[i][0] * ex}px,${boom[i][1] * ex}px) rotate(${boom[i][2] * ex}deg)` : '';
    c.style.opacity = i < n ? 1 - ex : 0;
  });
  const last = chars[Math.max(0, n - 1)];
  if (last) last.after(cur);
  cur.style.opacity = ex ? 0 : '';
};
if (!reduce) ScrollTrigger.create({ trigger: '#manifesto', start: 'top top', end: MOB ? '+=220%' : '+=360%', pin: true, scrub: true, onUpdate: (s) => type(s.progress) });
type(reduce ? 0.75 : 0);

/* ---------------- Passos: cartas sobem e abrem em leque ---------------- */
const pcs = ['#pc1', '#pc2', '#pc3'].map((s) => $(s));
const fan = (p) => {
  const up = ease(p / 0.3), spread = ease((p - 0.32) / 0.35), out = ease((p - 0.86) / 0.14);
  const W = Math.min(innerWidth, 1100);
  pcs.forEach((c, i) => {
    const k = i - 1;
    const rise = i === 0 ? up : ease((p - 0.3 - i * 0.06) / 0.25);
    const m = innerWidth < 760;
    const x = m ? 0 : k * W * 0.2 * spread, rz = k * (m ? 2 : 9) * spread, y = (1 - rise) * innerHeight * 0.9 - out * innerHeight + (m ? k * innerHeight * 0.27 * spread : 0);
    c.style.transform = `translate(${x}px,${y + (m ? 0 : Math.abs(k) * 18 * spread)}px) rotate(${rz}deg) rotateY(${(1 - rise) * -25}deg)`;
    c.style.zIndex = i;
  });
};
if (!reduce) ScrollTrigger.create({ trigger: '#passos', start: 'top top', end: MOB ? '+=200%' : '+=240%', pin: true, scrub: true, onUpdate: (s) => fan(s.progress) });
fan(reduce ? 0.7 : 0);

/* ---------------- Prints entram pelo lado com leve giro; textos sobem com desfoque ---------------- */
$('#shotA').innerHTML = screen('dash'); $('#shotB').innerHTML = screen('chk'); $('#shotC').innerHTML = screen('plc');
if (!reduce) {
  $$('.rv').forEach((el) => gsap.to(el, { scrollTrigger: { trigger: el, start: 'top 88%', once: true }, opacity: 1, y: 0, filter: 'blur(0px)', duration: 1.1, ease: 'power3.out' }));
  $$('.shot').forEach((s) => { const side = +s.dataset.side; gsap.fromTo(s, { opacity: 0, x: side * 110, scale: .94, rotationY: side * -9, transformPerspective: 1400, filter: 'blur(10px)' }, { scrollTrigger: { trigger: s, start: 'top 82%', once: true }, opacity: 1, x: 0, scale: 1, rotationY: 0, filter: 'blur(0px)', duration: 1.3, ease: 'expo.out', clearProps: 'filter' }); });
}

/* ---------------- Celular: um dia de vendas simulado ---------------- */
const feed = $('#feed'); let minute = 7 * 60 + 58, sold = 0, started = false, sumAt = [8, 12, 16, 18, 20, 23], tickets = [97, 197, 47, 297, 1497, 67, 497];
const hhmm = (m) => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const note = (t, s, cls = '') => { const d = document.createElement('div'); d.className = 'nt ' + cls; d.innerHTML = `<div class="ic"><img src="img/logo.svg" alt=""></div><div><b></b><small></small></div>`; d.querySelector('b').textContent = t; d.querySelector('small').textContent = s; feed.prepend(d); while (feed.children.length > 6) feed.lastChild.remove(); };
const tick = () => {
  minute++; $('#clock').textContent = hhmm(minute);
  if (minute % 10 === 0) { const v = tickets[(minute / 10) % tickets.length]; sold += v; note('Venda aprovada!', 'Valor: ' + brl.format(v)); $('#sold').textContent = brl.format(sold); }
  if (minute % 60 === 0 && sumAt.includes(minute / 60 % 24)) note('Resumo das ' + hhmm(minute).slice(0, 2) + 'h', 'Você vendeu ' + brl.format(sold) + ' até agora', 'sum');
  if (minute === 14 * 60 + 5 || minute === 21 * 60 + 5) note('Saque concluído', brl.format(Math.round(sold * 0.6)) + ' caiu via Pix', 'sum');
  if (minute >= 23 * 60 + 59) { minute = 7 * 60 + 58; sold = 0; }
};
note('Venda aprovada!', 'Valor: R$ 97,00 · 02:14'); note('Venda aprovada!', 'Valor: R$ 197,00 · 05:41'); sold = 294; $('#sold').textContent = brl.format(sold);
ScrollTrigger.create({ trigger: '.phone', start: 'top 80%', onEnter: () => { if (!started && !reduce) { started = true; setInterval(tick, 1000 / 6); } } });

/* ---------------- Calculadora: números contam do zero ---------------- */
const TK = [19.9, 47, 97, 197, 497]; let tk = 97;
$('#chips').innerHTML = TK.map((v) => `<button type="button" data-v="${v}" class="${v === tk ? 'on' : ''}">${brl.format(v)}</button>`).join('');
const shown = { rec: 0 };
const calc = (animate) => {
  const fat = +$('#fat').value; $('#fatV').textContent = brl.format(fat);
  const n = fat / tk, a = fat - (fat * 0.0399 + n * 1), m = fat - (fat * 0.0699 + n * 2.49);
  $('#vA').textContent = brl.format(a); $('#vM').textContent = brl.format(m);
  $('#bA').style.width = '100%'; $('#bM').style.width = (m / a * 100).toFixed(1) + '%';
  gsap.to(shown, { rec: a, duration: animate ? 1.6 : .4, ease: 'power2.out', onUpdate: () => { $('#rec').textContent = brl.format(shown.rec); } });
};
$('#chips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; tk = +b.dataset.v; $$('#chips button').forEach((x) => x.classList.toggle('on', x === b)); calc(); });
$('#fat').addEventListener('input', () => calc());
$('#fatV').textContent = brl.format(+$('#fat').value);
ScrollTrigger.create({ trigger: '#calc', start: 'top 78%', once: true, onEnter: () => calc(true) });

/* ---------------- Faixas de integrações ---------------- */
const I1 = ['Meta Pixel', 'Google Ads', 'TikTok Pixel', 'Kwai', 'UTMify', 'Webhook', 'API'], I2 = ['WhatsApp', 'ActiveCampaign', 'Área de membros', 'Nota fiscal', 'E-mail', 'Zapier', 'Pix Automático'];
const fill = (el, arr) => { const one = arr.map((x) => `<span>${x}</span>`).join(''); el.innerHTML = one + one + one + one; };
fill($('#mq1'), I1); fill($('#mq2'), I2);

/* ---------------- Rodapé: rastro de brasas que segue o mouse ---------------- */
const tr = $('#trail'), tc = tr.getContext('2d'); const em = []; let TW, TH;
const tsz = () => { const d = Math.min(devicePixelRatio, 2); TW = tr.clientWidth; TH = tr.clientHeight; tr.width = TW * d; tr.height = TH * d; tc.setTransform(d, 0, 0, d, 0, 0); };
const tro = new ResizeObserver(tsz); tro.observe(tr);
$('footer').addEventListener('pointermove', (e) => { if (reduce) return; const r = tr.getBoundingClientRect(); for (let k = 0; k < 3; k++) em.push({ x: e.clientX - r.left + (Math.random() - .5) * 10, y: e.clientY - r.top, vx: (Math.random() - .5) * .8, vy: -Math.random() * 1.4 - .3, l: 1, s: 3 + Math.floor(Math.random() * 3) }); });
const trail = () => { tc.clearRect(0, 0, TW, TH); for (let i = em.length - 1; i >= 0; i--) { const e = em[i]; e.x += e.vx; e.y += e.vy; e.l -= .02; if (e.l <= 0) { em.splice(i, 1); continue; } const s = e.s; tc.fillStyle = `rgba(${240},${150 + 90 * e.l | 0},${60 * e.l | 0},${e.l})`; tc.fillRect(Math.round(e.x / s) * s, Math.round(e.y / s) * s, s, s); } requestAnimationFrame(trail); };
trail();

addEventListener('load', () => ScrollTrigger.refresh());
/* placas dos deuses */
(() => {
  const P = [['Hermes', 'R$ 10 mil'], ['Apolo', 'R$ 100 mil'], ['Atena', 'R$ 500 mil'], ['Poseidon', 'R$ 1 milhão'], ['Hades', 'R$ 5 milhões'], ['Zeus', 'R$ 10 milhões']];
  const tr = $('#plTrack'); if (!tr) return;
  tr.innerHTML = P.map((p, i) => `<div class="pl-card"><img src="img/placas/p${i + 1}.webp" alt="Placa ${p[0]}, ${p[1]}"></div>`).join('');
  $('#plDots').innerHTML = P.map(() => '<i></i>').join('');
  const cards = $$('#plTrack .pl-card'), dots = $$('#plDots i');
  let cur = -1, last = 0;
  const place = (p) => {
    last = p;
    const f = p * (P.length - 1), w = tr.offsetHeight * 0.714;
    cards.forEach((c, i) => {
      const d = i - f, a = Math.abs(d);
      const x = d * w * 0.95, z = -a * 260, ry = Math.max(-55, Math.min(55, -d * 32));
      c.style.transform = `translateX(${x}px) translateZ(${z}px) rotateY(${ry}deg)`;
      c.style.opacity = Math.max(0, 1 - a * 0.38);
      c.style.filter = `brightness(${Math.max(.35, 1 - a * .4)})`;
      c.style.zIndex = 10 - Math.round(a);
    });
    const k = Math.round(f);
    if (k !== cur) { cur = k; $('#plN').textContent = P[k][0]; $('#plV').textContent = P[k][1]; dots.forEach((d, i) => d.classList.toggle('on', i === k)); }
  };
  place(0);
  if (!reduce) ScrollTrigger.create({ trigger: '#placas', start: 'top top', end: MOB ? '+=260%' : '+=360%', pin: true, scrub: true, onUpdate: (s) => place(s.progress) });
  addEventListener('resize', () => place(last));
})();

if (window.ScrollTrigger) { ScrollTrigger.sort(); ScrollTrigger.refresh(); }
}
