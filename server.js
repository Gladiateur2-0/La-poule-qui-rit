// La poule qui rit — serveur de commandes de palettes d'œufs
// Aucune dépendance : lancez simplement « node server.js » (Node 18 ou plus récent).
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'base.json');
const CONFIG_FILE = path.join(ROOT, 'config.json');

/* ---------- configuration ---------- */
const defaults = {
  port: 3000,
  prixPalette: 3000,
  googleClientId: '',
  fournisseur: { identifiant: 'fournisseur', motDePasse: '' }
};
let config = { ...defaults };
if (fs.existsSync(CONFIG_FILE)) {
  try { config = { ...defaults, ...JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) }; }
  catch (e) { console.error('config.json illisible :', e.message); process.exit(1); }
}
const PORT = Number(process.env.PORT || config.port);
const PRIX = Number(config.prixPalette) || 3000;

/* ---------- stockage (fichier JSON) ---------- */
fs.mkdirSync(DATA_DIR, { recursive: true });
let db = { utilisateurs: [], commandes: [], notifications: [], sessions: {} };
if (fs.existsSync(DB_FILE)) db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) };
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DB_FILE);
  }, 50);
}
const id = (p) => p + crypto.randomBytes(8).toString('hex');

/* ---------- mots de passe ---------- */
function hash(mdp, sel = crypto.randomBytes(16).toString('hex')) {
  return sel + ':' + crypto.scryptSync(mdp, sel, 64).toString('hex');
}
function verify(mdp, stocke) {
  const [sel, h] = String(stocke || '').split(':');
  if (!sel || !h) return false;
  const calc = crypto.scryptSync(mdp, sel, 64);
  return crypto.timingSafeEqual(calc, Buffer.from(h, 'hex'));
}

/* ---------- compte fournisseur ---------- */
(function initFournisseur() {
  const ident = String(config.fournisseur.identifiant || 'fournisseur').toLowerCase();
  let f = db.utilisateurs.find(u => u.role === 'fournisseur');
  if (!f) {
    const mdp = config.fournisseur.motDePasse || crypto.randomBytes(6).toString('base64url');
    f = { id: id('u_'), role: 'fournisseur', identifiant: ident, mdp: hash(mdp), cree: Date.now(), profil: { nom: 'La poule qui rit' } };
    db.utilisateurs.push(f); save();
    console.log('\n  Compte fournisseur créé');
    console.log('  Identifiant  : ' + ident);
    console.log('  Mot de passe : ' + mdp);
    console.log('  (Notez-le. Vous pourrez le changer dans l\'application.)\n');
  }
})();

/* ---------- comptes de test (config.json > clientsTest) ---------- */
for (const t of Array.isArray(config.clientsTest) ? config.clientsTest : []) {
  const ident = String(t.identifiant || '').toLowerCase();
  if (!ident || !t.motDePasse || db.utilisateurs.some(u => u.identifiant === ident)) continue;
  db.utilisateurs.push({ id: id('u_'), role: 'client', identifiant: ident, mdp: hash(String(t.motDePasse)), cree: Date.now(), profil: t.profil || {} });
  save();
  console.log('  Compte client de test créé : ' + ident);
}

/* ---------- utilitaires HTTP ---------- */
function send(res, code, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 1e6) { reject(new Error('trop gros')); req.destroy(); } });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('JSON invalide')); } });
  });
}
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}
function currentUser(req) {
  const sid = cookies(req).sid;
  const s = sid && db.sessions[sid];
  if (!s || s.expire < Date.now()) return null;
  return db.utilisateurs.find(u => u.id === s.uid) || null;
}
function openSession(res, user, code, payload) {
  const sid = crypto.randomBytes(24).toString('hex');
  db.sessions[sid] = { uid: user.id, expire: Date.now() + 30 * 864e5 };
  save();
  send(res, code, payload, { 'Set-Cookie': `sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 86400}` });
}
const publicUser = u => u && ({ id: u.id, role: u.role, identifiant: u.identifiant, email: u.email || '', profil: u.profil || {} });
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const fcfa = n => new Intl.NumberFormat('fr-FR').format(n).replace(/ | /g, ' ') + ' FCFA';
const fdate = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); };
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s));
const message = (n, date) => `Votre commande de ${n} palette${n > 1 ? 's' : ''} à ${fcfa(n * PRIX)} a bien été prise en compte, livraison prévue pour le ${fdate(date)}.`;

/* ---------- temps réel (Server-Sent Events) ---------- */
const flux = new Set(); // { res, user }
function pousser(filtre, evt, data) {
  for (const c of flux) if (filtre(c.user)) c.res.write(`event: ${evt}\ndata: ${JSON.stringify(data)}\n\n`);
}
setInterval(() => { for (const c of flux) c.res.write(': ping\n\n'); }, 25000);

