import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DepthLadder } from './components/depth-ladder';
import { MyOrders } from './components/my-orders';
import { OrderTicket } from './components/order-ticket';
import { RecentTrades } from './components/recent-trades';
import { BookStore } from './core/book.store';

@Component({
  selector: 'app-root',
  imports: [FormsModule, DatePipe, DepthLadder, OrderTicket, RecentTrades, MyOrders],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly store = inject(BookStore);

  protected readonly symbolInput = signal(this.store.symbol());
  protected readonly symbolError = signal<string | null>(null);

  protected go(): void {
    const err = this.store.selectSymbol(this.symbolInput());
    this.symbolError.set(err);
    if (!err) {
      this.symbolInput.set(this.store.symbol());
    }
  }

  protected setLevels(value: string): void {
    this.store.setLevels(Number(value));
  }
}
