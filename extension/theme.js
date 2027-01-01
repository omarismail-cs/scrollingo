// Light or dark, for the extension's own pages. Loaded in <head> so a dark page
// never flashes white: the choice lives in chrome.storage.local, which is only
// readable later, so localStorage keeps a copy.
(() => {
  const S = globalThis.SCROLLINGO;
  const root = document.documentElement;
  let button = null;

  function apply(theme) {
    root.dataset.theme = theme === 'dark' ? 'dark' : 'light';
    localStorage.setItem('theme', root.dataset.theme);
    if (button) S.showTheme(button, root.dataset.theme);
  }

  apply(localStorage.getItem('theme'));
  chrome.storage.local.get('theme').then(({ theme }) => apply(theme));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.theme) apply(changes.theme.newValue);
  });
  document.addEventListener('DOMContentLoaded', () => {
    button = document.getElementById('theme');
    S.showTheme(button, root.dataset.theme);
    button.addEventListener('click', () => S.toggleTheme(root.dataset.theme));
  });
})();
