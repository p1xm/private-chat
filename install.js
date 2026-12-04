// زر تنزيل الموقع كتطبيق
const installBtn = document.getElementById('install');
const installHint = document.getElementById('install-hint');
let installEvent;

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

if (!installed) {
  if (isIOS) {
    // آيفون: مفيش زر تلقائي، بنشرح الطريقة
    installBtn.hidden = false;
    installBtn.onclick = () => {
      installHint.hidden = false;
      installHint.textContent = 'في سفاري: دوس زر المشاركة ثم "إضافة إلى الشاشة الرئيسية"';
    };
  } else {
    addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      installEvent = e;
      installBtn.hidden = false;
    });
    installBtn.onclick = async () => {
      if (!installEvent) return;
      installEvent.prompt();
      await installEvent.userChoice;
      installEvent = null;
      installBtn.hidden = true;
    };
  }
}
addEventListener('appinstalled', () => { installBtn.hidden = true; });
