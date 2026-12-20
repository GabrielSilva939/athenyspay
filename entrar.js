(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- se já está logado, vai direto ---------- */
  const store = {
    get user() { try { return JSON.parse(localStorage.getItem('ath_user')) } catch { return null } },
    set user(v) { localStorage.setItem('ath_user', JSON.stringify(v)) },
    get accounts() { try { return JSON.parse(localStorage.getItem('ath_accounts')) || {} } catch { return {} } },
    set accounts(v) { localStorage.setItem('ath_accounts', JSON.stringify(v)) }
  };

  /* ---------- letras da marca ---------- */
  $$('.word').forEach(w => {
    const t = w.dataset.word || w.textContent;
    w.innerHTML = [...t].map((c, i) => `<span style="--i:${i}">${c === ' ' ? '&nbsp;' : c}</span>`).join('')
      .replace(/(<span[^>]*>P<\/span><span[^>]*>A<\/span><span[^>]*>Y<\/span>)/, '<em>$1</em>');
  });

  /* ---------- intro ---------- */
  const heroMark = $('#heroMark');
  const seen = sessionStorage.getItem('ath_intro');
  const finish = (instant) => {
    if (document.body.classList.contains('ready')) return;
    document.body.classList.add('ready');
    sessionStorage.setItem('ath_intro', '1');
    heroMark.classList.add(instant ? 'lit' : 'done');
    if (!instant) setDone(heroMark);
    startFeed();
  };
  function setDone(m) {
    m.querySelector('.col').style.clipPath = 'inset(42% 0 0 0)';
    Object.assign(m.querySelector('.fl').style, { transform: 'none', opacity: 1, filter: 'none' });
    const g = m.querySelector('.glow');
    Object.assign(g.style, { opacity: 1, transform: 'translate(-50%,-50%)', animation: 'breathe 3.2s ease-in-out infinite' });
    m.querySelector('.fl-wrap').style.animation = 'flicker 2.6s ease-in-out infinite';
  }
  if (seen || reduce) { $('#intro').remove(); finish(true); }
  else {
    setTimeout(() => finish(false), 2700);
    $('#skip').onclick = () => finish(false);
  }

  /* ---------- brasas ---------- */
  const cv = $('#embers'), cx = cv.getContext('2d');
  let W, H, DPR, parts = [];
  const size = () => { DPR = Math.min(devicePixelRatio || 1, 2); W = cv.width = innerWidth * DPR; H = cv.height = innerHeight * DPR; };
  size(); addEventListener('resize', size);
  const src = () => {
    const r = heroMark.getBoundingClientRect();
    return { x: (r.left + r.width / 2) * DPR, y: (r.top + r.height * .25) * DPR, w: r.width * .5 * DPR };
  };
  function spawn() {
    const s = src();
    parts.push({ x: s.x + (Math.random() - .5) * s.w, y: s.y, vx: (Math.random() - .5) * .5 * DPR, vy: -(0.5 + Math.random() * 1.3) * DPR, r: (0.6 + Math.random() * 1.6) * DPR, life: 1, d: 0.004 + Math.random() * 0.008, ph: Math.random() * 6 });
  }
  function tick() {
    cx.clearRect(0, 0, W, H);
    if (document.body.classList.contains('ready') && parts.length < 70 && Math.random() < .5) spawn();
    cx.globalCompositeOperation = 'lighter';
    parts = parts.filter(p => {
      p.ph += .05; p.x += p.vx + Math.sin(p.ph) * .35 * DPR; p.y += p.vy; p.life -= p.d;
      if (p.life <= 0) return false;
      const a = p.life * .9;
      const g = cx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 4);
      g.addColorStop(0, `rgba(255,236,190,${a})`); g.addColorStop(.35, `rgba(217,168,78,${a * .6})`); g.addColorStop(1, 'rgba(140,100,32,0)');
      cx.fillStyle = g; cx.beginPath(); cx.arc(p.x, p.y, p.r * 4, 0, 7); cx.fill();
      return true;
    });
    requestAnimationFrame(tick);
  }
  if (!reduce) tick();

  /* ---------- notificações de venda ---------- */
  const sales = [
    ['Venda aprovada · Pix', 'Mentoria Black · R$ 997,00'],
    ['Venda aprovada · Cartão 12x', 'Curso Escala · R$ 1.497,00'],
    ['Saque concluído', 'R$ 12.480,00 caiu na sua conta'],
    ['Venda aprovada · Pix', 'Comunidade VIP · R$ 49,90'],
    ['Assinatura renovada', 'Plano Anual · R$ 297,00']
  ];
  function startFeed() {
    const feed = $('#feed'); let i = 0, cur;
    const show = () => {
      const [t, s] = sales[i++ % sales.length];
      const n = document.createElement('div'); n.className = 'nt';
      n.innerHTML = `<span class="ic"><i></i></span><span><b>${t}</b><small>${s}</small></span><time>agora</time>`;
      feed.appendChild(n); requestAnimationFrame(() => requestAnimationFrame(() => n.classList.add('on')));
      if (cur) { const o = cur; o.classList.add('off'); setTimeout(() => o.remove(), 700); }
      cur = n;
    };
    setTimeout(show, 900); setInterval(show, 3400);
  }

  /* ---------- abas ---------- */
  const tabs = $('#tabs');
  let current = 'login';
  function go(name) {
    if (name === current) return;
    const order = ['esqueci', 'login', 'cadastro'];
    const dx = order.indexOf(name) > order.indexOf(current) ? '18px' : '-18px';
    $$('.view').forEach(v => v.classList.remove('on'));
    const v = $('#v-' + name); v.style.setProperty('--dx', dx); v.classList.add('on');
    current = name;
    tabs.dataset.on = name === 'cadastro' ? 'cadastro' : 'login';
    $$('button', tabs).forEach(b => b.classList.toggle('on', b.dataset.tab === tabs.dataset.on));
    tabs.style.visibility = name === 'esqueci' ? 'hidden' : '';
    history.replaceState(null, '', name === 'login' ? location.pathname : '#' + name);
    const first = $('input', v); if (first && matchMedia('(min-width:901px)').matches) setTimeout(() => first.focus(), 60);
  }
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-tab],[data-go]'); if (!t) return;
    go(t.dataset.tab || t.dataset.go);
  });
  if (location.hash === '#cadastro') go('cadastro');
  if (location.hash === '#esqueci') go('esqueci');

  /* ---------- mostrar senha ---------- */
  $$('.eye').forEach(b => b.onclick = () => {
    const i = b.previousElementSibling.previousElementSibling;
    i.type = i.type === 'password' ? 'text' : 'password';
    b.textContent = i.type === 'password' ? '👁' : '🙈';
  });

  /* ---------- máscaras ---------- */
  const digits = v => v.replace(/\D/g, '');
  $('#cd').addEventListener('input', e => {
    let d = digits(e.target.value).slice(0, 14);
    e.target.value = d.length <= 11
      ? d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2')
      : d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
  });
  $('#ct').addEventListener('input', e => {
    const d = digits(e.target.value).slice(0, 11);
    e.target.value = d.replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{5})(\d)/, '$1-$2');
  });

  /* ---------- força da senha ---------- */
  $('#cp').addEventListener('input', e => {
    const v = e.target.value; let s = 0;
    if (v.length >= 8) s++; if (/[A-Z]/.test(v) && /[a-z]/.test(v)) s++; if (/\d/.test(v)) s++; if (/[^A-Za-z0-9]/.test(v) || v.length >= 12) s++;
    if (!v) s = 0;
    $('#meter').dataset.s = s;
    $('#mt').textContent = ['Força', 'Fraca', 'Média', 'Boa', 'Forte'][s];
  });

  /* ---------- validação ---------- */
  const rules = {
    le: v => /^\S+@\S+\.\S+$/.test(v), lp: v => v.length >= 6, fe: v => /^\S+@\S+\.\S+$/.test(v),
    cn: v => v.trim().split(/\s+/).length >= 2, ce: v => /^\S+@\S+\.\S+$/.test(v),
    cd: v => [11, 14].includes(digits(v).length), ct: v => digits(v).length >= 10,
    cp: v => v.length >= 8, cb: v => v.trim().length >= 2
  };
  const check = ids => {
    let ok = true, firstBad;
    ids.forEach(id => {
      const el = $('#' + id), good = rules[id](el.value);
      el.closest('.f').classList.toggle('bad', !good);
      if (!good) { ok = false; firstBad = firstBad || el; }
    });
    if (firstBad) { firstBad.focus(); shake(firstBad.closest('.f')); }
    return ok;
  };
  Object.keys(rules).forEach(id => $('#' + id).addEventListener('input', e => {
    const f = e.target.closest('.f'); if (f.classList.contains('bad') && rules[id](e.target.value)) f.classList.remove('bad');
  }));
  function shake(el) { el.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }], { duration: 320 }); }
  const busy = (form, on) => { const b = $('.btn[type=submit]', form) || $('.btn', form); b.classList.toggle('busy', on); b.disabled = on; };

  /* ---------- login ---------- */
  $('#v-login').addEventListener('submit', e => {
    e.preventDefault();
    if (!check(['le', 'lp'])) return;
    const email = $('#le').value.trim().toLowerCase();
    const acc = store.accounts[email];
    busy(e.target, true);
    setTimeout(() => {
      const nome = acc ? acc.nome : email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      enter({ nome, email, negocio: acc ? acc.negocio : 'Meu negócio' }, `BEM-VINDO, ${nome.split(' ')[0].toUpperCase()}`);
    }, 900);
  });
  $('#demo').onclick = () => enter({ nome: 'Marina Souza', email: 'demo@athenyspay.com', negocio: 'Mentoria Black' }, 'BEM-VINDA, MARINA');

  /* ---------- cadastro em 2 etapas ---------- */
  const step = n => {
    $('#p1').classList.toggle('on', n === 1); $('#p2').classList.toggle('on', n === 2);
    $('#s2').classList.toggle('on', n === 2);
    $('#stepl').textContent = n === 1 ? 'Etapa 1 de 2 · Seus dados' : 'Etapa 2 de 2 · Seu negócio';
    if (n === 2) setTimeout(() => $('#cb').focus(), 60);
  };
  $('#next').onclick = () => { if (check(['cn', 'ce', 'cd', 'ct', 'cp'])) step(2); };
  $('#prev').onclick = () => step(1);
  $('#v-cadastro').addEventListener('submit', e => {
    e.preventDefault();
    if ($('#p1').classList.contains('on')) { $('#next').click(); return; }
    if (!check(['cb'])) return;
    if (!$('#terms').checked) { $('#termsl').classList.add('bad'); shake($('#termsl')); return; }
    $('#termsl').classList.remove('bad');
    const u = { nome: $('#cn').value.trim(), email: $('#ce').value.trim().toLowerCase(), negocio: $('#cb').value.trim(), segmento: $('#cs').value, faixa: $('#cf').value, novo: true };
    const accs = store.accounts; accs[u.email] = u; store.accounts = accs;
    busy(e.target, true);
    setTimeout(() => enter(u, `CONTA CRIADA · BEM-VINDO, ${u.nome.split(' ')[0].toUpperCase()}`), 1000);
  });
  $('#terms').onchange = () => $('#termsl').classList.remove('bad');

  /* ---------- esqueci ---------- */
  $('#v-esqueci').addEventListener('submit', e => {
    e.preventDefault(); if (!check(['fe'])) return;
    busy(e.target, true);
    setTimeout(() => { busy(e.target, false); $('#fp1').hidden = true; $('#fp2').hidden = false; $('#fpm').textContent = `Mandamos o link de recuperação para ${$('#fe').value.trim()}.`; }, 900);
  });

  /* ---------- acender e entrar ---------- */
  function enter(user, msg) {
    store.user = user;
    sessionStorage.setItem('ath_enter', '1');
    const ig = $('#ignite'); $('#igMsg').textContent = msg;
    ig.classList.add('go');
    const m = $('#igMark');
    requestAnimationFrame(() => m.classList.add('lit'));
    if (reduce) { location.href = 'dashboard.html'; return; }
    setTimeout(() => ig.classList.add('boom'), 2000);
    setTimeout(() => { location.href = 'dashboard.html'; }, 2950);
  }
})();
