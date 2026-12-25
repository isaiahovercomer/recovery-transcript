#!/bin/bash
cd /tmp/corp; mkdir -p pdf2
dl(){ id=$1; [ -s pdf2/${id}c.pdf ] || curl -s -m 60 -o pdf2/${id}c.pdf https://www.lsmwebcast.com/archives/${id}c.pdf; [ -s pdf2/${id}.pdf ] || curl -s -m 60 -o pdf2/${id}.pdf https://www.lsmwebcast.com/archives/${id}.pdf; }
export -f dl
cat ids_old.txt | xargs -P 4 -I{} bash -c 'dl {}'
echo done > dl2.done
