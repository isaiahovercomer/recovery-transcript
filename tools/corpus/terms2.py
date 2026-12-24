import sys
import json,re,collections,math,itertools
pairs=[json.loads(l) for l in open(sys.argv[1])]
STOP=set("a an the of to in and or for by with is are was were be been that which who whom it its this these those as at on from into we our us you your he his him she her they their them not no but also all any can may must should will would have has had do does so such than then there thus how what when where while".split())
def zgrams(t):
    t=re.sub(r'[0-9a-zA-Z]+','|',t)
    segs=re.split(r'[^\u4e00-\u9fff]+',t); out=set()
    for s in segs:
        for n in range(2,7):
            for i in range(len(s)-n+1): out.add(s[i:i+n])
    return out
def egrams(t):
    w=re.findall(r"[A-Za-z][A-Za-z'’-]*",t.lower()); out=set()
    for n in range(1,5):
        for i in range(len(w)-n+1):
            g=w[i:i+n]
            if g[0] in STOP or g[-1] in STOP: continue
            out.add(' '.join(g))
    return out
Z=[zgrams(p['zh']) for p in pairs]; E=[egrams(p['en']) for p in pairs]
dz=collections.Counter(g for s in Z for g in s); de=collections.Counter(g for s in E for g in s)
MIN=int(sys.argv[3]) if len(sys.argv)>3 else 4
kz={g for g,c in dz.items() if c>=MIN}; ke={g for g,c in de.items() if c>=MIN}
co=collections.Counter()
for zs,es in zip(Z,E):
    a=[g for g in zs if g in kz]; b=[g for g in es if g in ke]
    if len(a)*len(b)>40000: continue
    for x in a:
        for y in b: co[(x,y)]+=1
print('pairs',len(pairs),'cooc',len(co))
cand=[]
for (x,y),c in co.items():
    if c<MIN: continue
    d=2*c/(dz[x]+de[y])
    if d>=0.45: cand.append((d,c,x,y))
cand.sort(reverse=True)
# mutual-best per zh and per en
bestz={}; beste={}
for d,c,x,y in cand:
    if x not in bestz or (d,c)>(bestz[x][0],bestz[x][1]): bestz[x]=(d,c,y)
    if y not in beste or (d,c)>(beste[y][0],beste[y][1]): beste[y]=(d,c,x)
res=[(d,c,x,y) for d,c,x,y in cand if bestz[x][2]==y and beste[y][2]==x]
# drop substrings dominated by a longer entry with same-ish count
res.sort(key=lambda r:(-len(r[2]),-r[0]))
kept=[]
for d,c,x,y in res:
    if any((x in kx and y in ky and abs(c-kc)<=max(1,kc*0.2)) for _,kc,kx,ky in kept if kx!=x): continue
    kept.append((d,c,x,y))
kept.sort(key=lambda r:-r[1])
json.dump([{'zh':x,'en':y,'n':c,'dice':round(d,2)} for d,c,x,y in kept],open(sys.argv[2],'w'),ensure_ascii=False)
print(len(kept))
for d,c,x,y in kept[:60]: print(c,round(d,2),x,'=',y)
