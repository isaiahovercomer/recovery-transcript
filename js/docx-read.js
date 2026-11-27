// 讀 Word（.docx）的文字：自己解 zip（瀏覽器內建 DecompressionStream），每段一行，Tab 換成全形空白
async function inflate(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const out = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** 從 zip 取出一個檔案（沒有就回傳 null） */
async function unzipEntry(buf, want) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('這不是有效的 Word 檔（.docx）');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    if (name === want) {
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const data = u8.subarray(start, start + csize);
      if (method === 0) return data;
      if (method === 8) return inflate(data);
      throw new Error('Word 檔的壓縮格式不支援');
    }
    p += 46 + nl + xl + cl;
  }
  return null;
}

/** .docx → 純文字（每段一行）；numbered＝有用 Word 自動編號（壹、一… 不在文字裏） */
export async function docxText(file) {
  if (typeof DecompressionStream === 'undefined') throw new Error('這個瀏覽器不能直接讀 Word 檔，請另存成 PDF 再上傳');
  const xml = await unzipEntry(await file.arrayBuffer(), 'word/document.xml');
  if (!xml) throw new Error('讀不到 Word 檔的內容');
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(xml), 'application/xml');
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const lines = []; let numbered = 0;
  for (const para of doc.getElementsByTagNameNS(W, 'p')) {
    if (para.getElementsByTagNameNS(W, 'numPr').length) numbered++;
    let t = '';
    const walk = node => {
      for (const c of node.childNodes) {
        if (c.namespaceURI !== W) continue;
        if (c.localName === 't') t += c.textContent;
        else if (c.localName === 'tab') t += '　';
        else if (c.localName === 'br' || c.localName === 'cr') t += '\n';
        else if (c.localName === 'r' || c.localName === 'hyperlink' || c.localName === 'smartTag' || c.localName === 'ins' || c.localName === 'sdt' || c.localName === 'sdtContent' || c.localName === 'fldSimple') walk(c);
      }
    };
    walk(para);
    lines.push(t.replace(/[ \t]+$/, ''));
  }
  return { text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(), numbered };
}
