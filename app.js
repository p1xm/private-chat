const $ = id => document.getElementById(id);
const items = new Map(); // الرسائل الظاهرة على الشاشة
let socket, me, recorder, markTimer;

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
  if (item.url) URL.revokeObjectURL(item.url);
  item.el.remove();
  items.delete(id);
}

function addMessage({ id, type, data, mime, from, sender }) {
  const mine = sender === socket.id;
  const el = document.createElement('div');
  el.className = 'm' + (mine ? ' me' : '');
  const who = document.createElement('small');
  who.textContent = from;
  el.append(who);
  const item = { el, who, from };
  items.set(id, item);
  const opened = () => { if (!mine) socket.emit('opened', id); };

  if (type === 'audio') {
    item.url = URL.createObjectURL(new Blob([data], { type: mime }));
    item.audio = new Audio(item.url);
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
      item.url = URL.createObjectURL(new Blob([data], { type: mime }));
      const img = new Image();
      img.src = item.url;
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
}

function startCountdown({ id, ms }) {
  const item = items.get(id);
  if (!item) return;
  let left = ms / 1000;
  const show = () => { item.who.textContent = `${item.from} · هتتحذف بعد ${left}`; };
  show();
  item.timer = setInterval(() => { left = Math.max(0, left - 1); show(); }, 1000);
}

function send(type, data, mime, done) {
  if (!socket.connected) return note('مفيش اتصال');
  socket.timeout(20000).emit('msg', { type, data, mime }, (err, res) => {
    if (err) return note('الرسالة ماوصلتش');
    if (res.error) return note(res.error);
    if (done) done();
  });
}

$('login').onsubmit = e => {
  e.preventDefault();
  me = $('name').value.trim();
  $('err').textContent = '';
  if (socket) socket.disconnect();
  socket = io({ auth: { name: me, password: $('pass').value } });

  socket.on('connect', () => {
    $('login').hidden = true;
    $('chat').hidden = false;
    watermark();
    clearInterval(markTimer);
    markTimer = setInterval(watermark, 10000);
  });
  socket.on('connect_error', er => {
    if (socket.active) return note('بحاول أتصل تاني...');
    $('chat').hidden = true;
    $('login').hidden = false;
    $('err').textContent = er.message;
  });
  socket.on('disconnect', () => {
    [...items.keys()].forEach(remove);
    $('status').textContent = 'الاتصال اتقطع';
  });
  socket.on('count', n => {
    $('status').textContent = n === 2 ? 'صاحبك متصل · دوس مطولاً عشان تشوف الرسالة' : 'مستني صاحبك...';
  });
  socket.on('msg', addMessage);
  socket.on('countdown', startCountdown);
  socket.on('delete', remove);
};

// نص
$('send').onsubmit = e => {
  e.preventDefault();
  const text = $('text').value;
  if (text.trim()) send('text', text, undefined, () => { $('text').value = ''; });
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
    const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.8));
    send('image', await blob.arrayBuffer(), 'image/jpeg');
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
      send('audio', await new Blob(chunks).arrayBuffer(), mimeType);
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
