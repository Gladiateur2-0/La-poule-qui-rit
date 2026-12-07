'use strict';
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let PRIX = 3000;
const fcfa = n => new Intl.NumberFormat('fr-FR').format(n).replace(/ | /g, ' ') + ' FCFA';
const pd = s => { const [y,m,d] = String(s).split('-').map(Number); return new Date(y, m-1, d); };
const fdate = s => s ? pd(s).toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric'}) : '—';
const fshort = s => s ? pd(s).toLocaleDateString('fr-FR',{weekday:'short',day:'numeric',month:'short'}) : '—';
const fts = t => new Date(t).toLocaleString('fr-FR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const plural = n => `${n} palette${n>1?'s':''}`;
const STAT = {attente:'En attente', acceptee:'Acceptée', livree:'Livrée', refusee:'Refusée'};
const pill = s => `<span class="pill p-${esc(s)}">${esc(STAT[s] || s)}</span>`;

async function api(path, body, method) {
  const r = await fetch('/api' + path, { method: method || (body ? 'POST' : 'GET'), headers: body ? {'Content-Type':'application/json'} : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.erreur || 'Erreur réseau'), { status: r.status });
  return j;
}
function toast(t) {
  const el = document.createElement('div'); el.className = 'toast'; el.textContent = t;
  $('toasts').append(el); setTimeout(() => { if (calm()) return el.remove(); el.classList.add('out'); el.addEventListener('animationend', () => el.remove()); }, 6000);
}
function sysNotif(t) {
  try { if ('Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification('La Poule Qui Rit', { body: t, icon: 'icone.png' }); } catch {}
}
function bip() {
  try { const a = new (window.AudioContext || window.webkitAudioContext)(); const o = a.createOscillator(), g = a.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(.15, a.currentTime); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + .4);
    o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + .4); } catch {}
}

let me = null, orders = [], notifs = [], filt = 'attente', es = null;

/* ================= MOTION ================= */
const RM = matchMedia('(prefers-reduced-motion: reduce)');
const calm = () => RM.matches;
const restart = (el, cls) => { if (!el || calm()) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
function tween(el, to, fmt, dur = 420) {
  const from = typeof el._v === 'number' ? el._v : to; el._v = to;
  cancelAnimationFrame(el._raf);
  if (calm() || from === to) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = now => { const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 4);
    el.textContent = fmt(Math.round(from + (to - from) * e)); if (p < 1) el._raf = requestAnimationFrame(step); };
  el._raf = requestAnimationFrame(step); restart(el, 'bump');
}
function segInd(seg) {
  let ind = seg.querySelector('.ind');
  if (!ind) { ind = document.createElement('span'); ind.className = 'ind'; seg.prepend(ind); seg.classList.add('has-ind'); }
  const b = seg.querySelector('button[aria-selected=true]'); if (!b || !b.offsetWidth) return;
  ind.style.width = b.offsetWidth + 'px'; ind.style.transform = `translateX(${b.offsetLeft}px)`;
}
addEventListener('resize', () => document.querySelectorAll('.seg').forEach(segInd));
function splitWords(el) { el.innerHTML = el.textContent.trim().split(/\s+/).map((w, i) => `<span class="w" style="--i:${i}">${esc(w)}</span>`).join(' '); }
function burst(from) {
  if (calm()) return;
  const r = from.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (let i = 0; i < 14; i++) {
    const e = document.createElement('span'); e.className = 'burst ' + ['', 'y', 'r'][i % 3];
    const a = (Math.PI * 2 * i) / 14 + Math.random() * .4, d = 80 + Math.random() * 90;
    e.style.cssText = `left:${cx}px;top:${cy}px;--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d - 40}px;--r:${Math.random() * 360 - 180}deg`;
    document.body.append(e); setTimeout(() => e.remove(), 900);
  }
}
const io = 'IntersectionObserver' in window ? new IntersectionObserver(xs => xs.forEach(x => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { threshold: .12 }) : null;
document.querySelectorAll('.reveal').forEach(el => io ? io.observe(el) : el.classList.add('in'));
const seen = new Map(); let firstPaint = true;
function motionClass(o, i) {
  const prev = seen.get(o.id); seen.set(o.id, o.statut);
  if (prev === undefined) return firstPaint ? ` enter" style="--i:${Math.min(i, 8)}` : ' arrive';
  if (prev !== o.statut) return ' changed';
  return '';
}
function collapse(el) {
  if (calm()) return el.remove();
  const h = el.offsetHeight; el.style.overflow = 'hidden';
  el.animate([{ height: h + 'px', opacity: 1 }, { height: '0px', opacity: 0, marginBottom: '0px', paddingTop: '0px', paddingBottom: '0px' }], { duration: 300, easing: 'cubic-bezier(.7,0,.84,0)' }).onfinish = () => el.remove();
}
const fresh = new Set();

/* ================= CONNEXION ================= */
let mode = 'login';
function setMode(m) {
  mode = m;
  $('tabLogin').setAttribute('aria-selected', m === 'login'); $('tabSignup').setAttribute('aria-selected', m === 'signup');
  $('authTitle').textContent = m === 'login' ? 'Bon retour parmi nous' : 'Créez votre compte client';
  restart($('authTitle'), 'swap'); segInd($('tabLogin').parentElement);
  $('authBtn').textContent = m === 'login' ? 'Se connecter' : 'Créer mon compte';
  $('aId').previousElementSibling.textContent = m === 'login' ? 'Identifiant ou e-mail' : 'Choisissez un identifiant';
  $('aPwd').autocomplete = m === 'login' ? 'current-password' : 'new-password';
  $('aPwd').previousElementSibling.textContent = m === 'login' ? 'Mot de passe' : 'Mot de passe (6 caractères minimum)';
  $('authErr').classList.add('hidden');
}
$('tabLogin').onclick = () => setMode('login');
$('tabSignup').onclick = () => setMode('signup');
$('authForm').addEventListener('submit', async e => {
  e.preventDefault();
  const b = $('authBtn'); b.disabled = true;
  try {
    const r = await api(mode === 'login' ? '/connexion' : '/inscription', { identifiant: $('aId').value, motDePasse: $('aPwd').value });
    $('aPwd').value = ''; start(r.utilisateur);
  }
  catch (x) { $('authErr').textContent = x.message; $('authErr').classList.remove('hidden'); restart($('authErr'), 'err'); }
  finally { b.disabled = false; }
});

function initGoogle(clientId) {
  if (!clientId) return;
  $('googleBox').classList.remove('hidden');
  const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
  s.onload = () => {
    google.accounts.id.initialize({ client_id: clientId, callback: async resp => {
      try { const r = await api('/google', { credential: resp.credential }); start(r.utilisateur); }
      catch (x) { $('authErr').textContent = x.message; $('authErr').classList.remove('hidden'); }
    }});
    google.accounts.id.renderButton($('gBtn'), { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', locale: 'fr', width: 320 });
  };
  s.onerror = () => { $('gBtn').textContent = 'Connexion Google indisponible (pas d\'accès à Internet ?).'; };
  document.head.append(s);
}

/* ================= DÉMARRAGE ================= */
function showAuth() {
  $('vAuth').classList.remove('hidden', 'leave'); $('vApp').classList.add('hidden');
  requestAnimationFrame(() => segInd($('tabLogin').parentElement));
  setTimeout(() => $('vAuth').querySelector('.auth-art').classList.add('ready'), 900);
}
splitWords(document.querySelector('.auth-tag'));
document.querySelector('.auth-art').addEventListener('pointermove', e => {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', ((e.clientX - r.left) / r.width - .5).toFixed(3));
  e.currentTarget.style.setProperty('--my', ((e.clientY - r.top) / r.height - .5).toFixed(3));
});
const wait = ms => new Promise(r => setTimeout(r, calm() ? 0 : ms));
async function start(u) {
  me = u;
  if (!$('vAuth').classList.contains('hidden')) { $('vAuth').classList.add('leave'); await wait(260); }
  $('vAuth').classList.add('hidden'); $('vApp').classList.remove('hidden');
  const view = u.role === 'fournisseur' ? $('vSupp') : $('vClient');
  view.classList.add('enter-view'); setTimeout(() => view.classList.remove('enter-view'), 1200);
  seen.clear(); firstPaint = true;
  $('who').textContent = u.role === 'fournisseur' ? 'Espace fournisseur' : (u.profil?.nom || u.identifiant);
  $('vClient').classList.toggle('hidden', u.role !== 'client');
  $('vSupp').classList.toggle('hidden', u.role !== 'fournisseur');
  if ('Notification' in window && Notification.permission === 'default') { try { Notification.requestPermission(); } catch {} }
  const [o, n] = await Promise.all([api('/commandes'), api('/notifications')]);
  orders = o.commandes; notifs = n.notifications;
  if (u.role === 'client') { fillProfile(); recalc(); }
  render(); renderNotifs(); connect(); firstPaint = false;
  requestAnimationFrame(() => segInd($('filters')));
}
$('logout').onclick = async () => { try { await api('/deconnexion', {}); } catch {} if (es) es.close(); me = null; showAuth(); };

/* ================= TEMPS RÉEL ================= */
function connect() {
  if (es) es.close();
  es = new EventSource('/api/evenements');
  es.onopen = () => $('live').classList.add('on');
  es.onerror = () => $('live').classList.remove('on');
  es.addEventListener('commande', ev => {
    const c = JSON.parse(ev.data);
    const i = orders.findIndex(x => x.id === c.id);
    if (i < 0) {
      orders.unshift(c);
      if (me.role === 'fournisseur') { fresh.add(c.id); restart($('bell'), 'ring'); restart(document.querySelector('.brand img'), 'laugh'); const t = `Nouvelle commande : ${c.client.nom} · ${plural(c.palettes)} (${fcfa(c.montant)})`; toast(t); sysNotif(t); bip(); }
    } else orders[i] = c;
    render();
  });
  es.addEventListener('notification', ev => {
    const n = JSON.parse(ev.data);
    if (notifs.some(x => x.id === n.id)) return;
    notifs.unshift(n); renderNotifs();
    if (me.role === 'client') { showBanner(n); sysNotif(n.texte); bip(); restart($('bell'), 'ring'); restart(document.querySelector('.brand img'), 'laugh'); }
  });
}

/* ================= NOTIFICATIONS ================= */
function renderNotifs() {
  const unread = notifs.filter(n => !n.lu).length;
  $('bellN').textContent = unread; $('bellN').classList.toggle('hidden', !unread);
  $('notifList').innerHTML = notifs.length ? notifs.map((n, i) => `<div class="notif ${n.lu ? '' : 'new'}" style="--i:${Math.min(i, 10)}">${esc(n.texte)}<time>${esc(fts(n.date))}</time></div>`).join('')
    : '<p class="empty">Aucune notification.</p>';
}
$('bell').onclick = e => { e.stopPropagation(); $('drawer').classList.toggle('open'); };
document.addEventListener('click', e => { if (!$('drawer').contains(e.target)) $('drawer').classList.remove('open'); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') $('drawer').classList.remove('open'); });
$('readAll').onclick = async () => { try { await api('/notifications/lues', {}); notifs.forEach(n => n.lu = true); renderNotifs(); } catch (x) { toast(x.message); } };

function showBanner(n) {
  const kind = { refusee:'ko', enregistree:'' }[n.type] ?? 'ok';
  const title = { enregistree:'Commande enregistrée', acceptee:'Commande acceptée ✔', livree:'Commande livrée', refusee:'Commande non acceptée' }[n.type] || 'Notification';
  const el = document.createElement('div'); el.className = 'msg ' + kind;
  el.innerHTML = `<div><strong>${esc(title)}</strong><p>${esc(n.texte)}</p></div><button class="btn btn-ghost sm x">OK</button>`;
  el.querySelector('button').onclick = () => collapse(el);
  $('banner').prepend(el);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ================= CLIENT ================= */
const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
const def = new Date(); def.setDate(def.getDate() + 2);
$('fDate').min = iso(tomorrow); $('fDate').value = iso(def);
$('chips').innerHTML = [1, 5, 10, 20, 50].map(n => `<button type="button" data-n="${n}">${n}</button>`).join('');
$('chips').onclick = e => { const b = e.target.closest('button'); if (b) { $('fQte').value = b.dataset.n; recalc(); restart(b, 'bump'); } };
const qte = () => { const n = Math.floor(Number($('fQte').value)); return n > 0 ? n : 0; };
$('fQte').addEventListener('input', recalc); $('fDate').addEventListener('input', recalc);
$('minus').onclick = () => { $('fQte').value = Math.max(1, qte() - 1); recalc(); };
$('plus').onclick = () => { $('fQte').value = qte() + 1; recalc(); };

const MAXP = 24;
function recalc() {
  const n = qte();
  tween($('tTotal'), n * PRIX, fcfa);
  $('tCalc').textContent = `${plural(n)} × ${fcfa(PRIX)}`;
  $('tUnit').textContent = fcfa(PRIX);
  $('tDate').textContent = fshort($('fDate').value);
  $('chips').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.n === n));
  const box = $('pallets'), want = Math.min(n, MAXP);
  const live = [...box.querySelectorAll('.pal:not(.out)')];
  if (want > live.length) {
    const more = box.querySelector('.pal-more');
    for (let i = live.length; i < want; i++) {
      const p = document.createElement('span'); p.className = 'pal'; p.style.animationDelay = (i - live.length) * 45 + 'ms';
      box.insertBefore(p, more);
    }
  } else for (const p of live.slice(want).reverse()) {
    if (calm()) p.remove(); else { p.classList.add('out'); p.addEventListener('animationend', () => p.remove(), { once: true }); }
  }
  let more = box.querySelector('.pal-more');
  if (n > MAXP) { if (!more) { more = document.createElement('span'); more.className = 'pal-more'; box.append(more); } more.textContent = '+' + (n - MAXP); restart(more, 'bump'); }
  else if (more) more.remove();
}
function fillProfile() {
  const p = me.profil || {};
  $('fNom').value ||= p.nom || ''; $('fAdr').value ||= p.adresse || ''; $('fNiu').value ||= p.niu || '';
  $('fRccm').value ||= p.rccm || ''; $('fTel').value ||= p.telephone || '';
}
$('oForm').addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('oErr'), b = $('oBtn');
  const body = { nom: $('fNom').value, adresse: $('fAdr').value, niu: $('fNiu').value, rccm: $('fRccm').value, telephone: $('fTel').value, palettes: qte(), souhaitee: $('fDate').value };
  const miss = [['Nom', body.nom], ['Adresse', body.adresse], ['NIU', body.niu], ['RCCM', body.rccm]].filter(([, v]) => !v.trim()).map(([k]) => k);
  if (miss.length) { err.textContent = 'Merci de remplir : ' + miss.join(', ') + '.'; err.classList.remove('hidden'); return; }
  if (!body.palettes) { err.textContent = 'Indiquez au moins 1 palette.'; err.classList.remove('hidden'); return; }
  err.classList.add('hidden'); b.disabled = true; b.innerHTML = '<span class="egg-spin" aria-hidden="true"></span> Envoi en cours…';
  try {
    const r = await api('/commandes', body);
    me.profil = r.commande.client; $('who').textContent = me.profil.nom;
    if (!orders.some(o => o.id === r.commande.id)) orders.unshift(r.commande);
    render();
    b.classList.add('done'); b.innerHTML = '<svg class="chk" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg> Commande envoyée';
    burst(b);
    await wait(1600);
    $('fQte').value = 1; recalc();
  } catch (x) { err.textContent = x.message; err.classList.remove('hidden'); restart(err, 'err'); }
  finally { b.disabled = false; b.classList.remove('done'); b.textContent = 'Commander'; }
});

function track(s, anim) {
  const lvl = { attente: 1, acceptee: 2, livree: 3, refusee: 0 }[s] ?? 0;
  return `<div class="track" aria-hidden="true">${[1,2,3].map(i => `<span class="${i <= lvl ? 'on' : ''}${anim && i <= lvl && (anim === 'all' || i === lvl) ? ' just' : ''}"></span>`).join('')}</div>`;
}
const emptyHTML = t => `<div class="empty"><img src="icone.png" alt="">${esc(t)}</div>`;

function renderClient() {
  $('myCount').textContent = orders.length ? `${orders.length} commande${orders.length > 1 ? 's' : ''}` : '';
  $('myOrders').innerHTML = orders.length ? orders.map((o, i) => { const mc = motionClass(o, i); return `
    <article class="ord${mc}">
      <div><h3>${esc(o.numero)}</h3><div class="meta">Passée le ${esc(fts(o.cree))}</div>${track(o.statut, mc.includes('changed') ? 'last' : mc ? 'all' : '')}</div>
      <div class="num">${esc(plural(o.palettes))}<small>${esc(fcfa(o.montant))}</small></div>
      <div class="act" style="flex-direction:column;align-items:flex-end;gap:6px">${pill(o.statut)}
        <span class="meta">${o.livraison ? 'Livraison le ' + esc(fdate(o.livraison)) : o.statut === 'refusee' ? esc(o.motif || '') : 'Souhaitée le ' + esc(fdate(o.souhaitee))}</span></div>
    </article>`; }).join('') : emptyHTML('Vous n\'avez pas encore passé de commande.');
}

/* ================= FOURNISSEUR ================= */
$('filters').onclick = e => { const b = e.target.closest('button'); if (!b) return; filt = b.dataset.f;
  $('filters').querySelectorAll('button').forEach(x => x.setAttribute('aria-selected', x === b)); segInd($('filters')); firstPaint = true; seen.clear(); renderSupp(); firstPaint = false; };
$('search').addEventListener('input', () => renderSupp());

function renderSupp() {
  const att = orders.filter(o => o.statut === 'attente');
  const today = new Date().toDateString();
  const todayO = orders.filter(o => new Date(o.cree).toDateString() === today);
  const ok = orders.filter(o => o.statut === 'acceptee' || o.statut === 'livree');
  const nextDel = orders.filter(o => o.statut === 'acceptee' && o.livraison >= iso(new Date())).sort((a, b) => a.livraison.localeCompare(b.livraison))[0];
  const K = [
    [att.length, 'commandes en attente', String],
    [att.reduce((s, o) => s + o.palettes, 0), 'palettes à confirmer', String],
    [todayO.reduce((s, o) => s + o.palettes, 0), "palettes commandées aujourd'hui", String],
    [ok.reduce((s, o) => s + o.montant, 0), 'chiffre accepté', fcfa]
  ];
  if (!$('kpis').children.length) $('kpis').innerHTML = K.map(([, l]) => `<div class="kpi"><b></b><span>${esc(l)}</span></div>`).join('');
  [...$('kpis').children].forEach((el, i) => { tween(el.querySelector('b'), K[i][0], K[i][2], 600); if (i === 0) el.classList.toggle('hot', att.length > 0); });
  $('suppSub').textContent = nextDel ? `Prochaine livraison : ${nextDel.client.nom}, ${plural(nextDel.palettes)}, ${fdate(nextDel.livraison)}.` : 'Les nouvelles commandes arrivent ici en temps réel.';
  $('cAtt').textContent = att.length || '';
  const q = $('search').value.trim().toLowerCase();
  const rows = orders.filter(o => (filt === 'tout' || o.statut === filt)
    && (!q || [o.numero, o.client.nom, o.client.adresse, o.client.niu, o.client.rccm, o.client.telephone].join(' ').toLowerCase().includes(q)));
  const minD = iso(new Date());
  $('sOrders').innerHTML = rows.length ? rows.map((o, i) => `
    <article class="ord ${fresh.has(o.id) ? 'new' : ''}${motionClass(o, i)}" data-id="${esc(o.id)}">
      <div>
        <h3>${esc(o.client.nom)}</h3>
        <div class="meta">${esc(o.numero)} · reçue le ${esc(fts(o.cree))}</div>
        <div class="meta">${esc(o.client.adresse)}${o.client.telephone ? ' · ' + esc(o.client.telephone) : ''}</div>
        <div class="meta">NIU ${esc(o.client.niu)} · RCCM ${esc(o.client.rccm)}</div>
      </div>
      <div class="num">${esc(plural(o.palettes))}<small>${esc(fcfa(o.montant))}</small></div>
      <div class="act">
        ${o.statut === 'attente' ? `
          <input type="date" aria-label="Date de livraison" min="${minD}" value="${esc(o.souhaitee >= minD ? o.souhaitee : minD)}">
          <button class="btn btn-red sm" data-do="accepter">Accepter</button>
          <button class="btn btn-ghost sm" data-do="refuser">Refuser</button>`
        : `${pill(o.statut)} <span class="meta">${o.livraison ? 'Livraison ' + esc(fshort(o.livraison)) : ''}</span>
           ${o.statut === 'acceptee' ? '<button class="btn btn-yel sm" data-do="livrer">Marquer livrée</button>' : ''}`}
      </div>
    </article>`).join('') : emptyHTML(filt === 'attente' ? 'Aucune commande en attente. Les nouvelles apparaîtront ici automatiquement.' : 'Aucune commande dans cette liste.');
}
$('sOrders').addEventListener('click', async e => {
  const b = e.target.closest('button[data-do]'); if (!b) return;
  const card = b.closest('.ord'), idc = card.dataset.id, act = b.dataset.do;
  const body = {};
  if (act === 'accepter') { body.date = card.querySelector('input[type=date]').value; if (!body.date) { toast('Choisissez la date de livraison.'); return; } }
  if (act === 'refuser') {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Confirmer le refus'; return; }
    body.motif = '';
  }
  b.disabled = true;
  try {
    const r = await api(`/commandes/${encodeURIComponent(idc)}/${act}`, body);
    fresh.delete(idc);
    burst(b);
    if (filt !== 'tout' && r.commande.statut !== filt && !calm()) { card.classList.add('leaving'); await wait(300); }
    const i = orders.findIndex(o => o.id === idc); if (i >= 0) orders[i] = r.commande;
    render();
    toast(act === 'accepter' ? `Commande acceptée. ${r.commande.client.nom} est notifié pour le ${fdate(r.commande.livraison)}.` : act === 'livrer' ? 'Commande marquée comme livrée.' : 'Commande refusée. Le client est prévenu.');
  } catch (x) { b.disabled = false; toast(x.message); }
});
$('csv').onclick = () => {
  const head = ['Numéro','Date','Client','Adresse','Téléphone','NIU','RCCM','Palettes','Montant (FCFA)','Statut','Livraison'];
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const lines = [head, ...orders.map(o => [o.numero, new Date(o.cree).toLocaleString('fr-FR'), o.client.nom, o.client.adresse, o.client.telephone, o.client.niu, o.client.rccm, o.palettes, o.montant, STAT[o.statut], o.livraison || ''])].map(r => r.map(q).join(';'));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `commandes-${iso(new Date())}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('pwdForm').addEventListener('submit', async e => {
  e.preventDefault();
  try { await api('/mot-de-passe', { ancien: $('pOld').value, nouveau: $('pNew').value }); $('pMsg').textContent = 'Mot de passe modifié.'; $('pOld').value = $('pNew').value = ''; }
  catch (x) { $('pMsg').textContent = x.message; }
});

function render() { if (!me) return; me.role === 'fournisseur' ? renderSupp() : renderClient(); }

/* ================= INIT ================= */
(async () => {
  try { const c = await api('/config'); PRIX = c.prixPalette; initGoogle(c.googleClientId); } catch {}
  try { const r = await api('/moi'); start(r.utilisateur); }
  catch { setMode('login'); showAuth(); }
})();
})();
