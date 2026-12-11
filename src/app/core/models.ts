/** Wire types of the order-book REST API (prices are integer ticks, quantities integer lots). */

export type Side = 'BUY' | 'SELL';
export type OrderType = 'LIMIT' | 'MARKET';
export type TimeInForce = 'GTC' | 'IOC' | 'FOK';
export type Outcome = 'FILLED' | 'RESTING' | 'CANCELLED' | 'REJECTED';
export type RejectReason =
  | 'INVALID_QUANTITY'
  | 'INVALID_PRICE'
  | 'DUPLICATE_ORDER_ID'
  | 'UNKNOWN_ORDER_ID'
  | 'FOK_NOT_FILLABLE';
export type OrderStatus = 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED' | 'REJECTED';

export interface LevelDto {
  price: number;
  quantity: number;
  orderCount: number;
}

export interface TradeDto {
  id: number;
  takerOrderId: number;
  makerOrderId: number;
  takerSide: Side;
  price: number;
  quantity: number;
  executedAt: string;
}

export interface BookSnapshotDto {
  symbol: string;
  bids: LevelDto[];
  asks: LevelDto[];
  bestBid: number | null;
  bestAsk: number | null;
  spread: number | null;
  recentTrades: TradeDto[];
}

export interface OrderDto {
  id: number;
  symbol: string;
  side: Side;
  type: OrderType;
  timeInForce: TimeInForce;
  price: number;
  quantity: number;
  filledQuantity: number;
  status: OrderStatus;
  rejectReason: RejectReason | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderResultDto {
  orderId: number;
  outcome: Outcome;
  filledQty: number;
  remainingQty: number;
  reason: RejectReason | null;
  trades: TradeDto[];
}

export interface OrderRequest {
  side: Side;
  type: OrderType;
  timeInForce: TimeInForce;
  price: number | null;
  quantity: number;
}

export interface ModifyRequest {
  price: number;
  quantity: number;
}

export const SYMBOL_PATTERN = /^[A-Z0-9._-]{1,12}$/;

export function isLive(o: OrderDto): boolean {
  return o.status === 'OPEN' || o.status === 'PARTIALLY_FILLED';
}
