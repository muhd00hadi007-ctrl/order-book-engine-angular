import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Subject, catchError, firstValueFrom, forkJoin, map, merge, of, switchMap, tap, timer } from 'rxjs';
import { ApiService, ApiError, toApiError } from './api.service';
import {
  BookSnapshotDto,
  ModifyRequest,
  OrderDto,
  OrderRequest,
  OrderResultDto,
  SYMBOL_PATTERN,
  isLive,
} from './models';

const POLL_MS = 1500;
const MAX_TRACKED = 40;
const KEY_SYMBOL = 'obe.symbol';
const keyOrders = (symbol: string) => `obe.orders.${symbol}`;

export type Connection = 'connecting' | 'live' | 'error';

/** A price the user clicked on in the depth ladder; consumed by the order ticket. */
export interface PricePick {
  price: number;
  /** Bumps on every click so clicking the same level twice still fires. */
  seq: number;
}

/**
 * Single source of truth for the screen: the selected symbol, the polled book snapshot and the orders
 * this browser placed. The API has no "list orders" or push endpoint, so open orders are tracked by id
 * (kept in localStorage per symbol) and every poll tick re-reads the ones that can still change.
 */
@Injectable({ providedIn: 'root' })
export class BookStore {
  private readonly api = inject(ApiService);
  private readonly refresh$ = new Subject<void>();

  readonly symbol = signal(load(KEY_SYMBOL) ?? 'DEMO');
  readonly levels = signal(10);

  readonly snapshot = signal<BookSnapshotDto | null>(null);
  readonly connection = signal<Connection>('connecting');
  readonly error = signal<string | null>(null);
  readonly lastUpdate = signal<Date | null>(null);

  readonly trackedIds = signal<number[]>(loadIds(this.symbol()));
  private readonly orderCache = signal<ReadonlyMap<number, OrderDto>>(new Map());
  /** Tracked orders, newest first. Orders not yet fetched are omitted until the first read lands. */
  readonly orders = computed(() => {
    const cache = this.orderCache();
    return this.trackedIds()
      .map((id) => cache.get(id))
      .filter((o): o is OrderDto => !!o);
  });
  readonly hasFinished = computed(() => this.orders().some((o) => !isLive(o)));

  readonly pricePick = signal<PricePick | null>(null);

