import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BookStore } from '../core/book.store';
import { OrderDto, isLive } from '../core/models';
import { REJECT_TEXT } from './order-ticket';

interface Note {
  kind: 'ok' | 'warn' | 'bad';
  text: string;
}

@Component({
  selector: 'app-my-orders',
  imports: [FormsModule],
  template: `
    <section class="panel" aria-label="My orders">
      <header>
        <h2>My orders · {{ store.symbol() }}</h2>
        <button type="button" class="btn small" [disabled]="!store.hasFinished()" (click)="store.clearFinished()">Clear finished</button>
      </header>

      <div class="body">
        <form class="lookup" (ngSubmit)="lookup()" novalidate>
          <label class="sr-only" for="lookup-id">Order id</label>
          <input id="lookup-id" name="id" inputmode="numeric" autocomplete="off" placeholder="Track an order by id" [ngModel]="lookupId()" (ngModelChange)="lookupId.set($event)" />
          <button type="submit" class="btn" [disabled]="!lookupId().trim()">Track</button>
        </form>
        @if (note(); as n) {
          <p [class]="'msg ' + n.kind" role="status">{{ n.text }}</p>
        }
      </div>

      @if (store.orders().length === 0) {
        <p class="empty">Orders you place here appear with live status.<br />Reloading keeps them (stored in this browser only).</p>
      } @else {
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th class="num">ID</th>
                <th>Side</th>
                <th>Type</th>
                <th class="num">Price</th>
                <th class="num">Filled / Qty</th>
                <th>Status</th>
                <th><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (o of store.orders(); track o.id) {
                <tr>
                  <td class="num">{{ o.id }}</td>
                  <td [class.buy]="o.side === 'BUY'" [class.sell]="o.side === 'SELL'">{{ o.side }}</td>
                  <td class="muted">{{ o.type }} {{ o.timeInForce }}</td>
                  <td class="num">{{ o.type === 'MARKET' ? 'MKT' : o.price }}</td>
                  <td class="num">{{ o.filledQuantity }} / {{ o.quantity }}</td>
                  <td>
                    <span class="status" [attr.data-status]="o.status" [title]="o.rejectReason ?? ''">{{ label(o) }}</span>
                  </td>
                  <td class="actions">
                    @if (live(o)) {
                      <button type="button" class="btn small" [disabled]="busyId() === o.id" (click)="edit(o)">Modify</button>
                      <button type="button" class="btn small" [disabled]="busyId() === o.id" (click)="cancel(o)">Cancel</button>
                    } @else {
                      <button type="button" class="btn small" aria-label="Stop tracking order {{ o.id }}" (click)="store.untrack(o.id)">✕</button>
                    }
                  </td>
                </tr>
                @if (editing() === o.id) {
                  <tr class="editrow">
                    <td colspan="7">
                      <form class="edit" (ngSubmit)="saveEdit(o)" novalidate>
                        <label class="field">
                          New price
                          <input name="p" inputmode="numeric" autocomplete="off" [ngModel]="editPrice()" (ngModelChange)="editPrice.set($event)" />
                        </label>
                        <label class="field">
                          New open qty
                          <input name="q" inputmode="numeric" autocomplete="off" [ngModel]="editQty()" (ngModelChange)="editQty.set($event)" />
                        </label>
                        <button type="submit" class="btn primary small" [disabled]="busyId() === o.id">Save</button>
                        <button type="button" class="btn small" (click)="editing.set(null)">Close</button>
                      </form>
                      <p class="muted hint">Same price and a smaller quantity keeps queue priority; anything else re-queues the order and may match immediately.</p>
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  styles: `
    .lookup {
      display: flex;
      gap: 8px;
    }
    .lookup input {
      flex: 1;
    }
    .scroll {
      overflow-x: auto;
    }
    .actions {
      white-space: nowrap;
      text-align: right;
    }
    .actions .btn + .btn {
      margin-left: 4px;
    }
    .status {
      font-size: 12px;
      padding: 1px 7px;
      border-radius: 10px;
      border: 1px solid var(--line);
    }
    .status[data-status='OPEN'],
    .status[data-status='PARTIALLY_FILLED'] {
      color: var(--accent);
      border-color: var(--accent);
    }
    .status[data-status='FILLED'] {
      color: var(--buy);
      border-color: var(--buy);
    }
    .status[data-status='REJECTED'] {
      color: var(--sell);
      border-color: var(--sell);
    }
    .status[data-status='CANCELLED'] {
      color: var(--muted);
    }
    .editrow td {
      background: var(--panel-2);
    }
    .edit {
      display: flex;
      flex-wrap: wrap;
      align-items: end;
      gap: 10px;
    }
    .edit input {
      width: 130px;
    }
    .hint {
      margin: 8px 0 0;
      font-size: 12px;
    }
  `,
})
export class MyOrders {
  protected readonly store = inject(BookStore);

  protected readonly lookupId = signal('');
  protected readonly note = signal<Note | null>(null);
  protected readonly busyId = signal<number | null>(null);
  protected readonly editing = signal<number | null>(null);
  protected readonly editPrice = signal('');
  protected readonly editQty = signal('');

  protected readonly live = isLive;

  protected label(o: OrderDto): string {
    return o.status === 'PARTIALLY_FILLED' ? 'PARTIAL' : o.status;
  }

  protected edit(o: OrderDto): void {
    if (this.editing() === o.id) {
      this.editing.set(null);
      return;
    }
    this.editing.set(o.id);
    this.editPrice.set(String(o.price));
    this.editQty.set(String(o.quantity - o.filledQuantity));
    this.note.set(null);
  }

  protected async saveEdit(o: OrderDto): Promise<void> {
    const price = toInt(this.editPrice());
    const quantity = toInt(this.editQty());
    if (price === null || quantity === null) {
      this.note.set({ kind: 'bad', text: 'Price and quantity must be positive whole numbers.' });
      return;
    }
    await this.run(o.id, async () => {
      const r = await this.store.modify(o.id, { price, quantity });
      if (r.outcome === 'REJECTED') {
        this.note.set({ kind: 'bad', text: `Order #${o.id} not modified: ${r.reason ? REJECT_TEXT[r.reason] : 'rejected'}.` });
      } else {
        this.editing.set(null);
        this.note.set({ kind: 'ok', text: `Order #${o.id} modified (${r.outcome.toLowerCase()}).` });
      }
    });
  }

  protected async cancel(o: OrderDto): Promise<void> {
    await this.run(o.id, async () => {
      const ok = await this.store.cancel(o.id);
      this.note.set(
        ok
          ? { kind: 'ok', text: `Order #${o.id} cancelled.` }
          : { kind: 'warn', text: `Order #${o.id} is no longer live (already filled or cancelled).` },
      );
    });
  }

  protected async lookup(): Promise<void> {
    const id = toInt(this.lookupId());
    if (id === null) {
      this.note.set({ kind: 'bad', text: 'Enter a numeric order id.' });
      return;
    }
    try {
      const found = await this.store.trackById(id);
      this.note.set(
        found
          ? { kind: 'ok', text: `Tracking order #${id}.` }
          : { kind: 'warn', text: `No order #${id} found.` },
      );
      if (found) this.lookupId.set('');
    } catch (e) {
      this.note.set({ kind: 'bad', text: errText(e) });
    }
  }

  private async run(id: number, action: () => Promise<void>): Promise<void> {
    this.busyId.set(id);
    try {
      await action();
    } catch (e) {
      this.note.set({ kind: 'bad', text: errText(e) });
    } finally {
      this.busyId.set(null);
    }
  }
}

function toInt(raw: string): number | null {
  const s = String(raw ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : 'Request failed';
}
