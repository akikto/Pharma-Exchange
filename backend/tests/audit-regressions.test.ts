/**
 * Regression tests for the December 2026 audit. Every case here reproduced a
 * real defect against PostgreSQL before it was fixed.
 */
import crypto from 'crypto';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';

const verifyFirebaseToken = vi.fn();
const createRefund = vi.fn();
const deleteByStorageKey = vi.fn();

vi.mock('../src/config/firebase', async () => {
  const actual = await vi.importActual<typeof import('../src/config/firebase')>('../src/config/firebase');
  return { ...actual, verifyFirebaseToken: (token: string) => verifyFirebaseToken(token) };
});
vi.mock('../src/shared/services/razorpay.service', async () => {
  const actual = await vi.importActual<typeof import('../src/shared/services/razorpay.service')>(
    '../src/shared/services/razorpay.service',
  );
  return { ...actual, createRefund: (input: unknown) => createRefund(input) };
});

import { createApp } from '../src/app';
import prisma from '../src/config/database';
import { signAccessToken } from '../src/shared/middleware/auth.middleware';
import { storageService } from '../src/modules/upload/storage.service';
import { paymentsService } from '../src/modules/payments/payments.service';

const app = createApp();
const DAY = 24 * 60 * 60 * 1000;
const uid = () => crypto.randomBytes(6).toString('hex');
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

let dbAvailable = false;

async function makeUser(overrides: Record<string, unknown> = {}) {
  const user = await prisma.user.create({
    data: {
      email: `audit-${uid()}@example.com`,
      passwordHash: await bcrypt.hash('password123', 4),
      firstName: 'Audit',
      lastName: 'User',
      ...overrides,
    },
  });
  return { user, token: signAccessToken({ userId: user.id, role: user.role }) };
}

async function makeSeller(overrides: Record<string, unknown> = {}) {
  const account = await makeUser();
  const pharmacy = await prisma.pharmacy.create({
    data: {
      userId: account.user.id,
      name: `Audit Pharmacy ${uid()}`,
      licenseNumber: `LIC-${uid()}`,
      address: '1 Test Road',
      city: 'Kolkata',
      district: 'Kolkata',
      country: 'IN',
      currency: 'INR',
      verificationStatus: 'APPROVED',
      ...overrides,
    },
  });
  return { ...account, pharmacy };
}

async function makeListing(pharmacyId: string, overrides: Record<string, unknown> = {}) {
  const medicine = await prisma.medicine.create({
    data: { name: `Audit Med ${uid()}`, company: 'Audit Pharma', dosageForm: 'TABLET', packSize: '10', category: 'Generic' },
  });
  return prisma.listing.create({
    data: {
      pharmacyId,
      medicineId: medicine.id,
      batchNumber: `B-${uid()}`,
      mfgDate: new Date(Date.now() - 200 * DAY),
      expiryDate: new Date(Date.now() + 300 * DAY),
      purchasePrice: 61.5,
      sellingPrice: 100,
      finalPrice: 100,
      availableQty: 100,
      status: 'ACTIVE',
      ...overrides,
    },
  });
}

async function makeOrder(buyerId: string, sellerId: string, listingId: string, overrides: Record<string, unknown> = {}) {
  return prisma.order.create({
    data: {
      orderNumber: `ORD-AUDIT-${uid()}`,
      buyerId,
      sellerId,
      status: 'CONFIRMED',
      totalAmount: 500,
      currency: 'INR',
      items: { create: { listingId, medicineName: 'Audit Med', batchNumber: 'B1', quantity: 5, unitPrice: 100, subtotal: 500 } },
      ...overrides,
    },
  });
}

async function capturedPayment(orderId: string, userId: string, overrides: Record<string, unknown> = {}) {
  return prisma.payment.create({
    data: {
      orderId,
      userId,
      providerOrderId: `order_${uid()}`,
      providerPaymentId: `pay_${uid()}`,
      amount: 500,
      currency: 'INR',
      status: 'CAPTURED',
      receipt: `r-${uid()}`,
      ...overrides,
    },
  });
}

