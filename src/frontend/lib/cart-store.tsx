/**
 * One cart read for the shell.
 *
 * The desktop sidebar block and the mobile tab are two triggers over the same
 * state, so the read lives here instead of in either one: two instances would
 * each hit Knuspr's check-cart on load and could disagree after a `+`.
 *
 * The provider is event-driven like the rest of the app: a read on mount,
 * another after any `bot-run-complete` (a `+`, a chat run, an occasion fill),
 * and one on demand when a sheet opens. Nothing polls.
 */
import {
  createContext,
  createSignal,
  onCleanup,
  onMount,
  useContext,
  type Accessor,
  type JSX,
} from 'solid-js';
import type { Cart } from './cart';
import { fetchWithTimeout } from './request';

interface CartStore {
  cart: Accessor<Cart | null>;
  /** A read is in flight; the sheet shows it only when there is nothing to show yet. */
  loading: Accessor<boolean>;
  /** The request failed, which is not the same answer as an empty cart. */
  failed: Accessor<boolean>;
  refresh: () => Promise<void>;
}

const CartStoreContext = createContext<CartStore>();

export function CartProvider(props: { children?: JSX.Element }) {
  const [cart, setCart] = createSignal<Cart | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [failed, setFailed] = createSignal(false);

  const refresh = async () => {
    setLoading(true);
    try {
      const res = await fetchWithTimeout('/api/cart');
      if (!res.ok) {
        setFailed(true);
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { cart?: Cart | null };
      setCart(body.cart ?? null);
      setFailed(false);
    } catch (failure) {
      console.error('Cart read failed', failure);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  onMount(() => {
    void refresh();
    // Any surface that writes the cart announces a run; follow that, not a timer.
    const reload = () => void refresh();
    window.addEventListener('bot-run-complete', reload);
    onCleanup(() => window.removeEventListener('bot-run-complete', reload));
  });

  return (
    <CartStoreContext.Provider value={{ cart, loading, failed, refresh }}>
      {props.children}
    </CartStoreContext.Provider>
  );
}

export function useCart(): CartStore {
  const store = useContext(CartStoreContext);
  if (!store) throw new Error('useCart must be used inside <CartProvider>');
  return store;
}
