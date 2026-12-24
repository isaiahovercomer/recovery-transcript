#!/bin/bash
cd /tmp/corp; mkdir -p pdf
dl(){ id=$1; for l in zht en; do f=pdf/${id}${l}.pdf; [ -s $f ] || curl -s -m 60 -o $f https://www.lsmwebcast.com/archives/${id}${l}.pdf; done; }
export -f dl
cat ids.txt | xargs -P 4 -I{} bash -c 'dl {}'
echo done > dl.done
