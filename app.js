const $ = id => document.getElementById(id);
const DELETE_AFTER = 6000;
const items = new Map(); // الرسائل الظاهرة على الشاشة
let me, uid, db, messages, offset = 0, recorder, markTimer;

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const now = () => Date.now() + offset; // وقت السيرفر

const note = t => {
  $('note').textContent = t;
  setTimeout(() => { if ($('note').textContent === t) $('note').textContent = ''; }, 4000);
};

function watermark() {
  const stamp = `${me} • ${new Date().toLocaleString('en-GB')}`;
  $('mark').textContent = Array(250).fill(stamp).join('      ');
}

function remove(id) {
  const item = items.get(id);
  if (!item) return;
  clearInterval(item.timer);
  if (item.audio) item.audio.pause();
  item.el.remove();
  items.delete(id);
}

function addMessage(snap) {
  const id = snap.key;
  const { type, data, name, from, openedAt } = snap.val();
  if (openedAt && now() >= openedAt + DELETE_AFTER) return snap.ref.remove();
  const mine = from === uid;
  const el = document.createElement('div');
  el.className = 'm' + (mine ? ' me' : '');
  const who = document.createElement('small');
  who.textContent = name;
  el.append(who);
  const item = { el, who, name };
  items.set(id, item);
  // المستلم فتح الرسالة: سجل وقت الفتح
  const opened = () => {
    if (mine || item.opened) return;
    item.opened = true;
    snap.ref.child('openedAt').set(firebase.database.ServerValue.TIMESTAMP).catch(() => {});
  };

  if (type === 'audio') {
    item.audio = new Audio(data);
    const play = document.createElement('button');
    play.type = 'button';
    play.textContent = '▶ رسالة صوتية';
    play.onclick = () => item.audio.play().catch(() => note('المتصفح مش قادر يشغل الصوت'));
    item.audio.onended = opened; // العد يبدأ بعد ما السماع يخلص
    el.append(play);
  } else {
    const body = document.createElement('div');
    body.className = 'body';
    let ready = Promise.resolve();
    if (type === 'image') {
      const img = new Image();
      img.src = data;
      img.draggable = false;
      ready = img.decode().catch(() => {});
      body.append(img);
    } else {
      body.textContent = data;
    }
    el.append(body);
    // المحتوى يظهر طول ما انت ضاغط بس
    el.onpointerdown = () => { el.classList.add('show'); ready.then(opened); };
    el.onpointerup = el.onpointerleave = el.onpointercancel = () => el.classList.remove('show');
  }
  $('list').append(el);
  $('list').scrollTop = $('list').scrollHeight;
  if (openedAt) startCountdown(snap);
}

function startCountdown(snap) {
  const item = items.get(snap.key);
  const openedAt = snap.val().openedAt;
  if (!item || !openedAt || item.timer) return;
  item.opened = true;
  const tick = () => {
    const left = openedAt + DELETE_AFTER - now();
    if (left <= 0) {
      remove(snap.key);
      snap.ref.remove();
    } else {
      item.who.textContent = `${item.name} · هتتحذف بعد ${Math.ceil(left / 1000)}`;
    }
  };
  item.timer = setInterval(tick, 250);
  tick();
}

async function send(type, data, done) {
  if (data.length > 2000000) return note('الملف كبير قوي');
  try {
    await messages.push({ from: uid, name: me, type, data, createdAt: firebase.database.ServerValue.TIMESTAMP });
    if (done) done();
  } catch {
    note('الرسالة ماوصلتش');
  }
}

const toDataURL = blob => new Promise(resolve => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.readAsDataURL(blob);
});

function stop() {
  if (db) db.ref().off();
  if (messages) messages.off();
  [...items.keys()].forEach(remove);
  clearInterval(markTimer);
  $('chat').hidden = true;
  $('login').hidden = false;
}

