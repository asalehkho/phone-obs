"""Parallel camera and receiver tests. No physical camera or OBS profile is used."""
import argparse
import asyncio
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.async_api import async_playwright, expect

MOCK = """
window.cameraCalls = [];
window.testTracks = [];
Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {value:async opts => {
  const facing = opts.video.facingMode.ideal;
  cameraCalls.push([facing,opts.audio]);
  const c=document.createElement('canvas');
  c.width=640; c.height=360;
  const g=c.getContext('2d');
  let i=0;
  function paint() {
    g.fillStyle=facing==='user'?'#ff3030':'#205bff';
    g.fillRect(0,0,640,360);
    g.fillStyle='white';g.fillRect(40+i++%280,80,40,40);
  }
  paint();
  const stream=c.captureStream(24);
  const t=stream.getVideoTracks()[0];
  window.testTracks.push(t);
  const timer=setInterval(()=>{if(t.readyState==='ended')clearInterval(timer);else paint()},40);
  return stream;
}});
"""

async def eventually(page, expr):
    async with asyncio.timeout(8):
        while not await page.evaluate(expr):
            await asyncio.sleep(.075)

async def case(browser, name, shots, webkit=None):
    with TemporaryDirectory(prefix='phone-obs-check-') as folder:
        server = await asyncio.create_subprocess_exec(
            'node','tests/browser-server.mjs',folder,
            stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE)
        try:
            info=json.loads(await server.stdout.readline())
            args=['--ignore-certificate-errors-spki-list='+info['pin'],
                  '--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',
                  '--disable-background-timer-throttling','--disable-renderer-backgrounding',
                  '--disable-backgrounding-occluded-windows']
            b=await browser.launch(executable_path=str(webkit),headless=True) if webkit else (
                await browser.launch(channel='chrome',args=args,headless=True))
            async with b:
                ctx=await b.new_context(viewport={'width':1366,'height':865},locale='fa-IR',
                                        ignore_https_errors=name=='webkit')
                errors=[]
                def attach(page):
                    page.on('pageerror',lambda exc:errors.append(str(exc)))
                    page.on('console',lambda msg:errors.append((page.url,msg.text,msg.location)) if msg.type=='error' else None)
                    page.set_default_timeout(10000)
                ctx.on('page',attach)

                async def load(url, init=None, size=None):
                    page=await ctx.new_page()
                    if init:
                        await page.add_init_script(init)
                    if size:
                        await page.set_viewport_size(dict(width=size[0],height=size[1]))
                    await page.goto(url,wait_until='networkidle')
                    await page.evaluate('document.fonts.ready')
                    return page

                async def snap(page, filename):
                    assert await page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
                    if shots:
                        await page.screenshot(path=str(shots/(filename+'.png')),full_page=True)

                if name=='layout':
                    desk,phone=await asyncio.gather(load(info['desktop']),load(info['phone'],size=(390,844)))
                    await expect(desk.locator('#signal')).to_contain_text('آماده')
                    await expect(desk.locator('#url')).to_have_value(info['desktop']+'/obs')
                    drag=await desk.locator('#drag').evaluate("""a=>{
                        const t=new DataTransfer();
                        a.dispatchEvent(new DragEvent('dragstart',{dataTransfer:t}));
                        return t.getData('text/uri-list')
                    }""")
                    assert drag.startswith(info['desktop']+'/obs?') and 'layer-width=1920&layer-height=1080' in drag
                    await snap(desk,'desk')
                    await snap(phone,'phone')
                    await desk.locator('#install').click()
                    await expect(desk.locator('#fingerprint')).to_have_text(info['fingerprint'])
                    await snap(desk,'setup')
                    await desk.locator('#back').click()
                    await desk.locator('#help').click()
                    await expect(desk.locator('#article')).to_contain_text('Virtual Camera')
                    await desk.keyboard.press('Escape')
                    await desk.locator('[data-copy=url]').click()
                    await expect(desk.locator('#toast')).to_be_visible()
                    for width,height in [(320,568),(844,390),(768,1024),(430,932)]:
                        await phone.set_viewport_size(dict(width=width,height=height))
                        await snap(phone,f'phone-{width}')
                        assert await phone.evaluate("document.getElementById('action').getBoundingClientRect().bottom<=innerHeight+1")
                    await desk.locator('#power').click()
                    await desk.locator('#cancel').click()
                    await expect(desk.locator('#shutdown')).to_be_hidden()
                    await desk.locator('#power').click()
                    await desk.locator('#confirm').click()
                    await expect(desk.locator('#shutdownTitle')).to_have_text('سایت خاموش شد')
                elif name=='webkit':
                    # The Windows WebKit build doesn't implement MediaStream. Verify
                    # its unavailable-camera UI and the actual receiver in this engine.
                    obs,phone=await asyncio.gather(load(info['desktop']+'/obs'),
                        load(info['phone'],"Object.defineProperty(navigator,'mediaDevices',{value:undefined})",(390,844)))
                    await expect(phone.locator('#action')).to_be_disabled()
                    await expect(phone.locator('#message')).to_contain_text('HTTPS')
                    await phone.evaluate("""async() => {
                      const canvas=document.createElement('canvas');
                      canvas.width=320;canvas.height=240;
                      const ctx=canvas.getContext('2d');
                      ctx.fillStyle='red';ctx.fillRect(0,0,320,240);
                      const blob=await new Promise(r=>canvas.toBlob(r,'image/jpeg'));
                      window.ws=new WebSocket('wss://'+location.host+'/send');
                      ws.onopen=()=>ws.send(blob);
                    }""")
                    await expect(obs.locator('#feed')).to_be_visible()
                    assert await obs.evaluate("document.querySelector('#feed').getContext('2d').getImageData(5,5,1,1).data[0]>210")
                    await phone.evaluate("ws.close()")
                    await expect(obs.locator('#feed')).to_be_hidden()
                elif name=='denied':
                    page=await load(info['phone'],"navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('denied','NotAllowedError')}")
                    await page.locator('#action').click()
                    await expect(page.locator('#message')).to_contain_text('دسترسی')
                    await expect(page.locator('#action')).to_contain_text('شروع')
                else:
                    desk,obs,phone=await asyncio.gather(load(info['desktop']),load(info['desktop']+'/obs'),
                        load(info['phone'],MOCK if name=='switch' else None,(390,844)))
                    await expect(obs.locator('#feed')).to_be_hidden()
                    assert not (await obs.locator('body').inner_text()).strip()
                    await phone.locator('#action').click()
                    await expect(phone.locator('#signal')).to_have_text('در حال ارسال')
                    await expect(obs.locator('#feed')).to_be_visible()
                    await expect(desk.locator('#feed')).to_be_visible()
                    await expect(phone.locator('#message')).to_contain_text('گیرنده وصل')
                    assert await phone.evaluate("document.getElementById('preview').srcObject.getAudioTracks().length===0")
                    if name=='switch':
                        pixel="document.querySelector('#feed').getContext('2d').getImageData(5,5,1,1).data"
                        await eventually(obs,pixel+'[2]>210')
                        await phone.get_by_role('button',name='سلفی').click()
                        await eventually(obs,pixel+'[0]>210')
                        await expect(desk.locator('#signal')).to_contain_text('سلفی')
                        await phone.locator('#quality').select_option('480')
                        await expect(desk.locator('#signal')).to_contain_text('480p')
                        assert await phone.evaluate('cameraCalls')==[['environment',False],['user',False],['user',False]]
                        await snap(phone,'sending')
                        await desk.locator('#lock').click()
                        await expect(obs.locator('#feed')).to_be_hidden()
                        await expect(phone.locator('#message')).to_contain_text('قفل')
                        assert await phone.evaluate("testTracks.every(x=>x.readyState==='ended')")
                        await desk.locator('#lock').click()
                        await expect(desk.locator('#signal')).to_contain_text('آماده')
                        await phone.locator('#action').click()
                        await expect(obs.locator('#feed')).to_be_visible()
                    else:
                        await obs.evaluate("""() => {
                            const c=document.querySelector('#feed');
                            window.frame=c.toDataURL(); window.start=performance.now();
                        }""")
                        await eventually(obs,"document.querySelector('#feed').toDataURL()!==window.frame")
                        print('frames',await obs.evaluate("[document.querySelector('#feed').width,document.querySelector('#feed').height]"))
                        await snap(desk,'live')
                        await obs.reload(wait_until='networkidle')
                        await expect(obs.locator('#feed')).to_be_visible()
                    await phone.locator('#action').click()
                    await expect(obs.locator('#feed')).to_be_hidden()
                    await expect(desk.locator('#feed')).to_be_hidden()
                    assert await obs.evaluate("document.querySelector('#feed').getContext('2d').getImageData(5,5,1,1).data[3]===0")
                assert not errors,errors
                print('pass', name)
        finally:
            server.stdin.close()
            await asyncio.wait_for(server.wait(),5)

async def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--shots',type=Path)
    parser.add_argument('--webkit',type=Path)
    opt=parser.parse_args()
    async with async_playwright() as p:
        runs=[case(p.chromium,k,opt.shots) for k in ('layout','denied','switch','frames')]
        if opt.webkit:
            runs.append(case(p.webkit,'webkit',None,opt.webkit))
        results=await asyncio.gather(*runs,return_exceptions=True)
        for result in results:
            if isinstance(result,Exception):
                print(repr(result))
        if any(isinstance(r,Exception) for r in results):
            raise ExceptionGroup('Browser tests',[e for e in results if isinstance(e,Exception)])

if __name__=='__main__':
    asyncio.run(main())
