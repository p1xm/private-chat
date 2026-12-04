const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');

const PASSWORD = process.env.CHAT_PASSWORD;
if (!PASSWORD || PASSWORD.length < 8) {
  console.error('لازم تحط CHAT_PASSWORD (8 حروف على الأقل)');
  process.exit(1);
}
const DELETE_AFTER = 6000;

const app = express();
// ملفات محددة بس هي اللي تتفتح من المتصفح
for (const [url, file] of [['/', 'index.html'], ['/style.css', 'style.css'], ['/app.js', 'app.js']]) {
  app.get(url, (req, res) => res.set('Cache-Control', 'no-store').sendFile(path.join(__dirname, file)));
}
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 3e6 });

const fails = new Map();
const pending = new Map(); // رقم الرسالة -> مين بعتها (المحتوى مش بيتخزن)
const online = () => io.of('/').sockets.size;

io.use((socket, next) => {
  const ip = socket.handshake.address;
  let f = fails.get(ip);
  if (!f || Date.now() > f.until) f = { n: 0, until: Date.now() + 60000 };
  if (f.n >= 10) return next(new Error('محاولات كتير، استنى دقيقة'));
  const { password, name } = socket.handshake.auth;
  if (password !== PASSWORD) {
    f.n++;
    fails.set(ip, f);
    return next(new Error('كلمة السر غلط'));
  }
  if (online() >= 2) return next(new Error('الشات فيه شخصين بالفعل'));
  socket.data.name = String(name || 'مجهول').slice(0, 20);
  next();
});

function valid(type, data, mime) {
  if (type === 'text') return typeof data === 'string' && data.trim() !== '' && data.length <= 1000;
  if (!Buffer.isBuffer(data) || data.length === 0 || data.length > 2.5e6) return false;
  if (type === 'image') return mime === 'image/jpeg';
  if (type === 'audio') return typeof mime === 'string' && /^audio\/(webm|mp4|ogg)(;.*)?$/.test(mime);
  return false;
}

io.on('connection', socket => {
  io.emit('count', online());

  socket.on('msg', (m, reply) => {
    if (typeof reply !== 'function') return;
    const { type, data, mime } = m || {};
    if (!valid(type, data, mime)) return reply({ error: 'الرسالة كبيرة أو مش مدعومة' });
    if (online() < 2) return reply({ error: 'صاحبك مش متصل' });
    const id = crypto.randomUUID();
    pending.set(id, { sender: socket.id, opened: false });
    io.emit('msg', { id, type, data, mime, from: socket.data.name, sender: socket.id });
    reply({});
  });

  // المستلم فتح الرسالة: ابدأ العد
  socket.on('opened', id => {
    const p = pending.get(id);
    if (!p || p.opened || p.sender === socket.id) return;
    p.opened = true;
    io.emit('countdown', { id, ms: DELETE_AFTER });
    setTimeout(() => {
      pending.delete(id);
      io.emit('delete', id);
    }, DELETE_AFTER);
  });

  socket.on('disconnect', () => {
    io.emit('count', online());
    if (online() === 0) pending.clear();
  });
});

server.listen(process.env.PORT || 3000, () => console.log('الموقع شغال'));