  constructor() {
    const params = computed(() => ({ symbol: this.symbol(), levels: this.levels() }));

    toObservable(params)
      .pipe(
        switchMap(({ symbol, levels }) =>
          merge(timer(0, POLL_MS), this.refresh$).pipe(
            // switchMap: a slow response never overwrites a newer one, and a symbol change cancels it.
            switchMap(() =>
              forkJoin({
                book: this.api.book(symbol, levels).pipe(
                  tap((b) => this.onBook(b, symbol)),
                  map(() => true),
                  catchError((e) => {
                    this.onBookError(toApiError(e));
                    return of(false);
                  }),
                ),
                orders: this.pollOrders(symbol),
              }),
            ),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  // ------------------------------------------------------------------ symbol

  /** @returns an error message, or null when the symbol was accepted. */
  selectSymbol(raw: string): string | null {
    const symbol = raw.trim().toUpperCase();
    if (!SYMBOL_PATTERN.test(symbol)) {
      return 'Symbol must be 1–12 characters of A–Z, 0–9, . _ -';
    }
    if (symbol === this.symbol()) {
      this.refresh();
      return null;
    }
    this.snapshot.set(null);
    this.connection.set('connecting');
    this.error.set(null);
    this.orderCache.set(new Map());
    this.pricePick.set(null);
    this.trackedIds.set(loadIds(symbol));
    this.symbol.set(symbol);
    save(KEY_SYMBOL, symbol);
    return null;
  }

  setLevels(n: number): void {
    this.levels.set(Math.max(1, Math.min(100, Math.round(n) || 10)));
  }

  refresh(): void {
    this.refresh$.next();
  }

  pickPrice(price: number): void {
    this.pricePick.set({ price, seq: (this.pricePick()?.seq ?? 0) + 1 });
  }

  // ------------------------------------------------------------------ commands

  async place(req: OrderRequest): Promise<OrderResultDto> {
    const symbol = this.symbol();
    const result = await firstValueFrom(this.api.place(symbol, req));
    this.track(result.orderId, symbol);
    this.refresh();
    return result;
  }

  async modify(orderId: number, req: ModifyRequest): Promise<OrderResultDto> {
    const result = await firstValueFrom(this.api.modify(this.symbol(), orderId, req));
    this.refresh();
    return result;
  }

  /** @returns true if cancelled, false if the order was no longer live. */
  async cancel(orderId: number): Promise<boolean> {
    const ok = await firstValueFrom(this.api.cancel(this.symbol(), orderId));
    this.refresh();
    return ok;
  }

  /** Looks an order up by id and starts tracking it. @returns false if it does not exist. */
  async trackById(orderId: number): Promise<boolean> {
    const symbol = this.symbol();
    const order = await firstValueFrom(this.api.order(symbol, orderId));
    if (!order) {
      return false;
    }
    this.track(orderId, symbol);
    this.putOrders([order]);
    return true;
  }

  untrack(orderId: number): void {
    this.setTracked(this.trackedIds().filter((id) => id !== orderId));
  }

  clearFinished(): void {
    const finished = new Set(this.orders().filter((o) => !isLive(o)).map((o) => o.id));
    this.setTracked(this.trackedIds().filter((id) => !finished.has(id)));
  }

  // ------------------------------------------------------------------ internals

  private onBook(book: BookSnapshotDto, symbol: string): void {
    if (symbol !== this.symbol()) {
      return;
    }
    this.snapshot.set(book);
    this.connection.set('live');
    this.error.set(null);
    this.lastUpdate.set(new Date());
  }

  private onBookError(e: ApiError): void {
    this.connection.set('error');
    this.error.set(e.message);
  }

  /** Re-reads tracked orders that can still change (never-seen or live); finished ones are final. */
  private pollOrders(symbol: string) {
    const cache = this.orderCache();
    const ids = this.trackedIds().filter((id) => {
      const o = cache.get(id);
      return !o || isLive(o);
    });
    if (ids.length === 0) {
      return of(true);
    }
    return forkJoin(
      ids.map((id) =>
        this.api.order(symbol, id).pipe(
          map((o) => ({ id, o })),
          // A transient failure keeps the previous state; only a definite 404 (null) drops the id.
          catchError(() => of(undefined)),
        ),
      ),
    ).pipe(
      tap((rows) => {
        if (symbol !== this.symbol()) {
          return;
        }
        const found: OrderDto[] = [];
        const gone: number[] = [];
        for (const row of rows) {
          if (!row) continue;
          if (row.o) found.push(row.o);
          else gone.push(row.id);
        }
        this.putOrders(found);
        if (gone.length) {
          this.setTracked(this.trackedIds().filter((id) => !gone.includes(id)));
        }
      }),
      map(() => true),
    );
  }

  private putOrders(orders: OrderDto[]): void {
    if (orders.length === 0) return;
    const next = new Map(this.orderCache());
    for (const o of orders) next.set(o.id, o);
    this.orderCache.set(next);
  }

  private track(orderId: number, symbol: string): void {
    if (symbol !== this.symbol() || this.trackedIds().includes(orderId)) {
      return;
    }
    this.setTracked([orderId, ...this.trackedIds()]);
  }

  private setTracked(ids: number[]): void {
    const capped = ids.slice(0, MAX_TRACKED);
    this.trackedIds.set(capped);
    save(keyOrders(this.symbol()), JSON.stringify(capped));
  }
}

// ---------------------------------------------------------------------- storage helpers

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable or full: tracking just won't survive a reload */
  }
}

function loadIds(symbol: string): number[] {
  try {
    const parsed: unknown = JSON.parse(load(keyOrders(symbol)) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((n): n is number => Number.isSafeInteger(n)).slice(0, MAX_TRACKED)
      : [];
  } catch {
    return [];
  }
}
