import { describe, it, expect } from 'vitest';

import { cartStateCopy, cartSummary, priceDelta, type Cart } from '../cart';

const cart = (overrides: Partial<Cart> = {}): Cart => ({
  cartId: 1,
  totalPrice: 23.4,
  items: [
    {
      productId: 11,
      productName: 'Milch 1,5',
      price: 1.29,
      avgPrice: 1.19,
      quantity: 2,
      imgUrl: '/milk.jpg',
    },
    {
      productId: 12,
      productName: 'Brot',
      price: 3.49,
      quantity: 1,
      imgUrl: '/bread.jpg',
    },
  ],
  ...overrides,
});

describe('cartSummary', () => {
  it('counts lines and keeps the cart total', () => {
    expect(cartSummary(cart())).toEqual({ count: 2, total: 23.4 });
  });

  it('is an empty summary when there is no cart', () => {
    expect(cartSummary(null)).toEqual({ count: 0, total: 0 });
  });

  it('does not print NaN from a total the store did not return', () => {
    expect(cartSummary(cart({ totalPrice: Number.NaN }))).toEqual({ count: 2, total: 0 });
  });
});

describe('priceDelta', () => {
  it('reports a cart price above the usual price', () => {
    const item = cart().items[0];
    expect(priceDelta(item)).toEqual({ amount: 0.1, direction: 'up' });
  });

  it('reports a cart price below the usual price', () => {
    const item = { ...cart().items[0], price: 0.99 };
    expect(priceDelta(item)).toEqual({ amount: -0.2, direction: 'down' });
  });

  it('drops a difference that rounds to nothing', () => {
    const item = { ...cart().items[0], price: 1.191 };
    expect(priceDelta(item)).toBeNull();
  });

  it('has no delta without a usual price', () => {
    expect(priceDelta(cart().items[1])).toBeNull();
  });
});

describe('cartStateCopy', () => {
  it('has nothing to say about a cart with lines', () => {
    expect(
      cartStateCopy({ connected: true, available: true, cart: cart(), failed: false })
    ).toBeNull();
  });

  it('names a missing account and offers the connect action, not a retry', () => {
    const copy = cartStateCopy({ connected: false, available: true, cart: null, failed: false });
    expect(copy).toMatchObject({ action: 'connect', tone: 'warning' });
    expect(copy?.title).toContain('not connected');
  });

  it('keeps a failed read distinct from an empty cart', () => {
    const copy = cartStateCopy({ connected: true, available: true, cart: null, failed: true });
    expect(copy).toMatchObject({ action: 'retry', tone: 'error' });
    expect(copy?.title).toContain('Could not read');
  });

  it('says the store is out of reach rather than that the cart is empty', () => {
    const copy = cartStateCopy({
      connected: true,
      available: false,
      cart: cart({ items: [], totalPrice: 0 }),
      failed: false,
    });
    expect(copy).toMatchObject({ action: null, tone: 'warning' });
    expect(copy?.title).toContain('does not deliver here');
  });

  it('calls an empty cart empty, and offers a way to fill it', () => {
    const copy = cartStateCopy({
      connected: true,
      available: true,
      cart: cart({ items: [], totalPrice: 0 }),
      failed: false,
    });
    expect(copy).toMatchObject({ title: 'Your cart is empty', action: 'browse', tone: 'neutral' });
  });
});
