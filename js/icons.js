// 小型介面圖示；只供裝飾，文字提供可存取名稱。
export const ICON_PATHS = Object.freeze({
  headphones: 'M3 13v-1a9 9 0 0 1 18 0v1 M3 13h3v6H4a1 1 0 0 1-1-1z M21 13h-3v6h2a1 1 0 0 0 1-1z',
  microphone: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11v1a7 7 0 0 0 14 0v-1 M12 19v2 M9 21h6',
  book: 'M12 6C9 4 6 4 3 5v13c3-1 6-1 9 1 M12 6c3-2 6-2 9-1v13c-3-1-6-1-9 1z M12 6v13',
  notes: 'M6 4h12v17H6z M9 3h6v3H9z M9 10h6 M9 14h6 M9 18h4',
  users: 'M8 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M2 20v-1a6 6 0 0 1 12 0v1 M16 7a3 3 0 0 1 0 5 M17 14a5 5 0 0 1 5 5v1',
  file: 'M6 3h8l4 4v14H6z M14 3v5h4'
});
export function icon(name) {
  if (!Object.hasOwn(ICON_PATHS, name)) throw new Error('Unknown icon: ' + name);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('icon');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICON_PATHS[name]);
  svg.append(path);
  return svg;
}
