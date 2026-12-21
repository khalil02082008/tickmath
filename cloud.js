// Accounts (email and Google), cloud sync and the shared leaderboard, via Firebase.
// Loaded as a module after the main script; talks to it through window.QF.
import cfg from './firebase-config.js';

const V = '10.14.1';
const U = m => `https://www.gstatic.com/firebasejs/${V}/firebase-${m}.js`;
const ERR = {
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'No account with that email. Create one instead.',
  'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
  'auth/weak-password': 'Use a password of at least 6 characters.',
  'auth/invalid-email': 'That email address doesn\'t look right.',
  'auth/missing-password': 'Enter your password.',
  'auth/too-many-requests': 'Too many attempts. Wait a minute and try again.',
  'auth/network-request-failed': 'No connection. Check your internet and try again.',
  'auth/popup-closed-by-user': 'Google sign-in was closed before it finished.',
  'auth/cancelled-popup-request': 'Google sign-in was closed before it finished.',
  'auth/unauthorized-domain': 'This website isn\'t allowed to sign in yet (add it under Authorized domains in Firebase).',
  'auth/configuration-not-found': 'Sign-in isn\'t switched on yet. Continue without an account for now.',
  'auth/operation-not-allowed': 'This sign-in method isn\'t switched on yet in Firebase.'
};
const say = e => ERR[e && e.code] || 'Something went wrong. Check your connection and try again.';
const fail = e => { const x = new Error(say(e)); x.code = e && e.code; throw x; };
const short = (name, email) => {
  const n = (name || '').trim().split(/\s+/).filter(Boolean);
  if (n.length >= 2) return (n[0] + ' ' + n[n.length - 1][0] + '.').slice(0, 24);
  if (n.length) return n[0].slice(0, 24);
  return (email || 'Player').split('@')[0].slice(0, 24);
};

