// 獨立閱讀頁 page.html?id= 。不需要登入。
import { h } from './ui.js';
import { viewPublicRead } from './public.js';

const id = new URLSearchParams(location.search).get('id') || '';
const main = document.getElementById('main');
document.body.classList.add('reader');
if (!id) {
  main.replaceChildren(
    h('h1.pagetitle', null, '公開信息與記錄'),
    h('p', null, '請從列表選擇一篇，或使用帶有 id 的連結。'),
    h('a.btn.primary', { href: 'index.html#/pages' }, '前往公開信息與記錄'));
} else {
  viewPublicRead(main, id, { standalone: true });
}
