// Tickmath notification sender: a Google Apps Script web app in the project owner's Google account.
// The free Firebase plan can't run server code, so this sends challenge and friend-request notifications
// through Firebase Cloud Messaging. It only sends what the database confirms: it reads the match or
// friend request with the caller's own sign-in, so the database rules decide what they may notify about.
// Deploy as: Web app, Execute as "Me", Who has access "Anyone". Manifest: tools/push-sender.appsscript.json.
var PROJECT = 'quickfire-d3b93';
var API_KEY = 'AIzaSyCfeZ2V3zffZKBTS8FAkrNnpipECxXcPBQ';
var SITE = 'https://khalil02082008.github.io/tickmath/';
var FS = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/';
var MODES = { classic: 'Classic', warm: 'Warm-up', quant: 'Quant', ib: 'Banking', hard: 'Hardcore' };

function doGet() { return out({ ok: true, service: 'tickmath-push' }); }

function doPost(e) {
  try { return out(handle(JSON.parse(e.postData.contents))); }
  catch (err) { return out({ ok: false, err: String((err && err.message) || err) }); }
}

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function handle(b) {
  if (!b || typeof b.idToken !== 'string') throw new Error('not signed in');
  if (b.op === 'reg' || b.op === 'unreg') {
    var me = uidOf(b.idToken), token = String(b.token || '').slice(0, 500);
    if (!token) throw new Error('no device token');
    var lock = LockService.getScriptLock(); lock.waitLock(10000);
    try {
      var all = PropertiesService.getScriptProperties().getProperties();
      // A device belongs to one account at a time: drop it from anyone else first.
      Object.keys(all).forEach(function (k) {
        if (k.indexOf('t_') === 0 && k !== 't_' + me && all[k].indexOf(token) >= 0) saveTokens(k.slice(2), JSON.parse(all[k]).filter(function (t) { return t !== token; }));
      });
      var list = tokens(me).filter(function (t) { return t !== token; });
      if (b.op === 'reg') list.push(token);
      saveTokens(me, list.slice(-5));
    } finally { lock.releaseLock(); }
    return { ok: true };
  }
  if (b.op === 'test') {
    var r = sendTo(uidOf(b.idToken), 'Tickmath', 'Notifications work. Challenges and friend requests will show up here.', 'test', SITE + '#vs');
    if (!r.sent) throw new Error(r.err || 'no device registered');
    return { ok: true, sent: r.sent };
  }
  if (b.op === 'match') {
    var id = String(b.id || '');
    if (!/^[A-Za-z0-9]{1,40}$/.test(id) || seen('m' + id)) return { ok: true, sent: 0 };
    var f = read('matches/' + id, b.idToken);
    if (!f || str(f.status) !== 'invite' || age(f.created) > 180000) return { ok: true, sent: 0 };
    var from = str(f.from), to = str(f.to), mode = MODES[str(f.mode)] || 'Classic', dur = +num(f.dur) || 60;
    var r2 = sendTo(to, 'Challenge from @' + name(f, from), mode + ' · ' + (dur < 60 ? dur + ' s' : dur / 60 + ' min') + '. Tap to play now.', 'ch-' + id, SITE + '#vs');
    return { ok: true, sent: r2.sent };
  }
  if (b.op === 'friend') {
    var pid = String(b.id || '');
    if (!/^[A-Za-z0-9]{1,40}_[A-Za-z0-9]{1,40}$/.test(pid) || seen('f' + pid)) return { ok: true, sent: 0 };
    var g = read('friends/' + pid, b.idToken);
    if (!g || str(g.status) !== 'pending' || age(g.at) > 600000) return { ok: true, sent: 0 };
    var r3 = sendTo(str(g.to), 'Friend request', '@' + name(g, str(g.from)) + ' wants to be friends on Tickmath.', 'fr-' + pid, SITE + '#vs');
    return { ok: true, sent: r3.sent };
  }
  throw new Error('unknown request');
}

// Who is calling: checked with Firebase Authentication.
function uidOf(idToken) {
  var r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY,
    { method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true });
  var j = JSON.parse(r.getContentText());
  if (r.getResponseCode() !== 200 || !j.users || !j.users[0]) throw new Error('sign-in expired');
  return j.users[0].localId;
}

// Reads a document as the caller, so the database rules apply to them.
function read(path, idToken) {
  var r = UrlFetchApp.fetch(FS + path + '?key=' + API_KEY, { headers: { Authorization: 'Bearer ' + idToken }, muteHttpExceptions: true });
  return r.getResponseCode() === 200 ? (JSON.parse(r.getContentText()).fields || {}) : null;
}
function str(v) { return v && v.stringValue || ''; }
function num(v) { return v && (v.integerValue || v.doubleValue) || 0; }
function age(v) { var t = v && v.timestampValue ? Date.parse(v.timestampValue) : 0; return t ? Date.now() - t : Infinity; }
function name(f, id) { var m = f.names && f.names.mapValue && f.names.mapValue.fields; return (m && m[id] && m[id].stringValue || 'player').slice(0, 24); }
function seen(key) { var c = CacheService.getScriptCache(); if (c.get(key)) return true; c.put(key, '1', 600); return false; }

function tokens(uid) { var v = PropertiesService.getScriptProperties().getProperty('t_' + uid); return v ? JSON.parse(v) : []; }
function saveTokens(uid, list) { var p = PropertiesService.getScriptProperties(); if (list.length) p.setProperty('t_' + uid, JSON.stringify(list)); else p.deleteProperty('t_' + uid); }

function sendTo(uid, title, body, tag, link) {
  var list = tokens(uid), sent = 0, err = '', gone = [];
  list.forEach(function (t) {
    var r = UrlFetchApp.fetch('https://fcm.googleapis.com/v1/projects/' + PROJECT + '/messages:send', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': PROJECT },
      payload: JSON.stringify({ message: { token: t, webpush: { headers: { TTL: '300', Urgency: 'high' }, data: { title: title, body: body, tag: tag, link: link } } } })
    });
    var code = r.getResponseCode(), text = r.getContentText();
    if (code === 200) sent++;
    else { err = code + ' ' + text.slice(0, 300); if (code === 404 || /UNREGISTERED|registration-token-not-registered/.test(text)) gone.push(t); }
  });
  if (gone.length) saveTokens(uid, list.filter(function (t) { return gone.indexOf(t) < 0; }));
  return { sent: sent, err: err };
}
