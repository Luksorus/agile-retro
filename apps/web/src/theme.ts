export type Theme = 'light' | 'dark';
export function savedTheme(): Theme {
  try { return localStorage.getItem('aera.theme') === 'dark' ? 'dark' : 'light'; }
  catch { return 'light'; }
}
export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  try { localStorage.setItem('aera.theme', theme); } catch { /* The theme still works when storage is disabled. */ }
}
