"""逐頁截圖＋檢查（已有聚會／沒有聚會、手機／電腦）：藏不住的按鈕、超出畫面、太小的可點區域、主控台錯誤。
先建置並在 8899 開站；用法：python3 tools/e2e/shots_049.py [輸出資料夾]"""
import json, sys, os
from playwright.sync_api import sync_playwright
OUT=sys.argv[1] if len(sys.argv)>1 else '/tmp/shots'; os.makedirs(OUT,exist_ok=True); B='http://localhost:8899/'
SEED='''async(n)=>{const db=await new Promise(r=>{const q=indexedDB.open('recovery-transcript');q.onsuccess=()=>r(q.result)});
 const all=await new Promise(r=>{const q=db.transaction('projects').objectStore('projects').getAll();q.onsuccess=()=>r(q.result)});
 const m=all.find(p=>p.sample==='message'),t=all.find(p=>p.sample==='meeting');
 const x=db.transaction('projects','readwrite'),s=x.objectStore('projects');
 for(let i=0;i<n;i++){const c=JSON.parse(JSON.stringify(i%5===4&&t?t:m));c.id='seed'+i;c.sample=false;c.name='2026年十二月半年度訓練 第'+(i+1)+'篇';c.updated=Date.now()-i*1000;if(i===2){c.outline={text:''};c.merge=null;c.analysis=null}s.put(c)}
 await new Promise(r=>x.oncomplete=r)}'''
CHK='''()=>{const vw=document.documentElement.clientWidth;const shown=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0};
 const hid=[...document.querySelectorAll('[hidden]')].filter(e=>shown(e)&&getComputedStyle(e).display!=='none').map(e=>e.className+':'+e.textContent.slice(0,12));
 const small=[...document.querySelectorAll('main button,main a,main summary,main select,.foot a')].filter(e=>shown(e)&&e.getBoundingClientRect().height<43.5).map(e=>e.textContent.trim().slice(0,10)+'='+Math.round(e.getBoundingClientRect().height));
 const over=[...document.querySelectorAll('main *')].filter(e=>shown(e)&&e.getBoundingClientRect().right>vw+2&&!e.closest('.stepbar,.tablewrap,.tbl,.doc')).map(e=>e.tagName+'.'+e.className).slice(0,4);
 return {h:document.documentElement.scrollHeight,ctl:[...document.querySelectorAll('main button,main a,main summary,main input,main select')].filter(shown).length,hid,small:matchMedia('(pointer: coarse)').matches?[...new Set(small)].slice(0,12):[],over}}'''
with sync_playwright() as p:
  b=p.chromium.launch()
  for name,vw,vh,mob in (('m',390,844,True),('d',1280,800,False)):
    c=b.new_context(viewport={'width':vw,'height':vh},is_mobile=mob,has_touch=mob,locale='zh-TW',service_workers='block'); pg=c.new_page(); errs=[]
    pg.on('pageerror',lambda e:errs.append('PE '+str(e)[:200])); pg.on('console',lambda m:errs.append(m.text[:160]) if m.type=='error' and 'ERR_' not in m.text and 'CORS' not in m.text else None)
    def shot(tag,full=True):
      pg.wait_for_timeout(1200); pg.screenshot(path=f'{OUT}/{name}-{tag}.png',full_page=full); print(name,tag,json.dumps(pg.evaluate(CHK),ensure_ascii=False))
    pg.goto(B); pg.wait_for_selector('.samplebar'); shot('home-empty')
    for k in (0,1): pg.goto(B+'#/'); pg.wait_for_timeout(800); pg.locator('.samplebar button').nth(k).click(); pg.wait_for_timeout(2000)
    pg.evaluate(SEED,9); pg.goto(B+'#/'); pg.reload(); pg.wait_for_selector('.mine'); shot('home')
    pg.locator('.new-meeting').click(); shot('home-new'); pg.locator('.startcard .other-ways > summary').click(); shot('home-more')
    for t in ('pages','tools','templates','help','settings'): pg.goto(B+'#/'+t); shot(t)
    for s in ('audio','transcript','outline','merge','analyze'): pg.goto(B+f'#/p/seed0/{s}'); shot('msg-'+s)
    pg.goto(B+'#/p/seed0/merge'); pg.wait_for_timeout(1200); shot('merge-view',False)
    pg.locator('.sharebar .pmore-btn').click(); shot('menu-share',False); pg.keyboard.press('Escape')
    pg.locator('.xbar .pmore-btn').first.scroll_into_view_if_needed(); pg.locator('.xbar .pmore-btn').first.click(); shot('menu-export',False)
    for s in ('audio','transcript','minutes'): pg.goto(B+f'#/p/seed4/{s}'); shot('meet-'+s)
    pg.goto(B+'admin.html'); shot('admin'); pg.goto(B+'page.html'); shot('page')
    print(name,'errs',errs[:8]); c.close()
