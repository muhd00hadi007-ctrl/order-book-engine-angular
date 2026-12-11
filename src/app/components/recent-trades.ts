import { DatePipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { BookStore } from '../core/book.store';

@Component({
  selector: 'app-recent-trades',
  imports: [DatePipe],
  template: `
    <section class="panel" aria-label="Recent trades">
      <header>
        <h2>Recent trades</h2>
        @if (last(); as t) {
          <span class="num" [class.buy]="t.takerSide === 'BUY'" [class.sell]="t.takerSide === 'SELL'">Last {{ t.price }}</span>
        }
      </header>
      @if (trades().length === 0) {
        <p class="empty">No trades yet</p>
      } @else {
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th class="num">Price</th>
                <th class="num">Qty</th>
                <th>Taker</th>
              </tr>
            </thead>
            <tbody>
              @for (t of trades(); track t.id) {
                <tr>
                  <td class="muted num left">{{ t.executedAt | date: 'HH:mm:ss' }}</td>
                  <td class="num" [class.buy]="t.takerSide === 'BUY'" [class.sell]="t.takerSide === 'SELL'">{{ t.price }}</td>
                  <td class="num">{{ t.quantity }}</td>
                  <td [class.buy]="t.takerSide === 'BUY'" [class.sell]="t.takerSide === 'SELL'">{{ t.takerSide }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  styles: `
    .scroll {
      max-height: 520px;
      overflow: auto;
    }
    .left {
      text-align: left;
    }
  `,
})
export class RecentTrades {
  private readonly store = inject(BookStore);
  /** Newest first; ids are database-generated and increase with time. */
  protected readonly trades = computed(() => [...(this.store.snapshot()?.recentTrades ?? [])].sort((a, b) => b.id - a.id));
  protected readonly last = computed(() => this.trades()[0]);
}
