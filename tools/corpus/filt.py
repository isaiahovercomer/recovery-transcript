import json,re,sys
src,out,minn,mind=sys.argv[1],sys.argv[2],int(sys.argv[3]),float(sys.argv[4])
T=json.load(open(src))
BAD_EDGE=set('的們一若著了是在有為與和就也都把被將而及並但或之以其我你他它這那些個每各至從向對於')
ABBR=set("gen exod lev num deut josh judg ruth sam kings chron ezra neh esth job psa prov eccl song isa jer lam ezek dan hos joel amos obad jonah mic nah hab zeph hag zech mal matt mark luke john acts rom cor gal eph phil col thess tim titus philem heb james pet jude rev v vv cf".split())
SKIP_EN=set("need need to if because according through means see work want also still even only just much more most very many every each one two three first second third new".split())
res=[]
for t in T:
    z,e,n,d=t['zh'],t['en'],t['n'],t['dice']
    if n<minn or d<mind: continue
    if z[0] in BAD_EDGE or z[-1] in BAD_EDGE: continue
    ws=e.split()
    if any(w in ABBR for w in ws) : continue
    if e in SKIP_EN or len(e)<3: continue
    if re.search(r'[一二三四五六七八九十]$',z) : continue
    res.append(t)
json.dump(res,open(out,'w'),ensure_ascii=False)
print(len(res))
import random
random.seed(1)
for t in random.sample(res,min(45,len(res))): print(t['n'],t['dice'],t['zh'],'=',t['en'])
