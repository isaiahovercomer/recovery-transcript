import json,re,collections,sys
src,out=sys.argv[1],sys.argv[2]; texts=[json.loads(l)['zh'] for l in open(sys.argv[3])]
big='\n'.join(re.sub(r'[^\u4e00-\u9fff]','|',t) for t in texts)
T=json.load(open(src)); res={}
for t in T:
    z=t['zh']
    for _ in range(4):
        left=collections.Counter(); right=collections.Counter(); n=0
        for m in re.finditer(re.escape(z),big):
            n+=1; s,e=m.span()
            left[big[s-1] if s>0 else '|']+=1; right[big[e] if e<len(big) else '|']+=1
        if n<3: break
        lk,lc=left.most_common(1)[0]; rk,rc=right.most_common(1)[0]
        if lk!='|' and lk not in '的們' and lk!='\n' and lk!='|' and lc/n>0.8: z=lk+z; continue
        if rk!='|' and rk not in '的們' and rk!='\n' and rc/n>0.8: z=z+rk; continue
        break
    if z in res: 
        if t['n']>res[z]['n']: res[z]={**t,'zh':z}
    else: res[z]={**t,'zh':z}
json.dump(list(res.values()),open(out,'w'),ensure_ascii=False); print(len(res))
