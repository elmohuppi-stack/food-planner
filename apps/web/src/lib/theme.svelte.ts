export type Theme = 'auto' | 'light' | 'dark';
const KEY = 'myfood-theme';

function read(): Theme {
  if (typeof localStorage === 'undefined') return 'auto';
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'auto';
}

class ThemeState {
  value = $state<Theme>(read());

  apply() {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (this.value === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', this.value);
  }

  set(next: Theme) {
    this.value = next;
    if (next === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
    this.apply();
  }

  /** auto → hell → dunkel → auto */
  cycle() {
    this.set(this.value === 'auto' ? 'light' : this.value === 'light' ? 'dark' : 'auto');
  }
}

export const theme = new ThemeState();
