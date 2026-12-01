/**
 * The Knuspr cart, in the shell.
 *
 * The old inventory page ended with a sticky cart card, and that page was the
 * only reader of `GET /api/cart`; the five-destination merge (`95c6da75`)
 * removed the route and `e0fae28e` deleted the file, so a `+` started writing a
 * cart nobody could see. This puts the summary back where the shopper already
 * looks: a block at the bottom of the desktop sidebar and a slot in the mobile
 * tab bar, both opening one shared sheet with the lines.
 *
 * Reads are event-driven, never polled, and owned by `lib/cart-store.tsx`: the
 * sidebar block and the tab slot are two triggers over one read, so they cannot
 * disagree or hit Knuspr's check-cart twice on load. The store is Knuspr only —
 * EDEKA list lines are a different basket and never appear here.
 */
import { For, Match, Show, Switch, createSignal } from 'solid-js';
import { Portal } from 'solid-js/web';
import { ExternalLink, ShoppingCart } from 'lucide-solid';
import { cartStateCopy, cartSummary, priceDelta } from '../lib/cart';
import { useCart } from '../lib/cart-store';
import { euro } from '../lib/format';
import { useLocation } from '../lib/location';
import { Sheet } from './Sheet';
import { StatePanel } from './StatePanel';

/** Knuspr's own cart page; the sheet is a summary, not a second checkout. */
const CART_URL = 'https://www.knuspr.de/bestellung/mein-warenkorb';

