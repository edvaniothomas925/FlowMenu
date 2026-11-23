import { EventEmitter } from 'node:events';
import type { OrderStatusValue } from '../../shared/order.ts';

export interface OrderAlertEventPayload {
  id: string;
  userId: string;
  orderId: string;
  restaurantId: string;
  restaurantName: string;
  restaurantSlug: string;
  orderNumber: string;
  status: OrderStatusValue;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

const emitter = new EventEmitter();
emitter.setMaxListeners(0);

function channelForUser(userId: string): string {
  return `order-alert:${userId}`;
}

export function emitOrderAlert(payload: OrderAlertEventPayload): void {
  emitter.emit(channelForUser(payload.userId), payload);
}

export function subscribeOrderAlerts(
  userId: string,
  listener: (payload: OrderAlertEventPayload) => void,
): () => void {
  const channel = channelForUser(userId);
  emitter.on(channel, listener);
  return () => {
    emitter.off(channel, listener);
  };
}
