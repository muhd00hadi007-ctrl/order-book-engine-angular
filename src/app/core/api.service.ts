import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, throwError } from 'rxjs';
import {
  BookSnapshotDto,
  ModifyRequest,
  OrderDto,
  OrderRequest,
  OrderResultDto,
} from './models';

/** Error with a message that is safe to show to the user. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/**
 * Thin client over the REST API. All URLs are relative (`/api/...`): `ng serve` proxies them to the
 * Spring Boot app (see proxy.conf.json), so no CORS configuration is needed on the server.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  private url(symbol: string, suffix = ''): string {
    return `/api/books/${encodeURIComponent(symbol)}${suffix}`;
  }

  book(symbol: string, levels: number): Observable<BookSnapshotDto> {
    return this.http
      .get<BookSnapshotDto>(this.url(symbol), { params: { levels } })
      .pipe(catchError((e) => throwError(() => toApiError(e))));
  }

  /** 422 is a normal "rejected" answer: it comes back as a value, not an error. */
  place(symbol: string, req: OrderRequest): Observable<OrderResultDto> {
    return this.http
      .post<OrderResultDto>(this.url(symbol, '/orders'), req)
      .pipe(catchError((e) => resultFromError(e)));
  }

  /** 404 and 422 carry an OrderResultDto (UNKNOWN_ORDER_ID, INVALID_*, ...): returned as a value. */
  modify(symbol: string, orderId: number, req: ModifyRequest): Observable<OrderResultDto> {
    return this.http
      .put<OrderResultDto>(this.url(symbol, `/orders/${orderId}`), req)
      .pipe(catchError((e) => resultFromError(e)));
  }

  /** @returns true if cancelled, false if the order was not live (404). */
  cancel(symbol: string, orderId: number): Observable<boolean> {
    return this.http.delete<void>(this.url(symbol, `/orders/${orderId}`)).pipe(
      map(() => true),
      catchError((e: HttpErrorResponse) =>
        e.status === 404 ? of(false) : throwError(() => toApiError(e)),
      ),
    );
  }

  /** @returns the stored order, or null if it does not exist. */
  order(symbol: string, orderId: number): Observable<OrderDto | null> {
    return this.http.get<OrderDto>(this.url(symbol, `/orders/${orderId}`)).pipe(
      catchError((e: HttpErrorResponse) =>
        e.status === 404 ? of(null) : throwError(() => toApiError(e)),
      ),
    );
  }
}

function isResult(body: unknown): body is OrderResultDto {
  return !!body && typeof body === 'object' && 'outcome' in body && 'orderId' in body;
}

function resultFromError(e: unknown): Observable<OrderResultDto> {
  if (e instanceof HttpErrorResponse && (e.status === 422 || e.status === 404) && isResult(e.error)) {
    return of(e.error);
  }
  return throwError(() => toApiError(e));
}

/** Maps HttpErrorResponse (ProblemDetail, Spring default error JSON, or proxy failure) to a message. */
export function toApiError(e: unknown): ApiError {
  if (!(e instanceof HttpErrorResponse)) {
    return new ApiError(e instanceof Error ? e.message : 'Unexpected error', 0);
  }
  if (e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504) {
    const body = e.error as { detail?: string } | null;
    if (e.status === 503 && body?.detail) {
      return new ApiError(body.detail, e.status);
    }
    return new ApiError('Cannot reach the order book API (is the Spring Boot app running on :8080?)', e.status);
  }
  const body = e.error as { detail?: string; message?: string; error?: string } | string | null;
  const text =
    typeof body === 'string' && body.length < 200
      ? body
      : ((body as { detail?: string; message?: string; error?: string } | null)?.detail ??
        (body as { message?: string } | null)?.message ??
        (body as { error?: string } | null)?.error);
  return new ApiError(text || `Request failed (HTTP ${e.status})`, e.status);
}
