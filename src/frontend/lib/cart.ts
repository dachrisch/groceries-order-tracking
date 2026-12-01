/**
 * The Knuspr cart, as the shell shows it.
 *
 * `GET /api/cart` is the only read. It answers `{ cart: null }` when Knuspr is
 * not connected, the session key is missing, or the upstream check failed, so
 * the endpoint alone cannot say whether an absent cart is empty or broken — the
 * location store answers "not connected", a failed fetch answers "try again",
 * and a cart object with no lines is the only real empty.
 *
 * Nothing here mutates a cart. The card is a summary and a link to knuspr.de;
 * EDEKA list lines are a different store and never enter this shape.
 */

export interface CartItem {
  productId: number;
  productName: string;
  price: number;
  /** The user's own average price for this product, when it was bought before. */
  avgPrice?: number;
  quantity: number;
  imgUrl: string;
  textualAmount?: string;
  multipack?: { price: number; savedPercents: number; needAmount: number };
}

export interface Cart {
  cartId: number;
  totalPrice: number;
  totalSavings?: number;
  items: CartItem[];
}

export interface CartSummary {
  /** Lines in the cart, which is what the old card counted. */
  count: number;
  total: number;
}

export function cartSummary(cart: Cart | null): CartSummary {
  if (!cart) return { count: 0, total: 0 };
  return {
    count: cart.items.length,
    total: Number.isFinite(cart.totalPrice) ? cart.totalPrice : 0,
  };
}

export interface PriceDelta {
  /** Rounded to cents; negative when the cart is cheaper than usual. */
  amount: number;
  direction: 'up' | 'down';
}

/** How the cart price differs from the user's usual price, or null when it does not. */
export function priceDelta(item: CartItem): PriceDelta | null {
  if (typeof item.avgPrice !== 'number' || !Number.isFinite(item.avgPrice)) return null;
  if (!Number.isFinite(item.price)) return null;
  const amount = Math.round((item.price - item.avgPrice) * 100) / 100;
  if (amount === 0) return null;
  return { amount, direction: amount > 0 ? 'up' : 'down' };
}

export interface CartCopy {
  title: string;
  body: string;
  hint?: string;
  /** `neutral` for an empty cart; a warning is not a broken thing. */
  tone: 'neutral' | 'warning' | 'error';
  /** At most one way out, the same rule the rest of the app follows. */
  action: 'retry' | 'connect' | 'browse' | null;
}

/**
 * What the sheet says when there is no list to show. A cart with lines is the
 * happy path and has no copy, so this returns `null` for it.
 */
export function cartStateCopy(input: {
  /** `connected` and `available` come from the location store, not from the cart. */
  connected: boolean;
  available: boolean;
  cart: Cart | null;
  /** The read itself failed (network, deadline, non-2xx) rather than answering null. */
  failed: boolean;
}): CartCopy | null {
  if (!input.connected) {
    return {
      title: 'Knuspr is not connected',
      body: 'The cart belongs to your Knuspr account. Connect it in Settings to see what is waiting in it.',
      hint: 'EDEKA list lines are a separate store and never appear here.',
      tone: 'warning',
      action: 'connect',
    };
  }

  if (input.failed || input.cart === null) {
    return {
      title: 'Could not read your Knuspr cart',
      body: 'The store did not answer this time. Nothing in the cart was changed.',
      hint: 'A cart read can just be tried again.',
      tone: 'error',
      action: 'retry',
    };
  }

  if (input.cart.items.length === 0 && !input.available) {
    return {
      title: 'Knuspr does not deliver here',
      body: 'Your cart still exists, but nothing can be added to it from this location.',
      hint: 'It comes back when you are in a delivery area again.',
      tone: 'warning',
      action: null,
    };
  }

  if (input.cart.items.length === 0) {
    return {
      title: 'Your cart is empty',
      body: 'Press + on a product and its line appears here before it reaches the Knuspr checkout.',
      tone: 'neutral',
      action: 'browse',
    };
  }

  return null;
}
