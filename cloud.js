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

  const fb = app.initializeApp(cfg);
  const auth = A.getAuth(fb);
  const db = F.initializeFirestore(fb, { ignoreUndefinedProperties: true });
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
    async out() { await A.signOut(auth); },
    // Erase the account: private data, leaderboard entries, then the login itself.
    async deleteAccount(dailyDays) {
      const id = uid();
      try {
        await Promise.all([F.deleteDoc(userDoc()), F.deleteDoc(boardDoc()), ...dailyDays.map(d => F.deleteDoc(F.doc(db, 'daily', d, 'scores', id)).catch(() => { }))]);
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
  QF.ready(api);
  A.getRedirectResult(auth).then(r => r && newGoogleUser(r)).catch(() => { });
  A.onAuthStateChanged(auth, emit);
}
boot();
