import json,os,sys
from playwright.sync_api import sync_playwright
B='http://localhost:8899/'
px=os.environ.get('HTTPS_PROXY')
MET='''()=>{const vw=document.documentElement.clientWidth;const vis=e=>{const r=e.getBoundingClientRect();return r.width&&r.height&&getComputedStyle(e).visibility!='hidden'};
const c=[...document.querySelectorAll('button,a,input,select,textarea,summary')].filter(vis);
const small=c.filter(e=>{const r=e.getBoundingClientRect();return e.type!='checkbox'&&e.type!='radio'&&(r.height<36)});
const fs={};const w=document.createTreeWalker(document.body,4);while(w.nextNode()){const t=w.currentNode;if(t.data.trim()&&vis(t.parentElement)){const s=getComputedStyle(t.parentElement).fontSize;fs[s]=(fs[s]||0)+t.data.trim().length}}
const over=[...document.querySelectorAll('main *')].filter(e=>vis(e)&&e.getBoundingClientRect().right>vw+2).slice(0,4).map(e=>e.tagName+'.'+e.className);
return {h:document.documentElement.scrollHeight,sw:document.documentElement.scrollWidth,vw,buttons:c.filter(e=>e.tagName=='BUTTON').length,controls:c.length,small:small.length,smallEx:small.slice(0,8).map(e=>(e.innerText||e.type||'').slice(0,12)+':'+Math.round(e.getBoundingClientRect().height)),fs,over}}'''
with sync_playwright() as p:
  b=p.chromium.launch(executable_path='/usr/bin/google-chrome' if 0 else None,proxy={'server':px} if px else None)
  for name,vw,vh,mob in (('m',390,844,True),('d',1280,800,False)):
    c=b.new_context(viewport={'width':vw,'height':vh},is_mobile=mob,has_touch=mob,locale='zh-TW',ignore_https_errors=True)
    pg=c.new_page(); errs=[];res=[]
    pg.on('console',lambda m:errs.append(m.text[:200]) if m.type in('error','warning') else None); pg.on('pageerror',lambda e:errs.append('PE '+str(e)[:200]))
    pg.goto(B,wait_until='load'); pg.wait_for_selector('.samplebar',timeout=30000); 
    print(name,'nav',pg.evaluate('''()=>{const n=performance.getEntriesByType('navigation')[0];return {dcl:Math.round(n.domContentLoadedEventEnd),load:Math.round(n.loadEventEnd),fcp:Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime||0),now:Math.round(performance.now())}}'''))
    pg.wait_for_timeout(5000)
    if name=='m':
      print(json.dumps(pg.evaluate('''()=>performance.getEntriesByType('resource').map(r=>[Math.round(r.startTime),Math.round(r.duration),r.encodedBodySize,r.name.replace(location.origin,'').slice(0,90)])'''),ensure_ascii=False).replace('],','],\n'))
      print('cache',pg.evaluate('''async()=>{let o={};for(const k of await caches.keys()){const c=await caches.open(k);let s=0,n=0;for(const r of await c.matchAll()){s+=(await r.blob()).size;n++}o[k]=[n,s]}return o}'''))
    def shot(tag):
      pg.wait_for_timeout(1500); pg.screenshot(path=f'{name}-{tag}.png',full_page=True); print(name,tag,json.dumps(pg.evaluate(MET),ensure_ascii=False))
    shot('home')
    for t in ('pages','tools','templates','help','settings'):
      pg.evaluate(f"location.hash='#/{t}'"); shot(t)
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(1500)
    pg.locator('.samplebar button').first.click(); pg.wait_for_timeout(2500); base=pg.evaluate('location.hash'); print(base)
    for s in ('outline','audio','transcript','analyze','merge','mark','export'):
      pg.evaluate(f"location.hash='#/p/'+{json.dumps(base)}.split('/')[2]+'/{s}'"); shot('s-'+s)
    print('errs',errs[:12]); c.close()
