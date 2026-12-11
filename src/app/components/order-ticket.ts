import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BookStore } from '../core/book.store';
import { OrderResultDto, OrderType, RejectReason, Side, TimeInForce } from '../core/models';

export const REJECT_TEXT: Record<RejectReason, string> = {
  INVALID_QUANTITY: 'quantity must be a positive whole number',
  INVALID_PRICE: 'price must be a positive whole number of ticks',
  DUPLICATE_ORDER_ID: 'duplicate order id',
  UNKNOWN_ORDER_ID: 'the order is not resting on the book (already filled or cancelled)',
  FOK_NOT_FILLABLE: 'fill-or-kill order could not be filled in full, so nothing was executed',
};

interface Feedback {
  kind: 'ok' | 'warn' | 'bad';
  text: string;
}

@Component({
  selector: 'app-order-ticket',
  imports: [FormsModule],
  template: `
    <section class="panel" aria-label="Order ticket">
      <header>
        <h2>New order · {{ store.symbol() }}</h2>
      </header>
      <form class="body" (ngSubmit)="submit()" novalidate>
        <div class="seg" role="group" aria-label="Side">
          <button type="button" [class.on-buy]="side() === 'BUY'" [attr.aria-pressed]="side() === 'BUY'" (click)="side.set('BUY')">Buy</button>
          <button type="button" [class.on-sell]="side() === 'SELL'" [attr.aria-pressed]="side() === 'SELL'" (click)="side.set('SELL')">Sell</button>
        </div>

        <div class="grid">
          <label class="field">
            Type
            <select name="type" [ngModel]="type()" (ngModelChange)="type.set($event)">
              <option value="LIMIT">Limit</option>
              <option value="MARKET">Market</option>
            </select>
          </label>
          <label class="field">
            Time in force
            <select name="tif" [ngModel]="effectiveTif()" (ngModelChange)="tif.set($event)" [disabled]="type() === 'MARKET'">
              <option value="GTC">GTC – rest until cancelled</option>
              <option value="IOC">IOC – fill now, cancel rest</option>
              <option value="FOK">FOK – all or nothing</option>
            </select>
          </label>
          <label class="field">
            Price (ticks)
            <input
              name="price"
              inputmode="numeric"
              autocomplete="off"
              [ngModel]="price()"
              (ngModelChange)="price.set($event)"
              [disabled]="type() === 'MARKET'"
              [placeholder]="type() === 'MARKET' ? 'market price' : 'e.g. 10050'"
              [class.invalid]="touched() && priceError()"
            />
          </label>
          <label class="field">
            Quantity (lots)
            <input
              name="qty"
              inputmode="numeric"
              autocomplete="off"
              [ngModel]="qty()"
              (ngModelChange)="qty.set($event)"
              placeholder="e.g. 100"
              [class.invalid]="touched() && qtyError()"
            />
          </label>
        </div>

        @if (touched() && (priceError() || qtyError())) {
          <p class="msg bad" role="alert">{{ priceError() || qtyError() }}</p>
        }

        <button type="submit" class="btn full" [class.buy-btn]="side() === 'BUY'" [class.sell-btn]="side() === 'SELL'" [disabled]="busy()">
          {{ busy() ? 'Sending…' : (side() === 'BUY' ? 'Buy' : 'Sell') + ' ' + (type() === 'MARKET' ? 'at market' : 'limit') }}
        </button>

        @if (feedback(); as f) {
          <p class="msg" [class]="'msg ' + f.kind" role="status">{{ f.text }}</p>
        }
      </form>
    </section>
  `,
  styles: `
    .seg {
      display: grid;
      grid-template-columns: 1fr 1fr;
      margin-bottom: 12px;
      border: 1px solid var(--line);
      border-radius: 6px;
      overflow: hidden;
    }
    .seg button {
      padding: 8px;
      border: 0;
      background: var(--bg);
      color: var(--muted);
      font-weight: 600;
      cursor: pointer;
    }
    .seg .on-buy {
      background: var(--buy);
      color: #04130e;
    }
    .seg .on-sell {
      background: var(--sell);
      color: #1c0507;
    }
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-bottom: 12px;
    }
    .full {
      width: 100%;
      padding: 10px;
    }
  `,
})
export class OrderTicket {
  protected readonly store = inject(BookStore);

  protected readonly side = signal<Side>('BUY');
  protected readonly type = signal<OrderType>('LIMIT');
  protected readonly tif = signal<TimeInForce>('GTC');
  protected readonly price = signal('');
  protected readonly qty = signal('');
  protected readonly touched = signal(false);
  protected readonly busy = signal(false);
  protected readonly feedback = signal<Feedback | null>(null);

  /** Market orders never rest, so the server treats them as IOC; show that instead of an editable value. */
  protected readonly effectiveTif = computed<TimeInForce>(() => (this.type() === 'MARKET' ? 'IOC' : this.tif()));

  protected readonly priceError = computed(() =>
    this.type() === 'LIMIT' && parsePositiveInt(this.price()) === null ? 'Price must be a positive whole number of ticks.' : '',
  );
  protected readonly qtyError = computed(() =>
    parsePositiveInt(this.qty()) === null ? 'Quantity must be a positive whole number of lots.' : '',
  );

  constructor() {
    // Ladder click -> price + limit order.
    effect(() => {
      const pick = this.store.pricePick();
      if (pick) {
        untracked(() => {
          this.type.set('LIMIT');
          this.price.set(String(pick.price));
        });
      }
    });
    // Feedback belongs to the book it was produced on.
    effect(() => {
      this.store.symbol();
      untracked(() => this.feedback.set(null));
    });
  }

  protected async submit(): Promise<void> {
    this.touched.set(true);
    if (this.priceError() || this.qtyError() || this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      const market = this.type() === 'MARKET';
      const result = await this.store.place({
        side: this.side(),
        type: this.type(),
        timeInForce: this.effectiveTif(),
        price: market ? null : parsePositiveInt(this.price()),
        quantity: parsePositiveInt(this.qty())!,
      });
      this.feedback.set(describe(result));
      this.touched.set(false);
    } catch (e) {
      this.feedback.set({ kind: 'bad', text: e instanceof Error ? e.message : 'Order failed' });
    } finally {
      this.busy.set(false);
    }
  }
}

function describe(r: OrderResultDto): Feedback {
  if (r.outcome === 'REJECTED') {
    return { kind: 'bad', text: `Order #${r.orderId} rejected: ${r.reason ? REJECT_TEXT[r.reason] : 'unknown reason'}.` };
  }
  const fills = r.trades.length ? ` in ${r.trades.length} trade${r.trades.length === 1 ? '' : 's'}` : '';
  const text =
    r.outcome === 'FILLED'
      ? `Order #${r.orderId} filled: ${r.filledQty} lots${fills}.`
      : r.outcome === 'RESTING'
        ? `Order #${r.orderId} resting on the book: ${r.remainingQty} lots open` + (r.filledQty ? `, ${r.filledQty} filled${fills}.` : '.')
        : `Order #${r.orderId} done: ${r.filledQty} lots filled${fills}, remaining ${r.remainingQty} cancelled.`;
  return { kind: r.outcome === 'CANCELLED' && r.filledQty === 0 ? 'warn' : 'ok', text };
}

/** Accepts digits only (no decimals: prices are ticks, quantities lots) and stays within safe-integer range. */
function parsePositiveInt(raw: string): number | null {
  const s = String(raw ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
