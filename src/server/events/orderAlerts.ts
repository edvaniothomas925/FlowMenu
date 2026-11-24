import { EventEmitter } from 'node:events';
import type {
  NotificationAudience,
  NotificationCategory,
  UnifiedNotificationRecord,
} from '../../shared/notifications.ts';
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

export interface TableCallStatusEventPayload {
  id: string;
  restaurantId: string;
  tableLabel: string;
  callType: 'CHAMAR_EMPREGADO' | 'PEDIR_CONTA';
  status: 'OPEN' | 'RESOLVED';
  resolvedAt: string | null;
}

export interface UnifiedNotificationEventPayload extends UnifiedNotificationRecord {
  userId: string;
}

const emitter = new EventEmitter();
emitter.setMaxListeners(0);

function channelForUser(userId: string): string {
  return `user-notification:${userId}`;
}

function channelForTableCall(callId: string): string {
  return `table-call:${callId}`;
}

export function emitUserNotification(payload: UnifiedNotificationEventPayload): void {
  emitter.emit(channelForUser(payload.userId), payload);
}

export function subscribeUserNotifications(
  userId: string,
  listener: (payload: UnifiedNotificationEventPayload) => void,
): () => void {
  const channel = channelForUser(userId);
  emitter.on(channel, listener);
  return () => {
    emitter.off(channel, listener);
  };
}

export function emitTableCallStatus(payload: TableCallStatusEventPayload): void {
  emitter.emit(channelForTableCall(payload.id), payload);
}

export function subscribeTableCallStatus(
  callId: string,
  listener: (payload: TableCallStatusEventPayload) => void,
): () => void {
  const channel = channelForTableCall(callId);
  emitter.on(channel, listener);
  return () => {
    emitter.off(channel, listener);
  };
}

export function emitOrderAlert(payload: OrderAlertEventPayload): void {
  const unified: UnifiedNotificationEventPayload = {
    id: payload.id,
    userId: payload.userId,
    category: 'ORDER_STATUS' satisfies NotificationCategory,
    audience: 'CUSTOMER' satisfies NotificationAudience,
    restaurantId: payload.restaurantId,
    restaurantName: payload.restaurantName,
    restaurantSlug: payload.restaurantSlug,
    orderId: payload.orderId,
    orderNumber: payload.orderNumber,
    status: payload.status,
    title: payload.title,
    message: payload.message,
    actionPath: '/meus-pedidos',
    referenceId: payload.orderId,
    isRead: payload.isRead,
    createdAt: payload.createdAt,
  };
  emitUserNotification(unified);
}

export function subscribeOrderAlerts(
  userId: string,
  listener: (payload: UnifiedNotificationEventPayload) => void,
): () => void {
  return subscribeUserNotifications(userId, listener);
}
