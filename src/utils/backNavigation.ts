type BackEntry = {
  id: string;
  onBack: () => void;
};

const stack: BackEntry[] = [];
let initialized = false;

export function initBackNavigation(onEmptyBack?: () => void): () => void {
  if (typeof window === 'undefined') return () => {};

  if (!initialized) {
    try {
      window.history.replaceState({ sahanyaRoot: true }, '');
      initialized = true;
    } catch {
      // ignore history errors in restricted contexts
    }
  }

  const handlePopState = () => {
    if (stack.length > 0) {
      const top = stack.pop();
      if (top) {
        top.onBack();
      }
    } else if (onEmptyBack) {
      onEmptyBack();
    }
  };

  window.addEventListener('popstate', handlePopState);
  return () => {
    window.removeEventListener('popstate', handlePopState);
  };
}

export function pushBackHandler(id: string, onBack: () => void, allowDuplicate = false): void {
  if (!allowDuplicate) {
    const idx = stack.findIndex((item) => item.id === id);
    if (idx >= 0) {
      stack.splice(idx, 1);
    }
  }
  stack.push({ id, onBack });
  try {
    window.history.pushState({ sahanyaId: id }, '');
  } catch {
    // ignore history errors
  }
}

export function removeBackHandler(id: string): void {
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i].id === id) {
      stack.splice(i, 1);
      break;
    }
  }
}

export function clearTabBackHandlers(): void {
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i].id.startsWith('tab-nav')) {
      stack.splice(i, 1);
    }
  }
}
