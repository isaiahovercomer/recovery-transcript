import re, json, glob, math, os, sys
ZH_L1 = re.compile(r'^\s*[「『"”“\'`]?\s*([壹貳參叁肆伍陸柒捌玖拾]|計|貮|参)\s*[、,，.．。]')
ZH_L2 = re.compile(r'^\s*[「『"”“\'`]?\s*([一二三四五六七八九十]{1,3})\s*[、,，.．。:\s]')
ZH_L3 = re.compile(r'^\s*[「『"”“\'`]?\s*(\d{1,2})\s*[、,，.．。:\s”"]')
ZH_L4 = re.compile(r'^\s*[「『"”“\'`]?\s*([a-zA-Z])\s*[、,，.．。]')
EN_L1 = re.compile(r'^\s*([IVX]{1,5})\.\s+\S')
EN_L2 = re.compile(r'^\s*([A-Z])\.\s+\S')
EN_L3 = re.compile(r'^\s*(\d{1,2})\.\s+\S')
EN_L4 = re.compile(r'^\s*([a-z])\.\s+\S')
def items(text, lang):
    pats = [ZH_L1,ZH_L2,ZH_L3,ZH_L4] if lang=='zh' else [EN_L1,EN_L2,EN_L3,EN_L4]
    out=[]; cur=None
    for ln in text.splitlines():
        s=ln.strip()
        if not s: continue
        lv=None
        for k,p in enumerate(pats):
            if p.match(ln): lv=k+1; break
        if lang=='en' and re.match(r'^(Message|Scripture Reading|©|Page|\d+$)',s): 
            lv=None; 
            if s.startswith(('Message','Scripture Reading','©')): cur=None; 
            continue
        if lang=='zh' and re.match(r'^(第.{1,4}篇|讀經|總題|二0|©)',s): cur=None; continue
        if lv:
            cur={'lv':lv,'t':s}; out.append(cur)
        elif cur is not None:
            if lang=='en':
                cur['t']= (cur['t'][:-1]+s) if cur['t'].endswith('-') and not cur['t'].endswith('—') else cur['t']+' '+s
            else: cur['t']+=s
    return out
def nums(t): return set(re.findall(r'\d+',t))
def align(zi, ei):
    n,m=len(zi),len(ei); INF=1e9
    def c(i,j):
        z,e=zi[i],ei[j]; lz=len(re.sub(r'\W','',z['t'])); le=len(re.sub(r'\W','',e['t']))
        if lz<3 or le<8: return 6
        r=math.log((lz/le)/0.32)
        pen=abs(r)*1.6+(0 if z['lv']==e['lv'] else 2.5)
        a,b=nums(z['t']),nums(e['t'])
        if a and b: pen-= 1.2*len(a&b)/max(len(a|b),1)*3
        return pen
    SK=4.0
    D=[[INF]*(m+1) for _ in range(n+1)]; B=[[None]*(m+1) for _ in range(n+1)]
    D[0][0]=0
    for i in range(n+1):
        for j in range(m+1):
            d=D[i][j]
            if d>=INF: continue
            if i<n and j<m and d+c(i,j)<D[i+1][j+1]: D[i+1][j+1]=d+c(i,j); B[i+1][j+1]=('m',)
            if i<n and d+SK<D[i+1][j]: D[i+1][j]=d+SK; B[i+1][j]=('z',)
            if j<m and d+SK<D[i][j+1]: D[i][j+1]=d+SK; B[i][j+1]=('e',)
    i,j=n,m; res=[]
    while i>0 or j>0:
        b=B[i][j]
        if b[0]=='m': res.append((i-1,j-1)); i-=1; j-=1
        elif b[0]=='z': i-=1
        else: j-=1
    return res[::-1]
tot=0; kept=0
with open('pairs.jsonl','w') as f:
    for zf in sorted(glob.glob('/tmp/corp/txt/*.zh.txt')):
        id=os.path.basename(zf)[:-7]; ef=f'/tmp/corp/txt/{id}.en.txt'
        if not os.path.exists(ef): continue
        zi=items(open(zf).read(),'zh'); ei=items(open(ef).read(),'en')
        if len(zi)<3 or len(ei)<3 or len(zi)>400 or len(ei)>400: continue
        for i,j in align(zi,ei):
            z,e=zi[i],ei[j]; tot+=1
            lz=len(re.sub(r'\W','',z['t'])); le=len(re.sub(r'\W','',e['t']))
            if z['lv']!=e['lv'] or lz<4 or le<10: continue
            r=lz/le
            if not (0.18<r<0.6): continue
            z_t=re.sub(r'^[^\u4e00-\u9fff]*[壹貳參肆伍陸柒捌玖拾一二三四五六七八九十\d]*\s*[、,，.．。]\s*','',z['t']); e_t=re.sub(r'^\S+\s','',e['t'])
            f.write(json.dumps({'id':id,'lv':z['lv'],'zh':z_t,'en':e_t},ensure_ascii=False)+'\n'); kept+=1
print('aligned',tot,'kept',kept)
