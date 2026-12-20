import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';

const tools = [
  ['camera_status','وضعیت اتصال، قفل و تعداد گیرنده‌ها، بدون تصویر'],
  ['camera_help','راهنمای فارسی اتصال دوربین، گواهی و OBS']
].map(([name,description]) => ({name, description, annotations: {readOnlyHint:true},
  inputSchema:{type:'object',properties:{},additionalProperties:false}}));

export async function respond({method,params = {},id}) {
  if (id == null) return;
  const envelope = {jsonrpc:'2.0', id};
  let result;
  if (method === 'initialize') {
    result = {protocolVersion:'2025-06-18', capabilities:{tools:{}},serverInfo:{name:'phone-obs',version:'1.0.0'}};
  } else if (method === 'tools/list') result = {tools};
  else if (method === 'ping') result = {};
  else if (method === 'tools/call' && tools.some(t => t.name === params.name)) {
    let text;
    if (params.name === 'camera_help') {
      text = readFileSync(new URL('./docs/kb/guide.md', import.meta.url),'utf8');
    } else {
      try {
        const response = await fetch('http://127.0.0.1:8765/api/status',
          {signal:AbortSignal.timeout(2000),redirect:'error'});
        const {live,locked,receivers,quality} = await response.json();
        if (typeof live !== 'boolean' || typeof locked !== 'boolean' || !Number.isInteger(receivers))
          throw new Error();
        text = JSON.stringify({live,locked,receivers,quality:Number(quality)||null});
      } catch { text = 'پنل در دسترس نیست.'; }
    }
    result = {content:[{type:'text',text}]};
  } else return {...envelope, error:{code:-32601,message:'درخواست پشتیبانی نمی‌شود'}};
  return {...envelope, result};
}

if (import.meta.main) {
  for await (const line of createInterface({input:process.stdin})) {
    try {
      const response = await respond(JSON.parse(line));
      if (response) console.log(JSON.stringify(response));
    } catch { console.log(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32700,message:'JSON نامعتبر'}})); }
  }
}