function sendWebhook(event: string, payload: Record<string, unknown>, eventId = `evt_${uid()}`) {
  const body = JSON.stringify({ event, payload });
  const signature = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!).update(body).digest('hex');
  return request(app)
    .post('/api/v1/payments/webhook')
    .set('Content-Type', 'application/json')
    .set('x-razorpay-signature', signature)
    .set('x-razorpay-event-id', eventId)
    .send(body);
}

beforeAll(async () => {
  dbAvailable = await prisma.$queryRaw`SELECT 1`.then(() => true, () => false);
});

beforeEach((ctx) => {
  if (!dbAvailable) ctx.skip();
  verifyFirebaseToken.mockReset().mockResolvedValue(null);
  createRefund.mockReset().mockImplementation(async (input: { amount: number }) => ({
    id: `rfnd_${uid()}`, amount: input.amount, status: 'processed',
  }));
  deleteByStorageKey.mockReset();
});

describe('authentication', () => {
  it('never maps an unknown Firebase user onto an existing account', async () => {
    verifyFirebaseToken.mockResolvedValue({ uid: `fb-${uid()}`, email: `stranger-${uid()}@example.com` });
    const res = await request(app).get('/api/v1/auth/me').set(bearer('firebase-id-token'));
    expect(res.status).toBe(401);
  });

  it('does not link an account through an unverified Firebase email', async () => {
    const { user } = await makeUser();
    verifyFirebaseToken.mockResolvedValue({
      uid: `fb-${uid()}`, email: user.email, email_verified: false, firebase: { sign_in_provider: 'password' },
    });
    const res = await request(app).post('/api/v1/auth/firebase').send({ idToken: 'x' });
    expect(res.status).toBe(401);
    expect((await prisma.user.findUnique({ where: { id: user.id } }))?.firebaseUid).toBeNull();
  });

  it('still links an account through a verified Google email', async () => {
    const { user } = await makeUser();
    verifyFirebaseToken.mockResolvedValue({
      uid: `fb-${uid()}`, email: user.email, email_verified: true, firebase: { sign_in_provider: 'google.com' },
    });
    const res = await request(app).post('/api/v1/auth/firebase').send({ idToken: 'x' });
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(user.id);
  });

  it('logs in regardless of email letter case', async () => {
    const local = `Mixed-${uid()}`;
    const email = `${local}@Example.com`;
    const reg = await request(app).post('/api/v1/auth/register')
      .send({ email, password: 'password123', firstName: 'A', lastName: 'B' });
    expect(reg.status).toBe(201);
    const login = await request(app).post('/api/v1/auth/login').send({ email, password: 'password123' });
    expect(login.status).toBe(200);
  });

  it('logs in with the same phone typed with or without the country code', async () => {
    const national = `9${crypto.randomInt(100_000_000, 999_999_999)}`;
    const reg = await request(app).post('/api/v1/auth/register')
      .send({ phone: national, password: 'password123', firstName: 'A', lastName: 'B' });
    expect(reg.status).toBe(201);
    for (const phone of [national, `+91${national}`]) {
      const login = await request(app).post('/api/v1/auth/login').send({ phone, password: 'password123' });
      expect(login.status).toBe(200);
    }
  });

  it('keeps other devices signed in and does not accept a refresh token as an access token', async () => {
    const { user } = await makeUser();
    const signIn = () => request(app).post('/api/v1/auth/login').send({ email: user.email, password: 'password123' });
    const phone = await signIn();
    await signIn();
    const asAccess = await request(app).get('/api/v1/auth/me').set(bearer(phone.body.refreshToken));
    expect(asAccess.status).toBe(401);
    const refreshed = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: phone.body.refreshToken });
    expect(refreshed.status).toBe(200);
  });

  it('does not store refresh tokens in clear text', async () => {
    const { user } = await makeUser();
    const res = await request(app).post('/api/v1/auth/login').send({ email: user.email, password: 'password123' });
    const rows = await prisma.refreshToken.findMany({ where: { userId: user.id } });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((r) => r.token)).not.toContain(res.body.refreshToken);
    const replay = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: rows[0].token });
    expect(replay.status).toBe(401);
  });

  it('ends every session when the password is reset', async () => {
    const { user } = await makeUser();
    const login = await request(app).post('/api/v1/auth/login').send({ email: user.email, password: 'password123' });
    const raw = crypto.randomBytes(32).toString('hex');
    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: crypto.createHash('sha256').update(raw).digest('hex'),
        expiresAt: new Date(Date.now() + DAY),
      },
    });
    const reset = await request(app).post('/api/v1/auth/reset-password').send({ token: raw, newPassword: 'new-password-1' });
    expect(reset.status).toBe(200);
    const refresh = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: login.body.refreshToken });
    expect(refresh.status).toBe(401);
    const me = await request(app).get('/api/v1/auth/me').set(bearer(login.body.accessToken));
    expect(me.status).toBe(401);
  });
});

