from playwright.sync_api import sync_playwright
with sync_playwright() as p:
  b=p.chromium.launch(); c=b.new_context(viewport={'width':1100,'height':900},locale='zh-TW',service_workers='block'); pg=c.new_page()
  errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:200])); pg.on('console',lambda m:errs.append(m.text[:160]) if m.type=='error' else None)
  pg.goto('http://localhost:8899/'); pg.locator('.samplebar button').first.click(); pg.wait_for_timeout(2500); id=pg.evaluate('location.hash').split('/')[2]
  SEED='''async(id)=>{const A=await import('/js/audio.js');const U=await import('/js/translate-units.js');const M=await import('/js/merge-source.js');
   const db=await new Promise(r=>{const q=indexedDB.open('recovery-transcript');q.onsuccess=()=>r(q.result)});
   const p=await new Promise(r=>{const q=db.transaction('projects').objectStore('projects').get(id);q.onsuccess=()=>r(q.result)});
   p.sample=false; const src=A.fullText(p); const info=U.beginUnitTranslation(p,'zh2en',src,{maxChars:90});
   info.units.forEach((u,i)=>U.writeTranslationUnit(p,i,'Unit '+i+' text. '+Array.from({length:30},(_,k)=>'Sentence '+k+' of unit '+i+' stays here.').join(' '),{total:info.total}));
   M.commitTranslationSource(p,src);
   await new Promise(r=>{const t=db.transaction('projects','readwrite');t.objectStore('projects').put(p);t.oncomplete=r});
   return [info.total,p.translation.status]}'''
  print('seed',pg.evaluate(SEED,id))
  READ='''async(id)=>{const db=await new Promise(r=>{const q=indexedDB.open('recovery-transcript');q.onsuccess=()=>r(q.result)});const p=await new Promise(r=>{const q=db.transaction('projects').objectStore('projects').get(id);q.onsuccess=()=>r(q.result)});const t=p.translation;return [t.chunks.length,!!t.pasted,t.status,t.total,t.chunks.map(c=>c.length).join(','),t.chunks.findIndex(c=>c.includes('EDITED'))]}'''
  pg.goto('http://localhost:8899/#/p/'+id+'/transcript'); pg.reload(); pg.wait_for_timeout(2500)
  ta=pg.locator('textarea.trans-edit'); print('ta',ta.count(), len(ta.input_value()))
  pg.evaluate("document.querySelector('textarea.trans-edit').closest('details').open=true")
  # 1) 沒修改就切走：不該變動
  pg.evaluate("Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('pagehide'))"); pg.wait_for_timeout(600)
  print('no-edit',pg.evaluate(READ,id))
  # 2) 在第 2 段中間改幾個字
  pg.evaluate("Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true})")
  pg.evaluate("(()=>{const t=document.querySelector('textarea.trans-edit');const k=t.value.indexOf('Sentence 5 of unit 1');t.focus();t.setSelectionRange(k,k)})()")
  pg.keyboard.type('EDITED '); pg.wait_for_timeout(1500)
  print('edit-in-unit',pg.evaluate(READ,id))
  # 3) 跨段的大改（把整份換掉）→ 存成整份
  pg.evaluate("(()=>{const t=document.querySelector('textarea.trans-edit');t.focus();t.select()})()"); pg.keyboard.type('Whole new translation pasted by hand. '); pg.wait_for_timeout(1500)
  print('replace-all',pg.evaluate(READ,id))
  print('errs',errs[:6])
