// 從說明頁 HTML 抽出 h3，加上可跳轉的 id，產生頂部小節目錄。

export function helpSections(html) {
  return [...String(html || '').matchAll(/<h3>([^<]+)<\/h3>/g)].map((m, i) => ({
    id: 'help-s' + (i + 1),
    title: m[1].trim(),
  })).filter(s => s.title);
}

export function withHelpHeadingIds(html) {
  const sections = helpSections(html);
  let i = 0;
  const out = String(html || '').replace(/<h3>([^<]+)<\/h3>/g, (full, title) => {
    const sec = sections[i++];
    if (!sec) return full;
    return `<h3 id="${sec.id}">${title}</h3>`;
  });
  return { html: out, sections };
}

export function helpTocHtml(sections) {
  const items = (sections || []).filter(s => s && s.id && s.title)
    .map(s => `<a href="#/help" data-help-id="${s.id}">${s.title}</a>`)
    .join('');
  return items ? `<nav class="help-toc" aria-label="說明目錄">${items}</nav>` : '';
}
