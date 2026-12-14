export interface ToastItem {
  id: number;
  kind: 'ok' | 'error';
  text: string;
}

class Toasts {
  items = $state<ToastItem[]>([]);
  private next = 1;

  show(text: string, kind: ToastItem['kind'] = 'ok') {
    const id = this.next++;
    this.items.push({ id, kind, text });
    setTimeout(() => this.dismiss(id), kind === 'error' ? 7000 : 3500);
  }

  dismiss(id: number) {
    this.items = this.items.filter((t) => t.id !== id);
  }
}

export const toasts = new Toasts();
