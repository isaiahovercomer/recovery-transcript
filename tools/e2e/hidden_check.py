from playwright.sync_api import sync_playwright
import json
JS='''()=>[...document.querySelectorAll('[hidden]')].filter(e=>{let p=e.parentElement;while(p){if(p.tagName==='DETAILS'&&!p.open&&!e.closest('summary'))return false;p=p.parentElement}return getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().width>0}).map(e=>e.tagName.toLowerCase()+'.'+String(e.className).split(' ').slice(0,2).join('.')+':'+e.textContent.trim().slice(0,12))'''
with sync_playwright() as p:
  b=p.chromium.launch(); c=b.new_context(viewport={'width':1100,'height':900},locale='zh-TW',service_workers='block'); pg=c.new_page()
  pg.goto('http://localhost:8899/'); pg.wait_for_selector('.samplebar'); res={}
  def scan(tag):
    pg.wait_for_timeout(1200); pg.evaluate("document.querySelectorAll('details').forEach(d=>d.open=true)"); pg.wait_for_timeout(300)
    r=pg.evaluate(JS)
    if r: res[tag]=sorted(set(r))
  scan('home')
  for t in ('pages','tools','templates','help','settings'): pg.evaluate(f"location.hash='#/{t}'"); scan(t)
  for k in (0,1):
    pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(1200); pg.locator('.samplebar button').nth(k).click(); pg.wait_for_timeout(2500); id=pg.evaluate('location.hash').split('/')[2]
    for s in ('audio','transcript','outline','merge','analyze','minutes'):
      pg.evaluate(f"location.hash='#/p/{id}/{s}'"); scan(f'{"msg" if k==0 else "meet"}-{s}')
  print(json.dumps(res,ensure_ascii=False,indent=0)[:2500])
