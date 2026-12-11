# order-book-engine-angular

Angular UI for the [order-book-engine](../order-book-engine) Spring Boot service: live depth ladder,
order ticket (limit/market, GTC/IOC/FOK), recent trades, and a panel for the orders you place
(modify / cancel / track by id).

## Run

1. Start the backend (JDK 25 + Maven; serves the API on `http://localhost:8080`):
   ```
   cd ../order-book-engine
   mvn spring-boot:run
   ```
2. Start the UI (Node 20+):
   ```
   npm install
   npm start          # http://localhost:4200
   ```

`ng serve` proxies `/api/*` to `http://localhost:8080` (see [proxy.conf.json](proxy.conf.json)), so the
backend needs no CORS configuration. If your backend runs on another port, edit the `target` there.

```
npm run build        # production bundle in dist/
```

## How it works

- **Polling, not push.** The API has no streaming endpoint, so the book snapshot is re-read every 1.5 s
  and immediately after every place / modify / cancel.
- **No "list orders" endpoint.** The UI remembers the ids of orders it placed (per symbol, in
  `localStorage`) and re-reads those that can still change via `GET /orders/{id}`. Orders placed
  elsewhere can be added with "Track an order by id". Nothing is account-scoped: the backend has no auth.
- **Rejections are results, not failures.** `422` (and `404` on modify) carry an `OrderResultDto`; the UI
  shows the reject reason, e.g. `FOK_NOT_FILLABLE`. `400`/`503` problem details are shown as-is.
- **Units.** Prices are integer ticks and quantities integer lots; the UI deliberately applies no decimal scale.

## Layout

```
src/app/core/        models.ts (API types), api.service.ts (HTTP + error mapping), book.store.ts (signals, polling)
src/app/components/  depth-ladder, order-ticket, recent-trades, my-orders
```
