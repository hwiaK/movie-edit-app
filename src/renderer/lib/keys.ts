/** true when the user is typing in a text field (where shortcuts must not fire) */
export function isTextEditing(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return ['text', 'search', 'number', 'email', 'url', 'password', 'tel'].includes(type);
  }
  return false;
}

/** true while a window lies over the editor (export, shorts, paste settings…) or something is being worked on */
export function dialogOpen() {
  return !!document.querySelector('.modal-bg, .busy');
}
