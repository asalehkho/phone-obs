const $ = id => document.getElementById(id);
const preview = $('preview');
const lenses = [...document.querySelectorAll('[data-facing]')];
const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d', {alpha:false});
let facing = 'environment', stream, socket, wake, started;
let active = false, opening = false, generation = 0, outstanding = 0, lastReply = 0;

function message(text, error = false) {
  $('message').textContent = text;
  $('message').classList.toggle('error',error);
}
function ui() {
  for (const lens of lenses) {
    lens.setAttribute('aria-pressed',lens.dataset.facing === facing);
    lens.disabled = opening;
  }
  $('quality').disabled = opening;
  $('action').classList.toggle('stop',active);
  $('label').textContent = active ? 'توقف ارسال' : 'شروع ارسال';
  $('signal').textContent = opening ? 'در حال اتصال…' : active ? 'در حال ارسال' : 'دوربین خاموش';
  $('signal').classList.toggle('on',active && !opening);
  $('clock').hidden = !active || opening;
  preview.classList.toggle('selfie', facing === 'user');
}
function release() {
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  preview.srcObject = null;
  preview.hidden = true;
  $('idle').hidden = false;
}
function stop(reason) {
  generation++;
  active = opening = false;
  socket?.close();
  socket = null;
  release();
  wake?.release().catch(()=>{});
  wake = null;
  message(reason || 'ارسال متوقف شد. دوربین خاموش است.', Boolean(reason));
  ui();
}
async function keepAwake() {
  if (!navigator.wakeLock || wake || !active) return;
  try {
    const handle = await navigator.wakeLock.request('screen');
    if (!active) return handle.release();
    wake = handle;
    handle.addEventListener('release', () => { if (wake === handle) wake = null; });
  } catch { /* Screen Wake Lock may be disabled in low power mode. */ }
}

function pump(seq) {
  let last = 0, encoding = false;
  const quality = Number($('quality').value);
  const maxLongEdge = Math.round(quality*16/9);
  function frame(now) {
    if (seq !== generation || !active || socket?.readyState !== 1) return;
    if (preview.requestVideoFrameCallback) preview.requestVideoFrameCallback(frame);
    else requestAnimationFrame(frame);
    if (opening || encoding || outstanding >= 2 || socket.bufferedAmount > 256000 ||
      now-last < 31 || preview.readyState < 2 || !preview.videoWidth) return;
    last = now;
    const w = preview.videoWidth, h = preview.videoHeight;
    const ratio = Math.min(1, maxLongEdge / Math.max(w,h), quality / Math.min(w,h));
    const width = Math.round(w*ratio), height = Math.round(h*ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.drawImage(preview,0,0,width,height);
    encoding = true;
    canvas.toBlob(blob => {
      encoding = false;
      if (seq !== generation || socket?.readyState !== 1) return;
      if (!blob || blob.size > 2*1024*1024) return stop('کیفیت پایین‌تر را انتخاب کن و دوباره بفرست.');
      socket.send(blob);
      outstanding++;
    },'image/jpeg',quality === 1080 ? 0.84 : 0.8);
  }
  requestAnimationFrame(frame);
}

function connect() {
  const ws = new WebSocket('wss://'+location.host+'/send');
  let first = true;
  socket = ws;
  lastReply = Date.now();
  outstanding = 0;
  ws.onmessage = ({data}) => {
    if (socket !== ws) return;
    const m = JSON.parse(data);
    lastReply = Date.now();
    if (m.type === 'ack') { outstanding = Math.max(0,outstanding-1); return; }
    if (!m.live || m.locked) return;
    if (first) { first = false; ready(); }
    message(m.receivers ? 'گیرنده وصل است. صفحه را باز نگه دار.' : 'تصویر به رایانه می‌رسد. منتظر گیرندهٔ OBS هستیم.');
  };
  ws.onclose = event => {
    if (socket !== ws) return;
    stop(event.reason === 'locked' ? 'ورودی قفل است. از پنل رایانه بازش کن.' :
      event.reason === 'busy' ? 'گوشی دیگری در حال ارسال است. ابتدا آن را متوقف کن.' :
      'ارتباط قطع شد. شبکه را بررسی کن و دوباره شروع کن.');
  };
}
function ready() {
  opening = false;
  lastReply = Date.now();
  socket.send(JSON.stringify({type:'camera',facing,quality:Number($('quality').value)}));
  started ||= Date.now();
  ui();
  keepAwake();
  pump(generation);
}
async function capture() {
  const seq = ++generation;
  active = opening = true;
  release();
  ui();
  message('اگر مرورگر پرسید، دسترسی به دوربین را مجاز کن.');
  try {
    const height = Number($('quality').value);
    const video = {facingMode:{ideal:facing},width:{ideal:Math.round(height*16/9)},
      height:{ideal:height},frameRate:{ideal:30,max:30}};
    const next = await navigator.mediaDevices.getUserMedia({video,audio:false});
    if (seq !== generation) { next.getTracks().forEach(t=>t.stop()); return; }
    stream = next;
    const track = stream.getVideoTracks()[0];
    const actual = track.getSettings?.().facingMode;
    if (actual && actual !== facing) return stop('این دوربین در دسترس نیست. دوربین دیگر را انتخاب کن.');
    track.onended = () => {
      if (seq === generation) stop('دسترسی دوربین قطع شد. دوباره شروع کن.');
    };
    preview.srcObject = stream;
    preview.hidden = false;
    $('idle').hidden = true;
    await preview.play();
    if (seq !== generation) return;
    if (socket?.readyState === 1) {
      ready();
      message('دوربین آماده است. صفحه را باز نگه دار.');
    } else connect();
  } catch (e) {
    if (seq !== generation) return;
    stop(e.name === 'NotAllowedError' ? 'در تنظیمات این سایت، دسترسی دوربین را مجاز کن.' :
      e.name === 'NotFoundError' ? 'دوربین پیدا نشد. دوربین دیگر را امتحان کن.' :
      'دوربین باز نشد. برنامه‌های دوربین را ببند و دوباره تلاش کن.');
  }
}
$('action').onclick = () => {
  if (active) return stop();
  started = 0;
  $('clock').textContent = '00:00';
  capture();
};
for (const button of lenses) button.onclick = () => {
  if (facing === button.dataset.facing) return;
  facing = button.dataset.facing;
  if (active) capture();
  else ui();
};
$('quality').onchange = () => { if (active) capture(); };
window.addEventListener('pagehide', () => stop());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && active) {
    keepAwake();
    if (stream) preview.play().catch(()=>stop('صفحه دوباره باز شد. ارسال را آغاز کن.'));
  }
});
setInterval(() => {
  if (!active || !socket) return;
  if (Date.now() - lastReply > 10000) return stop('ارتباط با رایانه قطع شد. دوباره شروع کن.');
  if (started) {
    const seconds = Math.floor((Date.now() - started)/1000);
    $('clock').textContent = [Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
  }
}, 500);
if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
  $('action').disabled = true;
  message('صفحه را با HTTPS و گواهی معتبر در Safari یا Chrome باز کن.', true);
}
ui();
