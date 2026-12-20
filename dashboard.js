(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const NS = 'http://www.w3.org/2000/svg';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let user; try { user = JSON.parse(localStorage.getItem('ath_user')) } catch { }
  if (!user) { location.replace('entrar.html'); return; }

  /* ---------- usuário ---------- */
  const ini = s => s.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'AP';
  $('#avatar').textContent = ini(user.nome);
  $('#meName').textContent = user.nome; $('#meMail').textContent = user.email;
  $('#bizName').textContent = user.negocio || 'Meu negócio'; $('#bizAv').textContent = ini(user.negocio || 'Meu negócio');
  if (user.novo) {
    $('#welcome').hidden = false;
    $('#wTitle').textContent = `${user.nome.split(' ')[0]}, sua conta está pronta.`;
  }
  $('#wClose').onclick = () => { $('#welcome').remove(); user.novo = false; localStorage.setItem('ath_user', JSON.stringify(user)); };

  /* ---------- formatação ---------- */
  const brl = (v, dec = 0) => 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const num = v => Math.round(v).toLocaleString('pt-BR');
  const now = () => { const d = new Date(); return d.toLocaleDateString('pt-BR') + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
  function count(el, to, fmt, dur = 1400) {
    if (reduce) { el.innerHTML = fmt(to); return; }
    const from = el._v || 0, t0 = performance.now();
    const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 4); el.innerHTML = fmt(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); else el._v = to; };
    requestAnimationFrame(step);
  }
  const rnd = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const el = (tag, at = {}, p) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (p) p.appendChild(e); return e; };

  /* ---------- dados ---------- */
  const produtos = [['Mentoria Black', .465], ['Curso Escala', .271], ['Comunidade VIP', .152], ['E-book Tráfego', .072], ['Workshop Ao Vivo', .040]];
  const estados = [['SP', 121430], ['RJ', 58200], ['MG', 44910], ['PR', 31020], ['BA', 22480], ['RS', 19330]];
  const afiliados = [['Lucas Carvalho', 24380], ['Ana Martins', 19120], ['Thiago Souza', 12640], ['Bruna Reis', 9870], ['Gui Ferraz', 7210]];
  produtos.forEach(([n]) => $('#fProd').insertAdjacentHTML('beforeend', `<option>${n}</option>`));

  function data() {
    const per = +$('#fPer').value, prod = $('#fProd').selectedIndex;
    const share = prod ? produtos[prod - 1][1] : 1;
    const usd = $('#fMoeda').selectedIndex === 1 ? 1 / 5.4 : 1;
    const f = (per / 30) * share * usd;
    const n = per === 1 ? 24 : per;
    const r = rnd(per * 31 + prod * 7 + 3);
    const series = Array.from({ length: n }, (_, i) => { const t = i / (n - 1); return 0.45 + 0.16 * Math.sin(t * 7) + t * t * 1.1 + r() * 0.22; });
    const total = 362480 * f;
    const s = series.reduce((a, b) => a + b, 0);
    return {
      per, n, usd, cur: usd < 1 ? 'US$ ' : 'R$ ',
      vendas: total, qtd: 1284 * (per / 30) * share, saldo: 48210 * usd * (prod ? share : 1), liq: 331940.2 * f,
      series: series.map(v => v / s * total * .916)
    };
  }
  const money = (d, dec = 0) => v => d.cur + v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });

  /* ---------- KPIs ---------- */
  function kpis(d) {
    count($('[data-k=vendas]'), d.vendas, money(d));
    count($('[data-k=qtd]'), d.qtd, num);
    count($('[data-k=saldo]'), d.saldo, money(d));
    count($('#liq'), d.liq, v => { const [a, b] = v.toFixed(2).split('.'); return d.cur + (+a).toLocaleString('pt-BR') + `<small>,${b}</small>`; });
    $('#kUp2').textContent = `▲ 12% · ticket ${d.cur}${Math.round(d.vendas / Math.max(d.qtd, 1))}`;
    $('#upd').textContent = 'Última atualização: ' + now();
    // sparkline
    const sp = $('#spark'); sp.innerHTML = '';
    const pts = d.series.slice(-16), mx = Math.max(...pts), mn = Math.min(...pts);
    const P = pts.map((v, i) => [i / (pts.length - 1) * 128 + 1, 46 - (v - mn) / (mx - mn || 1) * 34]);
    const g = el('linearGradient', { id: 'spg', x1: 0, y1: 0, x2: 0, y2: 1 }, el('defs', {}, sp));
    el('stop', { offset: 0, 'stop-color': '#D9A84E', 'stop-opacity': .35 }, g); el('stop', { offset: 1, 'stop-color': '#D9A84E', 'stop-opacity': 0 }, g);
    el('path', { d: 'M' + P.map(p => p.join(',')).join('L') + 'L129,52L1,52Z', fill: 'url(#spg)' }, sp);
    drawLine(el('path', { d: 'M' + P.map(p => p.join(',')).join('L'), fill: 'none', stroke: '#D9A84E', 'stroke-width': 1.6 }, sp), 1200);
    // barras
    const bs = $('#bars'); bs.innerHTML = '';
    const r = rnd(d.per + 9);
    for (let i = 0; i < 14; i++) {
      const h = 14 + i * 2.2 + r() * 10, last = i === 13;
      const b = el('rect', { x: i * 9.3, y: 52 - h, width: 6, height: h, rx: 2, fill: last ? '#D9A84E' : '#2a2620' }, bs);
      if (!reduce) b.animate([{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { duration: 700, delay: i * 45, easing: 'cubic-bezier(.3,.8,.2,1)', fill: 'backwards' });
      b.style.transformOrigin = 'bottom'; b.style.transformBox = 'fill-box';
    }
  }
  function drawLine(p, dur) {
    if (reduce) return;
    const L = p.getTotalLength(); p.style.strokeDasharray = L; p.style.strokeDashoffset = L;
    p.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: dur, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' });
  }

  /* ---------- gráfico de área ---------- */
  let lastD;
  function area(d, animate = true) {
    lastD = d;
    const sv = $('#area'); sv.innerHTML = '';
    const W = sv.clientWidth, H = sv.clientHeight; sv.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const left = 56, bottom = 34, top = 10, cw = W - left, ch = H - bottom - top;
    const mx = Math.max(...d.series) * 1.08;
    const step = mx > 40000 ? 20000 : mx > 8000 ? 5000 : mx > 2000 ? 1000 : mx > 400 ? 200 : 50;
    const defs = el('defs', {}, sv);
    const g = el('linearGradient', { id: 'ag', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#D9A84E', 'stop-opacity': .38 }, g); el('stop', { offset: .7, 'stop-color': '#8C6420', 'stop-opacity': .06 }, g); el('stop', { offset: 1, 'stop-color': '#8C6420', 'stop-opacity': 0 }, g);
    for (let v = step; v < mx; v += step) {
      const y = top + ch - v / mx * ch;
      el('line', { x1: left, x2: W, y1: y, y2: y, stroke: '#1d1d20' }, sv);
      const t = el('text', { x: 0, y: y + 4, fill: '#7d776c', 'font-size': 11, 'font-family': 'JetBrains Mono' }, sv);
      t.textContent = d.cur + (v >= 1000 ? (v / 1000) + 'k' : v);
    }
    const P = d.series.map((v, i) => [left + 4 + i / (d.n - 1) * (cw - 8), top + ch - v / mx * ch]);
    const line = 'M' + P.map(p => p.map(n => n.toFixed(1)).join(',')).join('L');
    const ap = el('path', { d: line + `L${P[P.length - 1][0]},${top + ch}L${P[0][0]},${top + ch}Z`, fill: 'url(#ag)' }, sv);
    const lp = el('path', { d: line, fill: 'none', stroke: '#D9A84E', 'stroke-width': 2, 'stroke-linejoin': 'round' }, sv);
    // rótulos do eixo x
    const labels = W < 500 ? 5 : 8, today = new Date();
    for (let k = 0; k < labels; k++) {
      const i = Math.round(k / (labels - 1) * (d.n - 1)), x = P[i][0];
      const t = el('text', { x, y: H - 8, fill: '#7d776c', 'font-size': 11, 'font-family': 'JetBrains Mono', 'text-anchor': k === 0 ? 'start' : k === labels - 1 ? 'end' : 'middle' }, sv);
      if (d.per === 1) t.textContent = String(i).padStart(2, '0') + 'h';
      else { const dt = new Date(today); dt.setDate(today.getDate() - (d.n - 1 - i)); t.textContent = dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); }
    }
    // tooltip
    const hl = el('line', { y1: top, y2: top + ch, stroke: '#D9A84E', 'stroke-opacity': .35, 'stroke-dasharray': '3 4', opacity: 0 }, sv);
    const dot = el('circle', { r: 5, fill: '#0A0A0B', stroke: '#F3DCA4', 'stroke-width': 2, opacity: 0 }, sv);
    const tip = el('g', { opacity: 0 }, sv);
    el('rect', { width: 132, height: 44, rx: 10, fill: '#1b1a18', stroke: '#3a3121' }, tip);
    const t1 = el('text', { x: 12, y: 18, fill: '#a59f93', 'font-size': 11, 'font-family': 'Inter' }, tip);
    const t2 = el('text', { x: 12, y: 35, fill: '#F3DCA4', 'font-size': 13, 'font-family': 'JetBrains Mono' }, tip);
    sv.onpointermove = e => {
      const r = sv.getBoundingClientRect(), x = e.clientX - r.left;
      let i = Math.round((x - left - 4) / (cw - 8) * (d.n - 1)); i = Math.max(0, Math.min(d.n - 1, i));
      const [px, py] = P[i];
      hl.setAttribute('x1', px); hl.setAttribute('x2', px); hl.setAttribute('opacity', 1);
      dot.setAttribute('cx', px); dot.setAttribute('cy', py); dot.setAttribute('opacity', 1);
      const tx = px + 150 > W ? px - 144 : px + 12, ty = Math.max(top, py - 54);
      tip.setAttribute('transform', `translate(${tx},${ty})`); tip.setAttribute('opacity', 1);
      if (d.per === 1) t1.textContent = `Hoje, ${String(i).padStart(2, '0')}h`;
      else { const dt = new Date(); dt.setDate(dt.getDate() - (d.n - 1 - i)); t1.textContent = dt.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }); }
      t2.textContent = money(d, 2)(d.series[i]);
    };
    sv.onpointerleave = () => [hl, dot, tip].forEach(n => n.setAttribute('opacity', 0));
    if (animate) { drawLine(lp, 1600); if (!reduce) ap.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1200, delay: 500, fill: 'backwards' }); }
  }
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => lastD && area(lastD, false), 120); });

  /* ---------- produtos, estados, afiliados ---------- */
  function lists(d) {
    const tot = d.vendas / (d.per / 30) / ($('#fProd').selectedIndex ? produtos[$('#fProd').selectedIndex - 1][1] : 1) * (d.per / 30);
    $('#prod').innerHTML = produtos.map(([n, s], i) => `<div><div class="r"><span>${n}</span><span>${money(d)(tot * s)}</span></div><div class="track ${i ? 'dim' : ''}"><i data-w="${s / produtos[0][1] * 46}"></i></div></div>`).join('');
    const f = d.per / 30 * d.usd;
    $('#uf').innerHTML = estados.map(([u, v]) => `<div class="r"><b>${u}</b><div class="track"><i data-w="${v / estados[0][1] * 100}"></i></div><span>${money(d)(v * f)}</span></div>`).join('');
    $('#aff').innerHTML = afiliados.map(([n, v], i) => `<div class="r"><span class="n">${i + 1}</span><span class="av">${ini(n)}</span><span>${n}</span><span>${money(d)(v * f)}</span></div>`).join('');
    requestAnimationFrame(() => requestAnimationFrame(() => $$('.track i[data-w]').forEach(i => i.style.width = i.dataset.w + '%')));
  }

  /* ---------- mapa de calor ---------- */
  function heat() {
    const hm = $('#hm'), dias = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'], r = rnd(77);
    let h = '';
    dias.forEach((dname, di) => {
      h += `<small>${dname}</small>`;
      for (let hr = 0; hr < 24; hr++) {
        let v = hr < 7 ? .08 + r() * .1 : hr < 11 ? .2 + r() * .25 : hr < 19 ? .45 + r() * .35 : .7 + r() * .3;
        if (hr >= 20 && hr <= 22) v = Math.min(1, v + .2);
        if (di >= 5 && hr < 12) v *= .7;
        const c = `rgba(${Math.round(40 + v * 177)},${Math.round(34 + v * 134)},${Math.round(22 + v * 56)},${.5 + v * .5})`;
        h += `<b style="--c:${c}" title="${dname} ${String(hr).padStart(2, '0')}h · ${Math.round(v * 62)} vendas"></b>`;
      }
    });
    h += '<span></span>' + Array.from({ length: 24 }, (_, i) => `<span class="x">${i % 3 === 0 ? String(i).padStart(2, '0') : ''}</span>`).join('');
    hm.innerHTML = h;
    $$('b', hm).forEach((b, i) => setTimeout(() => { b.style.background = b.style.getPropertyValue('--c'); b.classList.add('in'); }, reduce ? 0 : 300 + (i % 24) * 28 + Math.floor(i / 24) * 40));
  }

  /* ---------- rosca e medidor ---------- */
  function donut(d) {
    const sv = $('#donut'); sv.innerHTML = '';
    const parts = [['Pix', 68, '#E2B35E'], ['Cartão', 27, '#8C6420'], ['Boleto', 5, '#3a342a']];
    const R = 82, C = 2 * Math.PI * R; let off = 0;
    el('circle', { cx: 100, cy: 100, r: R, fill: 'none', stroke: '#1a1a1d', 'stroke-width': 18 }, sv);
    parts.forEach(([, p, c], i) => {
      const len = C * p / 100 - 3;
      const s = el('circle', { cx: 100, cy: 100, r: R, fill: 'none', stroke: c, 'stroke-width': 18, 'stroke-dasharray': `${len} ${C}`, 'stroke-dashoffset': -off, transform: 'rotate(-90 100 100)' }, sv);
      if (!reduce) s.animate([{ strokeDasharray: `0 ${C}` }, { strokeDasharray: `${len} ${C}` }], { duration: 900, delay: 300 + i * 350, easing: 'cubic-bezier(.3,.8,.2,1)', fill: 'backwards' });
      off += C * p / 100;
    });
    const t = el('text', { x: 100, y: 104, 'text-anchor': 'middle', fill: '#EFE9DD', 'font-size': 28, 'font-family': 'Cinzel' }, sv); t.textContent = num(d.qtd);
    const s = el('text', { x: 100, y: 128, 'text-anchor': 'middle', fill: '#8f897e', 'font-size': 12, 'font-family': 'Inter' }, sv); s.textContent = 'vendas';
    $('#leg').innerHTML = parts.map(([n, p, c]) => `<div><i style="background:${c}"></i><span>${n}</span><span>${p}%</span></div>`).join('');
  }
  function gauge() {
    const sv = $('#gauge'); sv.innerHTML = '';
    const defs = el('defs', {}, sv), g = el('linearGradient', { id: 'gg', x1: 0, y1: 0, x2: 1, y2: 0 }, defs);
    el('stop', { offset: 0, 'stop-color': '#8C6420' }, g); el('stop', { offset: .6, 'stop-color': '#D9A84E' }, g); el('stop', { offset: 1, 'stop-color': '#F3DCA4' }, g);
    const d = 'M24,124 A96,96 0 0 1 216,124';
    el('path', { d, fill: 'none', stroke: '#1d1d20', 'stroke-width': 14, 'stroke-linecap': 'round' }, sv);
    const p = el('path', { d, fill: 'none', stroke: 'url(#gg)', 'stroke-width': 14, 'stroke-linecap': 'round' }, sv);
    const L = p.getTotalLength(), v = .978;
    p.style.strokeDasharray = `${L * v} ${L}`;
    if (!reduce) p.animate([{ strokeDasharray: `0 ${L}` }, { strokeDasharray: `${L * v} ${L}` }], { duration: 1600, delay: 400, easing: 'cubic-bezier(.3,.8,.2,1)', fill: 'backwards' });
    const t = el('text', { x: 120, y: 104, 'text-anchor': 'middle', fill: '#EFE9DD', 'font-size': 38, 'font-family': 'Cinzel' }, sv);
    count(t, 97.8, x => x.toFixed(1).replace('.', ',') + '%', 1600);
    const s = el('text', { x: 120, y: 128, 'text-anchor': 'middle', fill: '#8f897e', 'font-size': 13, 'font-family': 'Inter' }, sv); s.textContent = 'aprovação geral';
  }

  /* ---------- faturamento / placa ---------- */
  function fat() {
    count($('#fatV'), 362480, v => brl(v));
    count($('#fatP'), 72, v => Math.round(v) + '%');
    setTimeout(() => $('#fatBar').style.width = '72%', 200);
  }

  /* ---------- render ---------- */
  function render(anim = true) { const d = data(); kpis(d); area(d, anim); lists(d); donut(d); }

  /* ---------- entrada ---------- */
  const fromAuth = sessionStorage.getItem('ath_enter'); sessionStorage.removeItem('ath_enter');
  if (fromAuth && !reduce) document.body.classList.add('entering');
  const rv = $$('.rv');
  rv.forEach((n, i) => setTimeout(() => n.classList.add('in'), reduce ? 0 : (fromAuth ? 450 : 50) + i * 90));
  setTimeout(() => { render(); heat(); gauge(); fat(); }, reduce ? 0 : (fromAuth ? 650 : 200));
  if (fromAuth) setTimeout(() => toast(user.novo ? 'Conta criada. Bem-vindo ao Athenys Pay.' : `Bem-vindo de volta, ${user.nome.split(' ')[0]}.`), 1300);

  /* ---------- filtros ---------- */
  ['#fPer', '#fProd', '#fMoeda'].forEach(s => $(s).onchange = () => render());
  $('#refresh').onclick = e => { const b = e.currentTarget; b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin'); render(); toast('Dados atualizados'); };

  /* ---------- toast ---------- */
  let tt;
  function toast(msg) { $('#toastT').textContent = msg; $('#toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), 2800); }

  /* ---------- menus ---------- */
  const closePops = () => $$('.pop').forEach(p => p.classList.remove('on'));
  $('#avatar').onclick = e => { e.stopPropagation(); const on = $('#mepop').classList.contains('on'); closePops(); $('#mepop').classList.toggle('on', !on); };
  $('#bell').onclick = e => {
    e.stopPropagation(); const on = $('#notif').classList.contains('on'); closePops();
    $('#notif').innerHTML = [['Venda aprovada · Pix', 'Mentoria Black · R$ 997,00 · agora'], ['Saque concluído', 'R$ 12.480,00 · há 2 h'], ['Nova conquista perto', 'Faltam R$ 137.520 para a placa Talento']].map(([a, b]) => `<div class="n"><i></i><div><b>${a}</b><small>${b}</small></div></div>`).join('');
    $('#notif').classList.toggle('on', !on); $('#bell .dot').remove?.();
  };
  document.addEventListener('click', e => { if (!e.target.closest('.pop')) closePops(); });
  $('#logout').onclick = () => { localStorage.removeItem('ath_user'); location.href = 'entrar.html'; };
  $('#tog').onclick = e => { e.currentTarget.classList.toggle('off'); toast(e.currentTarget.classList.contains('off') ? 'Valores ocultos' : 'Valores visíveis'); $$('.v,.big,#fatV').forEach(n => n.style.filter = e.currentTarget.classList.contains('off') ? 'blur(9px)' : ''); };
  $('#menu').onclick = () => document.body.classList.add('nav');
  $('#scrim').onclick = () => document.body.classList.remove('nav');

  /* ---------- navegação ---------- */
  const showPage = name => {
    $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.p === name));
    document.body.classList.toggle('sub', name !== 'Dashboard');
    $('#emptyT').textContent = name; document.body.classList.remove('nav'); closePops();
    scrollTo({ top: 0 });
    if (name === 'Dashboard') setTimeout(() => render(), 30);
  };
  document.addEventListener('click', e => { const a = e.target.closest('[data-p]'); if (!a) return; e.preventDefault(); showPage(a.dataset.p); });
  $('#backDash').onclick = () => showPage('Dashboard');

  /* ---------- saque ---------- */
  const modal = $('#modal');
  $('#sacar').onclick = () => {
    const d = data();
    $('#mAmt').value = money(d, 2)(d.saldo); $('#mForm').hidden = false; $('#mOk').hidden = true;
    modal.classList.add('on'); setTimeout(() => $('#mAmt').select(), 50);
  };
  const closeM = () => modal.classList.remove('on');
  $('#mNo').onclick = closeM; $('#mDone').onclick = closeM;
  modal.onclick = e => { if (e.target === modal) closeM(); };
  addEventListener('keydown', e => { if (e.key === 'Escape') { closeM(); closePops(); document.body.classList.remove('nav'); } });
  $('#mYes').onclick = () => {
    const amt = $('#mAmt').value;
    $('#mForm').hidden = true; $('#mOk').hidden = false; $('#mOkT').textContent = `${amt} a caminho da sua conta.`;
    const k = $('[data-k=saldo]'); k._v = 0; k.innerHTML = data().cur + '0';
  };
})();
