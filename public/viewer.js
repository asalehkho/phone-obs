const canvas = document.getElementById('feed');
const ctx = canvas.getContext('2d');
const monitor = document.body.classList.contains('desk');
let socket, pending, drawing = false, generation = 0, timeout;

function clear() {
  generation++;
  pending = null;
  canvas.hidden = true;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  clearTimeout(timeout);
  document.getElementById('standby')?.removeAttribute('hidden');
}

async function draw() {
  drawing = true;
  while (pending) {
    const blob = pending;
    const seq = generation;
    pending = null;
    let frame;
    try {
      frame = await createImageBitmap(blob);
      if (seq !== generation) continue;
      if (canvas.width !== frame.width || canvas.height !== frame.height) {
        canvas.width = frame.width;
        canvas.height = frame.height;
      }
      ctx.drawImage(frame,0,0);
      canvas.hidden = false;
      document.getElementById('standby')?.setAttribute('hidden','');
      clearTimeout(timeout);
      timeout = setTimeout(clear, 1800);
    } catch { clear(); }
    finally { frame?.close(); }
  }
  drawing = false;
}

export function listen(status) {
  let stopped = false;
  if (monitor) window.addEventListener('shutdown', () => {
    stopped = true;
    socket?.close();
    clear();
  });
  function connect() {
    if (stopped) return;
    socket = new WebSocket('ws://' + location.host + (monitor ? '/monitor' : '/watch'));
    socket.onmessage = ({data}) => {
      if (typeof data === 'string') {
        const msg = JSON.parse(data);
        if (!msg.live) clear();
        status?.(msg);
      } else {
        pending = data;
        if (!drawing) draw();
      }
    };
    socket.onclose = () => {
      clear();
      status?.(null);
      if (!stopped) setTimeout(connect, 1200);
    };
  }
  connect();
}

export function lock(value) {
  if (monitor && socket?.readyState === 1) socket.send(JSON.stringify({type:'lock',value}));
}

if (!monitor) listen();
