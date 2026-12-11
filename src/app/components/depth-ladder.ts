import { Component, computed, inject } from '@angular/core';
import { BookStore } from '../core/book.store';
import { LevelDto } from '../core/models';

@Component({
  selector: 'app-depth-ladder',
  template: `
    <section class="panel" aria-label="Order book depth">
      <header>
        <h2>Order book</h2>
        <span class="muted hint">Click a price to fill the ticket</span>
      </header>

      @if (!snap()) {
        <p class="empty">{{ store.connection() === 'error' ? 'No data' : 'Loading…' }}</p>
      } @else {
        <table>
          <thead>
            <tr>
              <th class="num">Price</th>
              <th class="num">Quantity</th>
              <th class="num">Orders</th>
            </tr>
          </thead>
        </table>

        <div class="side" role="list" aria-label="Asks">
          @for (l of asks(); track l.price) {
            <button type="button" class="row ask" role="listitem" [style.--w]="pct(l)" (click)="store.pickPrice(l.price)">
              <span class="num sell">{{ l.price }}</span>
              <span class="num">{{ l.quantity }}</span>
              <span class="num muted">{{ l.orderCount }}</span>
            </button>
          } @empty {
            <p class="empty slim">No asks</p>
          }
        </div>

        <div class="spread" aria-label="Spread">
          <span>Bid <b class="num buy">{{ show(snap()!.bestBid) }}</b></span>
          <span>Spread <b class="num">{{ show(snap()!.spread) }}</b></span>
          <span>Ask <b class="num sell">{{ show(snap()!.bestAsk) }}</b></span>
        </div>

        <div class="side" role="list" aria-label="Bids">
          @for (l of snap()!.bids; track l.price) {
            <button type="button" class="row bid" role="listitem" [style.--w]="pct(l)" (click)="store.pickPrice(l.price)">
              <span class="num buy">{{ l.price }}</span>
              <span class="num">{{ l.quantity }}</span>
              <span class="num muted">{{ l.orderCount }}</span>
            </button>
          } @empty {
            <p class="empty slim">No bids</p>
          }
        </div>
      }
    </section>
  `,
  styles: `
    .hint {
      font-size: 12px;
    }
    .row {
      display: grid;
      grid-template-columns: 1fr 1fr 70px;
      width: 100%;
      padding: 3px 10px;
      border: 0;
      background: transparent;
      cursor: pointer;
      font-family: var(--mono);
      text-align: right;
    }
    .row.ask {
      background: linear-gradient(to left, var(--sell-bg) var(--w), transparent var(--w));
    }
    .row.bid {
      background: linear-gradient(to left, var(--buy-bg) var(--w), transparent var(--w));
    }
    .row:hover {
      outline: 1px solid var(--muted);
      outline-offset: -1px;
    }
    table {
      table-layout: fixed;
    }
    th:last-child {
      width: 70px;
    }
    .spread {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      margin: 4px 0;
      background: var(--panel-2);
      border-block: 1px solid var(--line);
      font-size: 12px;
      color: var(--muted);
    }
    .spread b {
      margin-left: 4px;
      font-size: 14px;
    }
    .empty.slim {
      padding: 10px;
      font-size: 12px;
    }
  `,
})
export class DepthLadder {
  protected readonly store = inject(BookStore);
  protected readonly snap = this.store.snapshot;

  /** Asks arrive best (lowest) first; show them highest-to-lowest so the best ask sits next to the spread. */
  protected readonly asks = computed(() => [...(this.snap()?.asks ?? [])].reverse());

  private readonly maxQty = computed(() => {
    const s = this.snap();
    return Math.max(1, ...(s?.bids ?? []).map((l) => l.quantity), ...(s?.asks ?? []).map((l) => l.quantity));
  });

  protected pct(l: LevelDto): string {
    return `${Math.round((l.quantity / this.maxQty()) * 100)}%`;
  }

  protected show(v: number | null): string {
    return v === null ? '—' : String(v);
  }
}
