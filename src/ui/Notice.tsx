import { useSignals } from '@preact/signals-react/runtime';
import { notice } from './app-state';

/** The short message that `say` shows for a few seconds. */
export function Notice() {
  useSignals();
  return notice.value ? <p className="notice" role="status">{notice.value}</p> : null;
}
