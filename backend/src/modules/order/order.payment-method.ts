import { OrderPaymentMethod, PaymentStatus } from '@prisma/client';
import { env, isRazorpayConfigured } from '../../config/env';

/** The payment account settles one currency; other orders are paid on delivery. */
export function isOnlinePaymentAvailable(order: { currency?: string | null }): boolean {
  return isRazorpayConfigured() && (!order.currency || order.currency === env.RAZORPAY_CURRENCY);
}

/** Online Razorpay payment must be captured before fulfillment for non-COD orders. */
export function orderRequiresOnlinePaymentBeforeFulfillment(order: {
  paymentMethod: OrderPaymentMethod | null;
  paymentStatus: PaymentStatus;
  currency?: string | null;
}): boolean {
  if (order.paymentMethod === OrderPaymentMethod.COD) return false;
  return isOnlinePaymentAvailable(order) && order.paymentStatus !== PaymentStatus.PAID;
}
