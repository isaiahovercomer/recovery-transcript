#!/bin/bash
# usage: ocr.sh ID  -> txt/ID.zh.txt , txt/ID.en.txt
id=$1; cd /tmp/corp
[ -s txt/$id.zh.txt ] && exit 0
pdftotext -layout pdf/${id}en.pdf txt/$id.en.txt 2>/dev/null
t=$(mktemp -d); pdftoppm -r 200 -gray -png pdf/${id}zht.pdf $t/p 2>/dev/null
for f in $t/p*.png; do tesseract $f stdout -l chi_tra --psm 6 2>/dev/null; echo; done > txt/$id.zh.tmp
mv txt/$id.zh.tmp txt/$id.zh.txt; rm -rf $t