function start(user) {
  uid = user.uid;
  db = firebase.database();
  messages = db.ref('messages');
  const fail = () => { $('err').textContent = 'الحساب ده مش مسموح له'; stop(); auth.signOut(); };

  db.ref('.info/serverTimeOffset').on('value', s => { offset = s.val() || 0; });

  // مين متصل دلوقتي
  const mineRef = db.ref('presence/' + uid);
  db.ref('.info/connected').on('value', s => {
    if (!s.val()) return;
    const conn = mineRef.push();
    conn.onDisconnect().remove().then(() => conn.set(true)).catch(() => {});
  });
  db.ref('presence').on('value', s => {
    const other = Object.keys(s.val() || {}).some(k => k !== uid);
    $('status').textContent = other ? 'صاحبك متصل · دوس مطولاً عشان تشوف الرسالة' : 'صاحبك مش متصل دلوقتي';
  }, fail);

  messages.on('child_added', addMessage, fail);
  messages.on('child_changed', startCountdown);
  messages.on('child_removed', s => remove(s.key));

  $('login').hidden = true;
  $('chat').hidden = false;
  watermark();
  markTimer = setInterval(watermark, 10000);
}

$('login').onsubmit = async e => {
  e.preventDefault();
  me = $('name').value.trim().toLowerCase().slice(0, 20);
  $('err').textContent = '';
  if (!/^[a-z0-9_.-]+$/.test(me)) {
    $('err').textContent = 'اكتب الاسم بحروف انجليزي وأرقام بس';
    return;
  }
  try {
    await auth.setPersistence(firebase.auth.Auth.Persistence.NONE); // كلمة السر مطلوبة كل مرة
    const { user } = await auth.signInWithEmailAndPassword(me + '@private-chat.app', $('pass').value);
    $('pass').value = '';
    start(user);
  } catch {
    $('err').textContent = 'الاسم أو كلمة السر غلط';
  }
};

// نص
$('send').onsubmit = e => {
  e.preventDefault();
  const text = $('text').value;
  if (text.trim()) send('text', text, () => { $('text').value = ''; });
};

// صور: بنصغرها قبل الإرسال (وده بيشيل بيانات الموقع منها)
$('file').onchange = async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file) return;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.7));
    await send('image', await toDataURL(blob));
  } catch {
    note('مش قادر أفتح الصورة دي');
  } finally {
    URL.revokeObjectURL(url);
  }
};

// صوت: دوسة تبدأ التسجيل، ودوسة تبعت (أقصى حاجة دقيقة)
$('rec').onclick = async () => {
  if (recorder) {
    if (recorder !== 'starting') recorder.stop();
    return;
  }
  recorder = 'starting';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = ['audio/mp4', 'audio/webm', 'audio/ogg'].find(t => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 });
    const chunks = [];
    const limit = setTimeout(() => rec.state === 'recording' && rec.stop(), 60000);
    rec.ondataavailable = e => chunks.push(e.data);
    rec.onstop = async () => {
      clearTimeout(limit);
      stream.getTracks().forEach(t => t.stop());
      recorder = null;
      $('rec').classList.remove('on');
      $('rec').textContent = '🎤';
      send('audio', await toDataURL(new Blob(chunks, { type: mimeType })));
    };
    rec.start();
    recorder = rec;
    $('rec').classList.add('on');
    $('rec').textContent = '⏹';
  } catch {
    recorder = null;
    note('لازم تسمح باستخدام الميكروفون (والموقع يكون https)');
  }
};

// التغبيش: شريط الإشعارات، تبديل التطبيقات، زرار PrintScreen
const hide = () => {
  document.body.classList.add('hide');
  items.forEach(i => i.el.classList.remove('show'));
};
const unhide = () => document.body.classList.remove('hide');
addEventListener('blur', hide);
addEventListener('focus', unhide);
$('shield').onclick = unhide;
document.addEventListener('visibilitychange', () => (document.hidden ? hide() : unhide()));
addEventListener('keyup', e => { if (e.key === 'PrintScreen') hide(); });

// منع النسخ والحفظ العادي
['contextmenu', 'copy', 'cut', 'dragstart'].forEach(n => addEventListener(n, e => e.preventDefault()));