async function boot() {
  const QF = window.QF;
  if (!QF) return;
  if (!cfg || !cfg.apiKey) { QF.ready({ configured: false }); return; }
  let app, A, F;
  try { [app, A, F] = await Promise.all([import(U('app')), import(U('auth')), import(U('firestore'))]); }
  catch (e) { QF.ready({ configured: false, offline: true }); return; }

  // ?emu on localhost talks to the local Firebase emulators instead of the real project (for testing).
  const emu = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('emu');
  const fb = app.initializeApp(emu ? { ...cfg, projectId: 'demo-tickmath' } : cfg);
  const auth = A.getAuth(fb);
  const db = F.initializeFirestore(fb, { ignoreUndefinedProperties: true });
  if (emu) { A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); F.connectFirestoreEmulator(db, '127.0.0.1', 8080); await A.setPersistence(auth, A.browserSessionPersistence); }
  const listeners = [];
  const me = () => { const u = auth.currentUser; return u ? { uid: u.uid, email: u.email || '', name: u.displayName || short('', u.email) } : null; };
  const emit = () => { const m = me(); listeners.forEach(f => f(m)); };
  const uid = () => { const u = auth.currentUser; if (!u) throw new Error('Not signed in'); return u.uid; };
  const userDoc = () => F.doc(db, 'users', uid());
  const boardDoc = () => F.doc(db, 'board', uid());

  async function newGoogleUser(res) {
    const info = A.getAdditionalUserInfo(res);
    if (info && info.isNewUser && res.user.displayName) { await A.updateProfile(res.user, { displayName: short(res.user.displayName, res.user.email) }); emit(); }
  }

  const api = {
    configured: true,
    onUser(f) { listeners.push(f); },
    async google() {
      const p = new A.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
      try { await newGoogleUser(await A.signInWithPopup(auth, p)); }
      catch (e) {
        if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') return A.signInWithRedirect(auth, p);
        fail(e);
      }
    },
    async emailIn(email, pw) { try { await A.signInWithEmailAndPassword(auth, email, pw); } catch (e) { fail(e); } },
    async emailUp(name, email, pw) {
      try { const r = await A.createUserWithEmailAndPassword(auth, email, pw); await A.updateProfile(r.user, { displayName: short(name, email) }); emit(); }
      catch (e) { fail(e); }
    },
    async reset(email) { try { await A.sendPasswordResetEmail(auth, email); } catch (e) { fail(e); } },
    async out() { await push.off().catch(() => { }); await A.signOut(auth); },
    // Erase the account: private data, leaderboard entries, then the login itself.
    async deleteAccount(dailyDays) {
      const id = uid();
      try {
        await Promise.all([F.deleteDoc(userDoc()), F.deleteDoc(boardDoc()), ...dailyDays.map(d => F.deleteDoc(F.doc(db, 'daily', d, 'scores', id)).catch(() => { }))]);
        await vs.wipe().catch(() => { });
        await push.off().catch(() => { });
        await A.deleteUser(auth.currentUser);
      } catch (e) {
        if (e.code === 'auth/requires-recent-login') { const x = new Error('For security, sign out, sign back in, then delete your account straight away.'); x.code = e.code; throw x; }
        fail(e);
      }
    },
    async setName(name) {
      const n = String(name).trim().slice(0, 24); if (!n) throw new Error('Enter a name.');
      await A.updateProfile(auth.currentUser, { displayName: n });
      await F.setDoc(boardDoc(), { name: n, updated: F.serverTimestamp() }, { merge: true });
      emit();
    },
    async load() { const s = await F.getDoc(userDoc()); return s.exists() ? s.data() : {}; },
    async push(data, bests) {
      const name = me().name;
      await F.setDoc(userDoc(), { name, runs: data.runs, solved: data.solved, updated: F.serverTimestamp() });
      if (Object.keys(bests).length) await F.setDoc(boardDoc(), { name, ...bests, updated: F.serverTimestamp() }, { merge: true });
    },
    async saveRun(run, bests, day) {
      const name = me().name, jobs = [F.setDoc(userDoc(), { runs: F.arrayUnion(run), updated: F.serverTimestamp() }, { merge: true })];
      if (Object.keys(bests).length) jobs.push(F.setDoc(boardDoc(), { name, ...bests, updated: F.serverTimestamp() }, { merge: true }));
      if (day) jobs.push(F.setDoc(F.doc(db, 'daily', day, 'scores', uid()), { name, score: run.score, at: F.serverTimestamp() }).catch(() => { }));
      await Promise.all(jobs);
    },
    async saveSolved(id, t) { await F.setDoc(userDoc(), { solved: { [id]: t } }, { merge: true }); },
    async top(field, day) {
      const q = field === 'daily'
        ? F.query(F.collection(db, 'daily', day, 'scores'), F.orderBy('score', 'desc'), F.limit(50))
        : F.query(F.collection(db, 'board'), F.orderBy(field, 'desc'), F.limit(50));
      const s = await Promise.race([F.getDocs(q), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 9000))]);
      return s.docs.map(d => ({ uid: d.id, name: d.get('name') || 'Player', score: field === 'daily' ? d.get('score') : d.get(field), classic: field === 'daily' ? undefined : d.get('classic') }));
    }
  };
  // ---------- 1v1: usernames, friends, profiles, matchmaking and live matches ----------
  const PROF = id => F.doc(db, 'profiles', id);
  const UNAME = n => F.doc(db, 'usernames', n);
  const QUEUE = id => F.doc(db, 'queue', id);
  const MATCH = id => F.doc(db, 'matches', id);
  const pairOf = (a, b) => [a, b].sort().join('_');
  const ts = v => (v && v.toMillis) ? v.toMillis() : null;
  const prof = s => s.exists() ? { uid: s.id, ...s.data(), seen: ts(s.get('seen')) } : null;
  const seed = () => Math.floor(Math.random() * 2 ** 31);
  const newMatch = (from, to, names, kind, status, opt = {}) => ({
    players: [from, to], names, from, to, kind, status, seed: seed(), dur: opt.dur || 60, mode: opt.mode || 'classic',
    created: F.serverTimestamp(), ...(status === 'live' ? { startAt: F.serverTimestamp() } : {}),
    s: { [from]: 0, [to]: 0 }, fin: { [from]: false, [to]: false }
  });
  const vs = {
    async me() { return prof(await F.getDoc(PROF(uid()))); },
    async profile(id) { return prof(await F.getDoc(PROF(id))); },
    async profiles(ids) {
      const out = [];
      for (let i = 0; i < ids.length; i += 30) {
        const s = await F.getDocs(F.query(F.collection(db, 'profiles'), F.where(F.documentId(), 'in', ids.slice(i, i + 30))));
        s.docs.forEach(d => out.push(prof(d)));
      }
      return out;
    },
    // Claims a unique username (3-16 letters, numbers or _) and creates or renames the profile.
    async claim(username, extra) {
      const u = String(username).trim().replace(/^@/, '');
      if (!/^[A-Za-z0-9_]{3,16}$/.test(u)) throw new Error('Use 3 to 16 letters, numbers or underscores.');
      const low = u.toLowerCase(), id = uid();
      try {
        await F.runTransaction(db, async tx => {
          const [n, p] = await Promise.all([tx.get(UNAME(low)), tx.get(PROF(id))]);
          if (n.exists() && n.get('uid') !== id) throw Object.assign(new Error('That username is taken. Try another.'), { mine: true });
          const old = p.exists() ? p.get('uname') : null;
          if (old && old !== low) tx.delete(UNAME(old));
          if (!n.exists()) tx.set(UNAME(low), { uid: id });
          const base = p.exists() ? {} : { trophies: 1000, w: 0, l: 0, d: 0, recent: [] };
          tx.set(PROF(id), { ...base, ...extra, username: u, uname: low, seen: F.serverTimestamp(), updated: F.serverTimestamp() }, { merge: true });
        });
      } catch (e) { if (e.mine) throw e; fail(e); }
    },
    async touch(extra) { await F.setDoc(PROF(uid()), { ...extra, seen: F.serverTimestamp() }, { merge: true }); },
    async saveResult(p) { await F.setDoc(PROF(uid()), { ...p, updated: F.serverTimestamp() }, { merge: true }); },
    async top() {
      const s = await F.getDocs(F.query(F.collection(db, 'profiles'), F.orderBy('trophies', 'desc'), F.limit(20)));
      return s.docs.map(prof);
    },
    // Friends: one document per pair, pending until the other player accepts.
    watchFriends(cb, err) {
      return F.onSnapshot(F.query(F.collection(db, 'friends'), F.where('users', 'array-contains', uid())),
        s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), err);
    },
    async addFriend(username, myName) {
      const low = String(username).trim().replace(/^@/, '').toLowerCase(), id = uid();
      if (!low) throw new Error('Type a username.');
      const n = /^[a-z0-9_]{3,16}$/.test(low) ? await F.getDoc(UNAME(low)) : null;
      if (!n || !n.exists()) throw new Error('No player called @' + low + '.');
      const other = n.get('uid');
      if (other === id) throw new Error('That\'s you.');
      const ref = F.doc(db, 'friends', pairOf(id, other)), f = await F.getDoc(ref);
      if (f.exists()) {
        if (f.get('status') === 'accepted') throw new Error('You\'re already friends.');
        if (f.get('from') === id) throw new Error('Request already sent.');
        await F.updateDoc(ref, { status: 'accepted', at: F.serverTimestamp() });
        return 'accepted';
      }
      const op = await F.getDoc(PROF(other));
      await F.setDoc(ref, { users: [id, other].sort(), from: id, to: other, status: 'pending', names: { [id]: myName, [other]: op.exists() ? op.get('username') : low }, at: F.serverTimestamp() });
      push.notify('friend', ref.id);
      return 'sent';
    },
    async acceptFriend(pid) { await F.updateDoc(F.doc(db, 'friends', pid), { status: 'accepted', at: F.serverTimestamp() }); },
    async removeFriend(pid) { await F.deleteDoc(F.doc(db, 'friends', pid)); },
    // Direct challenges.
    async invite(to, names, opt) { const ref = F.doc(F.collection(db, 'matches')); await F.setDoc(ref, newMatch(uid(), to, names, 'friend', 'invite', opt)); return ref.id; },
    watchInvites(cb, err) {
      return F.onSnapshot(F.query(F.collection(db, 'matches'), F.where('to', '==', uid()), F.where('status', '==', 'invite')),
        s => cb(s.docs.map(d => ({ id: d.id, ...d.data(), created: ts(d.get('created')) }))), err);
    },
    async answer(id, yes) { await F.updateDoc(MATCH(id), yes ? { status: 'live', startAt: F.serverTimestamp() } : { status: 'declined' }); },
    async cancelInvite(id) { await F.deleteDoc(MATCH(id)).catch(() => { }); },
    watchMatch(id, cb, err) { return F.onSnapshot(MATCH(id), s => s.exists() ? cb({ id, ...s.data() }) : cb(null), err); },
    async score(id, n, fin) { const me = uid(); await F.updateDoc(MATCH(id), { ['s.' + me]: n, ...(fin ? { ['fin.' + me]: fin } : {}) }); },
    // Matchmaking without a server: wait in the queue and, meanwhile, try to pair with someone else waiting.
    // A transaction claims both queue entries at once, so two players can never grab the same opponent.
    search(info, onFound, onError) {
      const me = uid(), myQ = QUEUE(me);
      let stop = false, unsub = null, timer = null, offset = 0;
      const end = () => { stop = true; if (unsub) unsub(); clearInterval(timer); F.deleteDoc(myQ).catch(() => { }); };
      const claim = async () => {
        if (stop) return;
        const s = await F.getDocs(F.query(F.collection(db, 'queue'), F.orderBy('at', 'desc'), F.limit(25)));
        const now = Date.now() + offset;
        const c = s.docs.filter(d => d.id !== me && !d.get('match') && ts(d.get('at')) && now - ts(d.get('at')) < 25000)
          .sort((a, b) => Math.abs((a.get('trophies') || 1000) - info.trophies) - Math.abs((b.get('trophies') || 1000) - info.trophies));
        for (const d of c) {
          if (stop) return;
          const ref = F.doc(F.collection(db, 'matches'));
          try {
            await F.runTransaction(db, async tx => {
              const [a, b] = await Promise.all([tx.get(myQ), tx.get(d.ref)]);
              if (!a.exists() || a.get('match') || !b.exists() || b.get('match')) throw new Error('taken');
              tx.set(ref, newMatch(me, d.id, { [me]: info.username, [d.id]: b.get('name') }, 'ranked', 'live'));
              tx.update(d.ref, { match: ref.id });
              tx.update(myQ, { match: ref.id });
            });
            return;
          } catch (e) { }
        }
      };
      const beat = () => F.updateDoc(myQ, { at: F.serverTimestamp() }).then(claim).catch(e => { if (!stop) onError(e); });
      F.setDoc(myQ, { at: F.serverTimestamp(), name: info.username, trophies: info.trophies, match: null }).then(() => {
        if (stop) return F.deleteDoc(myQ);
        unsub = F.onSnapshot(myQ, s => {
          if (stop) return;
          const at = ts(s.get('at'));
          if (at && !s.metadata.hasPendingWrites) offset = at - Date.now();
          const m = s.exists() && s.get('match');
          if (m) { end(); onFound(m); }
        });
        claim().catch(() => { });
        timer = setInterval(beat, 8000);
      }).catch(e => { if (!stop) onError(e); });
      return end;
    },
    // Remove everything 1v1-related (account deletion).
    async wipe() {
      const id = uid(), p = await F.getDoc(PROF(id));
      const fr = await F.getDocs(F.query(F.collection(db, 'friends'), F.where('users', 'array-contains', id)));
      await Promise.all([...fr.docs.map(d => F.deleteDoc(d.ref)), F.deleteDoc(QUEUE(id)).catch(() => { }),
        ...(p.exists() && p.get('uname') ? [F.deleteDoc(UNAME(p.get('uname')))] : [])]);
      await F.deleteDoc(PROF(id));
    }
  };
  // ---------- Notifications: Firebase Cloud Messaging delivers them; a small Google Apps Script (tools/push-sender.gs)
  // checks each request against the database and sends it, since the free Firebase plan has no server code.
  const PKEY = 'qf.push';
  let M = null;
  const send = async body => {
    const r = await fetch(cfg.pushUrl, { method: 'POST', body: JSON.stringify({ ...body, idToken: await auth.currentUser.getIdToken() }) });
    const j = await r.json(); if (!j.ok) throw new Error(j.err || 'failed'); return j;
  };
  const push = {
    async supported() {
      if (emu || !cfg.pushUrl || !cfg.vapidKey || !('serviceWorker' in navigator) || !('Notification' in window) || !('PushManager' in window)) return false;
      try { M = M || await import(U('messaging')); return await M.isSupported(); } catch (e) { return false; }
    },
    on() { return Notification.permission === 'granted' && localStorage.getItem(PKEY) === uid(); },
    // Call after Notification.requestPermission() came back 'granted'.
    async enable() {
      if (!await push.supported()) throw new Error('unsupported');
      const reg = await navigator.serviceWorker.ready;
      const token = await M.getToken(M.getMessaging(fb), { vapidKey: cfg.vapidKey, serviceWorkerRegistration: reg });
      await send({ op: 'reg', token });
      localStorage.setItem(PKEY, uid()); localStorage.setItem(PKEY + '.t', token);
    },
    // Quietly refresh the device token after sign-in (tokens change now and then).
    async refresh() { if (push.on() && await push.supported()) { const t = localStorage.getItem(PKEY + '.t'); await push.enable(); if (t && t !== localStorage.getItem(PKEY + '.t')) send({ op: 'unreg', token: t }).catch(() => { }); } },
    async off() {
      const t = localStorage.getItem(PKEY + '.t');
      localStorage.removeItem(PKEY); localStorage.removeItem(PKEY + '.t');
      if (!t || !auth.currentUser) return;
      await send({ op: 'unreg', token: t });
      if (await push.supported()) await M.deleteToken(M.getMessaging(fb)).catch(() => { });
    },
    test() { return send({ op: 'test' }); },
    notify(kind, id) { if (cfg.pushUrl && !emu) send({ op: kind, id }).catch(() => { }); }
  };
  api.push = push;
  // ---------- Host dashboard: reads everyone's data; firestore.rules only allow this for the host accounts ----------
  // (?emu&host=<uid> on localhost picks a test host for the emulator.)
  api.hosts = emu ? (new URLSearchParams(location.search).get('host') || '').split(',') : (cfg.hosts || []);
  api.admin = {
    async load(day) {
      const ms = v => (v && v.toMillis) ? v.toMillis() : 0;
      const [u, b, p, m, n, d] = await Promise.all([
        F.getDocs(F.collection(db, 'users')),
        F.getDocs(F.collection(db, 'board')),
        F.getDocs(F.collection(db, 'profiles')),
        F.getDocs(F.query(F.collection(db, 'matches'), F.orderBy('created', 'desc'), F.limit(200))),
        F.getCountFromServer(F.collection(db, 'matches')),
        F.getCountFromServer(F.collection(db, 'daily', day, 'scores'))
      ]);
      return {
        at: Date.now(),
        users: u.docs.map(x => { const v = x.data(); return { uid: x.id, name: v.name || '', runs: Array.isArray(v.runs) ? v.runs : [], solved: v.solved ? Object.keys(v.solved).length : 0, updated: ms(v.updated) }; }),
        board: b.docs.map(x => ({ uid: x.id, ...x.data(), updated: ms(x.get('updated')) })),
        profiles: p.docs.map(x => ({ uid: x.id, ...x.data(), seen: ms(x.get('seen')) })),
        matches: m.docs.map(x => ({ id: x.id, ...x.data(), created: ms(x.get('created')) })),
        matchCount: n.data().count, daily: d.data().count
      };
    }
  };
  api.vs = vs;
  QF.ready(api);
  A.getRedirectResult(auth).then(r => r && newGoogleUser(r)).catch(() => { });
  A.onAuthStateChanged(auth, emit);
}
boot();