describe('listings', () => {
  it('never exposes the seller purchase price to anyone else', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const listing = await makeListing(seller.pharmacy.id);
    const search = await request(app).get(`/api/v1/listings/search?pharmacyId=${seller.pharmacy.id}`);
    expect(search.body.data).toHaveLength(1);
    expect(search.body.data[0]).not.toHaveProperty('purchasePrice');
    const detail = await request(app).get(`/api/v1/listings/${listing.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body).not.toHaveProperty('purchasePrice');
    const cart = await request(app).post('/api/v1/cart').set(bearer(buyer.token)).send({ listingId: listing.id, quantity: 1 });
    expect(cart.status).toBe(201);
    expect(cart.body.listing).not.toHaveProperty('purchasePrice');
    const br = await request(app).post('/api/v1/buy-requests').set(bearer(buyer.token))
      .send({ sellerId: seller.pharmacy.id, listingIds: [{ listingId: listing.id, quantity: 1 }] });
    expect(br.status).toBe(201);
    expect(br.body.items[0].listing).not.toHaveProperty('purchasePrice');
    const own = await request(app).get(`/api/v1/listings/${listing.id}`).set(bearer(seller.token));
    expect(Number(own.body.purchasePrice)).toBe(61.5);
    const inventory = await request(app).get('/api/v1/listings/inventory').set(bearer(seller.token));
    expect(Number(inventory.body.data[0].purchasePrice)).toBe(61.5);
  });

  it('does not publish drafts', async () => {
    const seller = await makeSeller();
    const draft = await makeListing(seller.pharmacy.id, { status: 'DRAFT' });
    const search = await request(app).get(`/api/v1/listings/search?pharmacyId=${seller.pharmacy.id}&status=DRAFT`);
    expect(search.body.data ?? []).toHaveLength(0);
    expect((await request(app).get(`/api/v1/listings/${draft.id}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/listings/${draft.id}`).set(bearer(seller.token))).status).toBe(200);
  });

  it('hides and refuses to sell medicine that is past its expiry date', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const expired = await makeListing(seller.pharmacy.id, { expiryDate: new Date(Date.now() - DAY) });
    const search = await request(app).get(`/api/v1/listings/search?pharmacyId=${seller.pharmacy.id}`);
    expect(search.body.data).toHaveLength(0);
    const cart = await request(app).post('/api/v1/cart').set(bearer(buyer.token)).send({ listingId: expired.id, quantity: 1 });
    expect(cart.status).toBe(400);
    const br = await request(app).post('/api/v1/buy-requests').set(bearer(buyer.token))
      .send({ sellerId: seller.pharmacy.id, listingIds: [{ listingId: expired.id, quantity: 1 }] });
    expect(br.status).toBe(400);
  });

  it('rejects creating or activating an already expired listing', async () => {
    const seller = await makeSeller();
    const expired = await makeListing(seller.pharmacy.id, { status: 'EXPIRED', expiryDate: new Date(Date.now() - DAY) });
    const activate = await request(app).post(`/api/v1/listings/${expired.id}/activate`).set(bearer(seller.token));
    expect(activate.status).toBe(400);
    const create = await request(app).post('/api/v1/listings').set(bearer(seller.token)).send({
      medicineId: expired.medicineId, batchNumber: 'X1',
      mfgDate: new Date(Date.now() - 400 * DAY).toISOString(),
      expiryDate: new Date(Date.now() - DAY).toISOString(),
      purchasePrice: 10, sellingPrice: 20, availableQty: 5, status: 'ACTIVE',
    });
    expect(create.status).toBe(400);
  });

  it('stops a suspended pharmacy from selling', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const listing = await makeListing(seller.pharmacy.id);
    const br = await request(app).post('/api/v1/buy-requests').set(bearer(buyer.token))
      .send({ sellerId: seller.pharmacy.id, listingIds: [{ listingId: listing.id, quantity: 1 }] });
    expect(br.status).toBe(201);
    await prisma.pharmacy.update({ where: { id: seller.pharmacy.id }, data: { isActive: false } });
    const pause = await request(app).post(`/api/v1/listings/${listing.id}/pause`).set(bearer(seller.token));
    expect(pause.status).toBe(403);
    const accept = await request(app).post(`/api/v1/buy-requests/${br.body.id}/respond`).set(bearer(seller.token)).send({ action: 'accept' });
    expect(accept.status).toBe(403);
    const again = await request(app).post('/api/v1/buy-requests').set(bearer(buyer.token))
      .send({ sellerId: seller.pharmacy.id, listingIds: [{ listingId: listing.id, quantity: 1 }] });
    expect(again.status).toBe(400);
  });

  it('checks price alerts when a seller lowers a price', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const listing = await makeListing(seller.pharmacy.id);
    await prisma.priceAlert.create({ data: { userId: buyer.user.id, medicineId: listing.medicineId, maxPrice: 80 } });
    const res = await request(app).patch(`/api/v1/listings/${listing.id}/price`).set(bearer(seller.token)).send({ sellingPrice: 75 });
    expect(res.status).toBe(200);
    expect(await prisma.triggeredAlert.count({ where: { userId: buyer.user.id } })).toBe(1);
  });
});

describe('verified buyers only', () => {
  it('requires an approved, active pharmacy to send a buy request', async () => {
    const seller = await makeSeller();
    const listing = await makeListing(seller.pharmacy.id);
    const send = (token: string) => request(app).post('/api/v1/buy-requests').set(bearer(token))
      .send({ sellerId: seller.pharmacy.id, listingIds: [{ listingId: listing.id, quantity: 1 }] });
    expect((await send((await makeUser()).token)).status).toBe(403);
    expect((await send((await makeSeller({ verificationStatus: 'UNDER_REVIEW' })).token)).status).toBe(403);
    expect((await send((await makeSeller({ isActive: false })).token)).status).toBe(403);
    expect((await send((await makeSeller()).token)).status).toBe(201);
  });

  it('does not let a seller accept an older request from an unverified buyer', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const listing = await makeListing(seller.pharmacy.id);
    const br = await request(app).post('/api/v1/buy-requests').set(bearer(buyer.token))
      .send({ sellerId: seller.pharmacy.id, listingIds: [{ listingId: listing.id, quantity: 10 }] });
    await prisma.pharmacy.update({ where: { id: buyer.pharmacy.id }, data: { verificationStatus: 'REJECTED' } });
    const respond = (action: string) => request(app).post(`/api/v1/buy-requests/${br.body.id}/respond`)
      .set(bearer(seller.token)).send({ action });
    expect((await respond('accept')).status).toBe(400);
    expect((await prisma.listing.findUnique({ where: { id: listing.id } }))?.availableQty).toBe(100);
    expect((await respond('reject')).status).toBe(200);
  });
});

describe('phones from any country', () => {
  it('needs a country code when the number is not a known local format', async () => {
    const register = (phone: string) => request(app).post('/api/v1/auth/register')
      .send({ phone, password: 'password123', firstName: 'A', lastName: 'B' });
    const national = `17${crypto.randomInt(10_000_000, 99_999_999)}`;
    expect((await register(`0${national}`)).status).toBe(400);
    expect((await register(`+880${national}`)).status).toBe(201);
  });
});

describe('orders under concurrency', () => {
  it('accepting a request twice at once reserves stock once', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const listing = await makeListing(seller.pharmacy.id);
    const br = await request(app).post('/api/v1/buy-requests').set(bearer(buyer.token))
      .send({ sellerId: seller.pharmacy.id, listingIds: [{ listingId: listing.id, quantity: 10 }] });
    const accept = () => request(app).post(`/api/v1/buy-requests/${br.body.id}/respond`).set(bearer(seller.token)).send({ action: 'accept' });
    const results = await Promise.all([accept(), accept(), accept()]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await prisma.listing.findUnique({ where: { id: listing.id } }))?.availableQty).toBe(90);
    expect((await prisma.buyRequest.findUnique({ where: { id: br.body.id } }))?.status).toBe('ACCEPTED');
  });

  it('cancelling an order twice at once restores stock once', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const listing = await makeListing(seller.pharmacy.id);
    const order = await makeOrder(buyer.user.id, seller.pharmacy.id, listing.id);
    const cancel = () => request(app).post(`/api/v1/orders/${order.id}/cancel`).set(bearer(buyer.token)).send({});
    const results = await Promise.all([cancel(), cancel(), cancel()]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await prisma.listing.findUnique({ where: { id: listing.id } }))?.availableQty).toBe(105);
  });
});

describe('payments', () => {
  it('does not let a buyer refund an order that was already shipped or delivered', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const listing = await makeListing(seller.pharmacy.id);
    for (const status of ['SHIPPED', 'DELIVERED']) {
      const order = await makeOrder(buyer.user.id, seller.pharmacy.id, listing.id, { status, paymentStatus: 'PAID', paymentMethod: 'RAZORPAY' });
      await capturedPayment(order.id, buyer.user.id);
      const res = await request(app).post(`/api/v1/payments/${order.id}/refund`).set(bearer(buyer.token)).send({});
      expect(res.status).toBe(403);
      const bySeller = await request(app).post(`/api/v1/payments/${order.id}/refund`).set(bearer(seller.token)).send({});
      expect(bySeller.status).toBe(201);
    }
    expect(createRefund).toHaveBeenCalledTimes(2);
  });

  it('processes a webhook retry after the first attempt failed', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const listing = await makeListing(seller.pharmacy.id);
    const order = await makeOrder(buyer.user.id, seller.pharmacy.id, listing.id, { paymentMethod: 'RAZORPAY' });
    const payment = await capturedPayment(order.id, buyer.user.id, { status: 'CREATED', providerPaymentId: null });
    const payload = { payment: { entity: { id: `pay_${uid()}`, order_id: payment.providerOrderId, method: 'upi' } } };
    const eventId = `evt_${uid()}`;
    const spy = vi.spyOn(paymentsService as never, 'markCapturedByProvider' as never).mockRejectedValueOnce(new Error('db down') as never);
    expect((await sendWebhook('payment.captured', payload, eventId)).status).toBe(500);
    spy.mockRestore();
    expect((await sendWebhook('payment.captured', payload, eventId)).status).toBe(200);
    expect((await prisma.order.findUnique({ where: { id: order.id } }))?.paymentStatus).toBe('PAID');
  });

  it('refunds money that arrives after the order was cancelled', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const listing = await makeListing(seller.pharmacy.id);
    const order = await makeOrder(buyer.user.id, seller.pharmacy.id, listing.id, { status: 'CANCELLED', paymentMethod: 'RAZORPAY' });
    const payment = await capturedPayment(order.id, buyer.user.id, { status: 'CANCELLED', providerPaymentId: null });
    await sendWebhook('payment.captured', { payment: { entity: { id: `pay_${uid()}`, order_id: payment.providerOrderId } } });
    expect(createRefund).toHaveBeenCalledTimes(1);
    expect((await prisma.order.findUnique({ where: { id: order.id } }))?.paymentStatus).toBe('REFUNDED');
  });

  it('a late capture event does not undo a refund', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const listing = await makeListing(seller.pharmacy.id);
    const order = await makeOrder(buyer.user.id, seller.pharmacy.id, listing.id, { paymentStatus: 'REFUNDED', paymentMethod: 'RAZORPAY' });
    const payment = await capturedPayment(order.id, buyer.user.id, { status: 'REFUNDED' });
    await sendWebhook('order.paid', { payment: { entity: { id: payment.providerPaymentId, order_id: payment.providerOrderId } } });
    expect((await prisma.order.findUnique({ where: { id: order.id } }))?.paymentStatus).toBe('REFUNDED');
  });
});

describe('chat privacy', () => {
  it('does not let an outsider attach someone else\'s order to a conversation', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const outsider = await makeUser();
    const listing = await makeListing(seller.pharmacy.id);
    const order = await makeOrder(buyer.user.id, seller.pharmacy.id, listing.id);
    const res = await request(app).post('/api/v1/chat/conversations').set(bearer(outsider.token))
      .send({ participantId: seller.user.id, orderId: order.id });
    expect(res.status).toBe(403);
  });

  it('returns the newest messages first page and refuses forged system messages', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const conv = await request(app).post('/api/v1/chat/conversations').set(bearer(buyer.token)).send({ participantId: seller.user.id });
    await prisma.message.createMany({
      data: Array.from({ length: 60 }, (_, i) => ({
        conversationId: conv.body.id, senderId: buyer.user.id, content: `m${i}`, createdAt: new Date(Date.now() - (60 - i) * 1000),
      })),
    });
    const res = await request(app).get(`/api/v1/chat/conversations/${conv.body.id}/messages`).set(bearer(buyer.token));
    const contents = res.body.data.map((m: { content: string }) => m.content);
    expect(contents[contents.length - 1]).toBe('m59');
    expect(contents[0]).toBe('m10');
    const forged = await request(app).post(`/api/v1/chat/conversations/${conv.body.id}/messages`).set(bearer(buyer.token))
      .send({ content: 'Payment received', type: 'SYSTEM' });
    expect(forged.status).toBe(400);
  });
});

describe('files and verification', () => {
  it('a seller cannot delete another file through replaceUrl', async () => {
    const seller = await makeSeller();
    const spy = vi.spyOn(storageService, 'deleteFile').mockImplementation(async (url) => { deleteByStorageKey(url); });
    const { default: sharp } = await import('sharp');
    const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#fff' } }).png().toBuffer();
    const res = await request(app).post('/api/v1/upload/medicine-image').set(bearer(seller.token))
      .field('replaceUrl', 'https://firebasestorage.googleapis.com/v0/b/x/o/documents%2Fother-license.pdf?alt=media')
      .attach('file', png, 'a.png');
    expect(res.status).toBe(201);
    expect(deleteByStorageKey).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('reads the storage key out of a signed document URL', () => {
    vi.stubEnv('FIREBASE_STORAGE_BUCKET', 'my-bucket');
    const key = storageService.extractStorageKey('https://storage.googleapis.com/my-bucket/documents/abc-my%20file.pdf?GoogleAccessId=x&Expires=1&Signature=y');
    vi.unstubAllEnvs();
    expect(key).toBe('documents/abc-my file.pdf');
  });

  it('lets a rejected pharmacy correct its details and apply again', async () => {
    const seller = await makeSeller({ verificationStatus: 'REJECTED', rejectionReason: 'Blurry license' });
    const res = await request(app).post('/api/v1/pharmacies/register').set(bearer(seller.token)).send({ country: 'IN',
      name: 'Corrected Name', licenseNumber: seller.pharmacy.licenseNumber, address: '2 New Road', city: 'Kolkata', district: 'Kolkata',
    });
    expect(res.status).toBe(200);
    expect(res.body.verificationStatus).toBe('PENDING');
    expect(res.body.rejectionReason).toBeNull();
    const approved = await makeSeller();
    const again = await request(app).post('/api/v1/pharmacies/register').set(bearer(approved.token)).send({ country: 'IN',
      name: 'Hijack', licenseNumber: `LIC-${uid()}`, address: '2 New Road', city: 'Kolkata', district: 'Kolkata',
    });
    expect(again.status).toBe(409);
  });
});

describe('robustness', () => {
  it('answers bad pagination and filters without a server error', async () => {
    const { token } = await makeUser();
    for (const path of ['/orders?page=abc', '/orders?status=NOPE', '/buy-requests?limit=-5', '/buy-requests?status=NOPE', '/notifications?page=x']) {
      const res = await request(app).get(`/api/v1${path}`).set(bearer(token));
      expect([200, 400], path).toContain(res.status);
    }
    const huge = await request(app).get('/api/v1/orders?limit=1000000').set(bearer(token));
    expect(huge.body.pagination.limit).toBeLessThanOrEqual(100);
  });

  it('answers malformed JSON and oversized uploads with a 4xx', async () => {
    const bad = await request(app).post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(bad.status).toBe(400);
    const seller = await makeSeller();
    const big = await request(app).post('/api/v1/upload/medicine-image').set(bearer(seller.token))
      .attach('file', Buffer.alloc(6 * 1024 * 1024), 'big.png');
    expect(big.status).toBe(413);
  });

  it('reports the price trend from real sales, not from the medicine id', async () => {
    const seller = await makeSeller();
    const buyer = await makeSeller();
    const listing = await makeListing(seller.pharmacy.id);
    const watch = () => request(app).get('/api/v1/watchlist').set(bearer(buyer.token));
    await prisma.watchlistItem.create({ data: { userId: buyer.user.id, medicineId: listing.medicineId } });
    expect((await watch()).body.data[0].priceTrend).toBe('STABLE');
    const order = await makeOrder(buyer.user.id, seller.pharmacy.id, listing.id, { status: 'DELIVERED' });
    await prisma.orderItem.updateMany({ where: { orderId: order.id }, data: { unitPrice: 130 } });
    expect((await watch()).body.data[0].priceTrend).toBe('DOWN');
    const history = await request(app).get(`/api/v1/medicines/${listing.medicineId}/price-history?currency=INR`);
    expect(history.status).toBe(200);
    expect(history.body.data).toHaveLength(1);
    expect(history.body.data[0].averagePrice).toBe(130);
  });
});

describe('scheduled maintenance on serverless', () => {
  it('requires the cron secret and runs the daily jobs', async () => {
    expect((await request(app).get('/api/v1/cron/daily')).status).toBe(503);
    vi.stubEnv('CRON_SECRET', 'a-long-random-cron-secret');
    expect((await request(app).get('/api/v1/cron/daily').set(bearer('wrong'))).status).toBe(401);
    const seller = await makeSeller();
    const listing = await makeListing(seller.pharmacy.id, { expiryDate: new Date(Date.now() - DAY) });
    const res = await request(app).get('/api/v1/cron/daily').set(bearer('a-long-random-cron-secret'));
    vi.unstubAllEnvs();
    expect(res.status).toBe(200);
    expect(res.body.failed).toEqual([]);
    expect((await prisma.listing.findUnique({ where: { id: listing.id } }))?.status).toBe('EXPIRED');
  });
});
