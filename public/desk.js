import { listen, lock } from './viewer.js';
const $ = id => document.getElementById(id);
const info = await (await fetch('/api/info')).json();
$('mobile').textContent = info.phone;
$('url').value = info.desktop + '/obs';
$('drag').href = $('url').value + '?' + new URLSearchParams({
  'layer-name':'دوربین گوشی','layer-width':1920,'layer-height':1080
});
$('drag').ondragstart = e => e.dataTransfer.setData('text/uri-list', $('drag').href);
$('url').onclick = () => $('url').select();
$('name').textContent = info.name;
$('fingerprint').textContent = info.fingerprint;
$('certUrl').textContent = info.install + '/phone.cer';

let timer;
for (const button of document.querySelectorAll('[data-copy]')) {
  button.onclick = async () => {
    const field = $(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(field.value || field.textContent);
      $('toast').textContent = 'نشانی کپی شد';
    } catch {
      const selection = getSelection();
      if (field.select) field.select();
      else selection.selectAllChildren(field);
      $('toast').textContent = 'با Ctrl+C کپی کن';
    }
    $('toast').hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => $('toast').hidden = true, 2500);
  };
}
function dialog(setup) {
  $('setup').hidden = !setup;
  $('article').hidden = setup;
  $('title').textContent = setup ? 'راه‌اندازی آیفون' : 'راهنمای قاب';
  $('guide').showModal();
  $('guide').scrollTop = 0;
}
$('install').onclick = () => dialog(true);
$('help').onclick = async () => {
  if (!$('article').childElementCount) {
    const text = await (await fetch('/docs')).text();
    for (const line of text.split('\n').slice(1).filter(Boolean)) {
      const element = document.createElement(line.startsWith('## ') ? 'h2' : 'p');
      element.textContent = line.replace(/^## /,'');
      $('article').append(element);
    }
  }
  dialog(false);
};
$('back').onclick = $('close').onclick = () => $('guide').close();
$('power').onclick = () => $('shutdown').showModal();
$('cancel').onclick = () => $('shutdown').close();
$('confirm').onclick = async () => {
  $('confirm').disabled = true;
  try {
    const response = await fetch('/api/shutdown',{method:'POST',headers:{'X-Phone-OBS':'stop'}});
    if (response.status !== 204) throw new Error();
    $('shutdownTitle').textContent = 'سایت خاموش شد';
    $('shutdownText').textContent = 'این صفحه را ببند. برای اجرای بعدی فایل start.cmd را باز کن.';
    $('powerButtons').hidden = true;
    $('shutdown').oncancel = event => event.preventDefault();
    window.dispatchEvent(new Event('shutdown'));
  } catch {
    $('shutdownText').textContent = 'فرمان نرسید. پنجرهٔ اجرای سایت را بررسی کن.';
    $('confirm').disabled = false;
  }
};
let locked = false;
$('lock').onclick = () => lock(!locked);
listen(state => {
  locked = Boolean(state?.locked);
  $('lock').disabled = !state;
  $('lock').querySelector('span').textContent = locked ? 'باز کردن ورودی' : 'قفل ورودی';
  $('signal').classList.toggle('on', Boolean(state?.live));
  $('signal').textContent = !state ? 'اتصال قطع شد' : locked ? 'ورودی قفل است' : state.live ?
    'زنده · ' + (state.facing === 'user' ? 'سلفی' : 'پشت') + (state.quality ? ' · ' + state.quality+'p' : '')
    : 'آمادهٔ اتصال';
  $('empty').textContent = !state ? 'اتصال قطع شد' : locked ? 'ورودی قفل است' :
    state.live ? 'دریافت تصویر…' : 'منتظر تصویر گوشی';
  $('receivers').textContent = state?.receivers ? 'خروجی متصل است' : 'در انتظار گیرندهٔ OBS';
});