function notifier(uid, texte, commandeId, type) {
  const n = { id: id('n_'), uid, texte, commandeId, type, date: Date.now(), lu: false };
  db.notifications.push(n);
  pousser(u => u.id === uid, 'notification', n);
  return n;
}
function commandesPour(u) {
  const list = u.role === 'fournisseur' ? db.commandes : db.commandes.filter(c => c.uid === u.id);
  return [...list].sort((a, b) => b.cree - a.cree);
}
function diffuserCommande(c) {
  pousser(u => u.role === 'fournisseur' || u.id === c.uid, 'commande', c);
}

/* ---------- Google ---------- */
function verifierGoogle(credential) {
  return new Promise((resolve, reject) => {
    https.get('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential), r => {
      let d = ''; r.on('data', c => d += c);
      r.on('end', () => {
        try {
          const t = JSON.parse(d);
          if (r.statusCode !== 200) return reject(new Error('jeton refusé'));
          if (t.aud !== config.googleClientId) return reject(new Error('mauvaise application'));
          if (t.email_verified !== 'true' && t.email_verified !== true) return reject(new Error('e-mail non vérifié'));
          resolve(t);
        } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

/* ---------- routes API ---------- */
async function api(req, res, url) {
  const p = url.pathname, m = req.method;
  const u = currentUser(req);

  if (p === '/api/config' && m === 'GET')
    return send(res, 200, { prixPalette: PRIX, googleClientId: config.googleClientId || '' });

  if (p === '/api/inscription' && m === 'POST') {
    const b = await readBody(req);
    const ident = clean(b.identifiant, 80).toLowerCase(), mdp = String(b.motDePasse || '');
    if (!/^[a-z0-9._@-]{3,80}$/.test(ident)) return send(res, 400, { erreur: "L'identifiant doit faire au moins 3 caractères (lettres, chiffres, . _ - @)." });
    if (mdp.length < 6) return send(res, 400, { erreur: 'Le mot de passe doit faire au moins 6 caractères.' });
    if (db.utilisateurs.some(x => x.identifiant === ident || x.email === ident)) return send(res, 409, { erreur: 'Cet identifiant est déjà utilisé.' });
    const nu = { id: id('u_'), role: 'client', identifiant: ident, mdp: hash(mdp), cree: Date.now(), profil: {} };
    db.utilisateurs.push(nu);
    return openSession(res, nu, 201, { utilisateur: publicUser(nu) });
  }

  if (p === '/api/connexion' && m === 'POST') {
    const b = await readBody(req);
    const ident = clean(b.identifiant, 80).toLowerCase();
    const x = db.utilisateurs.find(v => v.identifiant === ident || (v.email && v.email === ident));
    if (!x || !x.mdp || !verify(String(b.motDePasse || ''), x.mdp)) return send(res, 401, { erreur: 'Identifiant ou mot de passe incorrect.' });
    return openSession(res, x, 200, { utilisateur: publicUser(x) });
  }

  if (p === '/api/google' && m === 'POST') {
    if (!config.googleClientId) return send(res, 400, { erreur: "La connexion Google n'est pas configurée." });
    const b = await readBody(req);
    let t; try { t = await verifierGoogle(String(b.credential || '')); } catch { return send(res, 401, { erreur: 'Connexion Google refusée.' }); }
    const email = String(t.email).toLowerCase();
    let x = db.utilisateurs.find(v => v.googleId === t.sub || v.email === email);
    if (!x) {
      x = { id: id('u_'), role: 'client', identifiant: email, email, googleId: t.sub, cree: Date.now(), profil: { nom: t.name || '' } };
      db.utilisateurs.push(x);
    } else if (!x.googleId) { x.googleId = t.sub; x.email = email; }
    return openSession(res, x, 200, { utilisateur: publicUser(x) });
  }

  if (p === '/api/deconnexion' && m === 'POST') {
    const sid = cookies(req).sid; if (sid) { delete db.sessions[sid]; save(); }
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
  }

  if (!u) return send(res, 401, { erreur: 'Veuillez vous connecter.' });

  if (p === '/api/moi' && m === 'GET') return send(res, 200, { utilisateur: publicUser(u) });

  if (p === '/api/mot-de-passe' && m === 'POST') {
    const b = await readBody(req);
    if (u.mdp && !verify(String(b.ancien || ''), u.mdp)) return send(res, 401, { erreur: 'Mot de passe actuel incorrect.' });
    if (String(b.nouveau || '').length < 6) return send(res, 400, { erreur: 'Le nouveau mot de passe doit faire au moins 6 caractères.' });
    u.mdp = hash(String(b.nouveau)); save();
    return send(res, 200, { ok: true });
  }

  if (p === '/api/evenements' && m === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 3000\n\n');
    const c = { res, user: u }; flux.add(c);
    req.on('close', () => flux.delete(c));
    return;
  }

  if (p === '/api/commandes' && m === 'GET') return send(res, 200, { commandes: commandesPour(u) });

  if (p === '/api/commandes' && m === 'POST') {
    if (u.role !== 'client') return send(res, 403, { erreur: 'Seuls les clients passent commande.' });
    const b = await readBody(req);
    const profil = { nom: clean(b.nom), adresse: clean(b.adresse, 300), niu: clean(b.niu, 40), rccm: clean(b.rccm, 60), telephone: clean(b.telephone, 30) };
    const manque = ['nom', 'adresse', 'niu', 'rccm'].filter(k => !profil[k]);
    if (manque.length) return send(res, 400, { erreur: 'Champs manquants : ' + manque.join(', ').toUpperCase().replace('NOM', 'Nom').replace('ADRESSE', 'Adresse') });
    const n = Math.floor(Number(b.palettes));
    if (!(n >= 1 && n <= 10000)) return send(res, 400, { erreur: 'Nombre de palettes invalide.' });
    const today = new Date(); today.setHours(0, 0, 0, 0);
    if (!isDate(b.souhaitee) || new Date(b.souhaitee + 'T00:00:00') <= today) return send(res, 400, { erreur: 'Choisissez une date de livraison à partir de demain.' });
    u.profil = profil;
    const c = { id: id('c_'), numero: 'PQR-' + String(db.commandes.length + 1).padStart(5, '0'), uid: u.id, client: profil,
      palettes: n, prixUnitaire: PRIX, montant: n * PRIX, souhaitee: b.souhaitee, statut: 'attente', cree: Date.now() };
    db.commandes.push(c);
    diffuserCommande(c);
    const notif = notifier(u.id, message(n, c.souhaitee), c.id, 'enregistree');
    save();
    return send(res, 201, { commande: c, message: notif.texte });
  }

  let mm;
  if ((mm = p.match(/^\/api\/commandes\/([\w-]+)\/(accepter|livrer|refuser)$/)) && m === 'POST') {
    if (u.role !== 'fournisseur') return send(res, 403, { erreur: 'Réservé au fournisseur.' });
    const c = db.commandes.find(x => x.id === mm[1]);
    if (!c) return send(res, 404, { erreur: 'Commande introuvable.' });
    const b = await readBody(req);
    let pending;
    if (mm[2] === 'accepter') {
      if (!isDate(b.date)) return send(res, 400, { erreur: 'Indiquez la date de livraison.' });
      c.statut = 'acceptee'; c.livraison = b.date; c.acceptee = Date.now();
      pending = [message(c.palettes, c.livraison), 'acceptee'];
    } else if (mm[2] === 'livrer') {
      c.statut = 'livree'; c.livree = Date.now();
      pending = [`Votre commande ${c.numero} de ${c.palettes} palette${c.palettes > 1 ? 's' : ''} a été livrée. Merci de votre confiance !`, 'livree'];
    } else {
      c.statut = 'refusee'; c.refusee = Date.now(); c.motif = clean(b.motif, 300);
      pending = [`Votre commande ${c.numero} n'a pas pu être acceptée.${c.motif ? ' Motif : ' + c.motif : ''} Contactez La poule qui rit pour plus d'informations.`, 'refusee'];
    }
    diffuserCommande(c); notifier(c.uid, pending[0], c.id, pending[1]); save();
    return send(res, 200, { commande: c });
  }

  if (p === '/api/notifications' && m === 'GET')
    return send(res, 200, { notifications: db.notifications.filter(n => n.uid === u.id).sort((a, b) => b.date - a.date).slice(0, 100) });

  if (p === '/api/notifications/lues' && m === 'POST') {
    db.notifications.forEach(n => { if (n.uid === u.id) n.lu = true; }); save();
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { erreur: 'Route inconnue.' });
}

/* ---------- fichiers statiques ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json' };
function statique(req, res, url) {
  let f = path.normalize(path.join(PUBLIC, decodeURIComponent(url.pathname)));
  if (!f.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) f = path.join(PUBLIC, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    statique(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 400, { erreur: e.message || 'Erreur' });
  }
}).listen(PORT, () => {
  console.log(`  La poule qui rit est prête : http://localhost:${PORT}`);
  if (!config.googleClientId) console.log('  (Connexion Google désactivée : ajoutez googleClientId dans config.json)');
});