export function CartSummary(props: {
  /** `sidebar` is the desktop block, `bar` the mobile tab slot. */
  variant: 'sidebar' | 'bar';
  /** The desktop sidebar is collapsed to icons; the block shrinks with it. */
  compact?: boolean;
}) {
  const location = useLocation();
  const store = useCart();
  const { cart, loading, failed } = store;
  const [open, setOpen] = createSignal(false);

  const knuspr = () => location.state()?.providers.find((entry) => entry.provider === 'knuspr');
  /** Unknown location never refuses: only an answered "no" changes the copy. */
  const connected = () => knuspr()?.connected !== false;
  const available = () => knuspr()?.available !== false;

  const summary = () => cartSummary(cart());
  const itemsLabel = () => (summary().count === 1 ? '1 item' : `${summary().count} items`);

  const openSheet = () => {
    setOpen(true);
    // Opening is the one moment the shopper wants the truth, not the last read.
    void store.refresh();
  };

  const copy = () =>
    cartStateCopy({ connected: connected(), available: available(), cart: cart(), failed: failed() });

  const subtitle = () =>
    summary().count > 0 ? `${euro(summary().total)} · ${itemsLabel()}` : 'What is waiting at Knuspr';

  const trigger = () => (
    <Show
      when={props.variant === 'sidebar'}
      fallback={
        <button
          type="button"
          class="flex flex-col items-center gap-1 rounded-xl py-1 text-[10px] font-semibold text-base-content/55"
          onClick={openSheet}
          aria-label={`Show the Knuspr cart, ${itemsLabel()}`}
        >
          <span class="relative">
            <ShoppingCart size={20} />
            <Show when={summary().count > 0}>
              <span class="absolute -right-2 -top-1.5 rounded-full bg-primary px-1 text-[9px] font-bold leading-4 text-primary-content">
                {summary().count}
              </span>
            </Show>
          </span>
          <span>{summary().count > 0 ? euro(summary().total) : 'Cart'}</span>
        </button>
      }
    >
      <div class="flex items-center gap-2 rounded-xl border border-base-300 bg-base-100 p-2 shadow-sm">
        <Show
          when={!props.compact}
          fallback={
            <button
              type="button"
              class="flex w-full items-center justify-center py-1"
              onClick={openSheet}
              aria-label={`Show the Knuspr cart, ${itemsLabel()}`}
            >
              <span class="relative">
                <ShoppingCart size={18} class="text-primary" />
                <Show when={summary().count > 0}>
                  <span class="absolute -right-2.5 -top-1.5 rounded-full bg-primary px-1 text-[9px] font-bold leading-4 text-primary-content">
                    {summary().count}
                  </span>
                </Show>
              </span>
            </button>
          }
        >
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-2 text-left"
            onClick={openSheet}
            aria-label={`Show the Knuspr cart, ${itemsLabel()}`}
          >
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ShoppingCart size={18} />
            </span>
            <span class="min-w-0">
              <span class="block truncate text-sm font-bold">
                {summary().count > 0 ? euro(summary().total) : 'Cart'}
              </span>
              <span class="block truncate text-[11px] text-base-content/60">
                {summary().count > 0 ? `${itemsLabel()} · Knuspr` : 'Knuspr'}
              </span>
            </span>
          </button>
          <a
            class="btn btn-ghost btn-xs btn-square"
            href={CART_URL}
            target="_blank"
            rel="noopener noreferrer"
            title="Open the cart on Knuspr"
            aria-label="Open the cart on Knuspr"
          >
            <ExternalLink size={14} />
          </a>
        </Show>
      </div>
    </Show>
  );

  const lines = () => (
    <>
      <ul class="divide-y divide-base-200">
        <For each={cart()?.items ?? []}>
          {(item) => {
            const delta = () => priceDelta(item);
            return (
              <li class="flex items-center gap-3 py-3">
                <div class="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-base-200">
                  <Show
                    when={item.imgUrl}
                    fallback={<ShoppingCart size={16} class="m-3 text-base-content/40" />}
                  >
                    {(image) => (
                      <img src={image()} alt="" loading="lazy" class="h-full w-full object-cover" />
                    )}
                  </Show>
                </div>
                <div class="min-w-0 flex-1">
                  <p class="truncate text-sm font-semibold">{item.productName}</p>
                  <p class="text-[11px] text-base-content/60">
                    {euro(item.price)}
                    <Show when={item.textualAmount}> · {item.textualAmount}</Show>
                    <Show when={delta()}>
                      {(value) => (
                        <span
                          class={`ml-1 font-semibold ${
                            value().direction === 'up' ? 'text-error' : 'text-success'
                          }`}
                          title={
                            value().direction === 'up'
                              ? 'more expensive than your usual price'
                              : 'cheaper than your usual price'
                          }
                        >
                          {value().direction === 'up' ? '+' : '−'}
                          {euro(Math.abs(value().amount))}
                        </span>
                      )}
                    </Show>
                  </p>
                </div>
                <span class="shrink-0 text-sm font-bold text-base-content/70">×{item.quantity}</span>
              </li>
            );
          }}
        </For>
      </ul>

      <footer class="mt-3 flex items-center justify-between gap-3 border-t border-base-200 pt-3">
        <div>
          <div class="text-sm font-bold">{euro(summary().total)}</div>
          <div class="text-[11px] text-base-content/60">{itemsLabel()}</div>
        </div>
        <a
          class="btn btn-primary btn-sm gap-2 rounded-xl"
          href={CART_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open on Knuspr <ExternalLink size={14} />
        </a>
      </footer>
    </>
  );

  return (
    <>
      {trigger()}
      {/*
        Portalled on purpose: the trigger sits in the drawer side and in the
        mobile tab bar, both of which create a containing block for `fixed`
        (a transform and a backdrop filter). Without the portal the sheet is
        sized and centred against the 288 px sidebar instead of the viewport.
      */}
      <Portal>
        <Sheet
          open={open()}
          onClose={() => setOpen(false)}
          title="Knuspr cart"
          subtitle={subtitle()}
        >
          <Switch>
            <Match when={loading() && !cart() && !failed()}>
              <div class="flex flex-col items-center gap-2 py-10">
                <span class="loading loading-spinner loading-md text-primary" />
                <span class="text-xs text-base-content/55">Reading your cart…</span>
              </div>
            </Match>
            <Match when={copy()}>
              {(state) => (
                <StatePanel
                  tone={state().tone}
                  title={state().title}
                  body={state().body}
                  hint={state().hint}
                  action={
                    state().action === 'retry'
                      ? {
                          label: 'Try again',
                          busy: loading(),
                          onClick: () => void store.refresh(),
                        }
                      : state().action === 'connect'
                        ? { label: 'Connect Knuspr', href: '/settings' }
                        : state().action === 'browse'
                          ? { label: 'Browse groceries', href: '/groceries' }
                          : undefined
                  }
                />
              )}
            </Match>
            <Match when={cart()}>{lines()}</Match>
          </Switch>
        </Sheet>
      </Portal>
    </>
  );
}
