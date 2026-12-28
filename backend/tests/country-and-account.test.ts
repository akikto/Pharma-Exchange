/** Trade stays inside one country, prices keep their currency, and owners can delete their account. */
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const deleteFirebaseUser = vi.fn();
vi.mock('../src/config/firebase', async () => {
  const actual = await vi.importActual<typeof import('../src/config/firebase')>('../src/config/firebase');
  return { ...actual, getFirebaseAuth: () => ({ deleteUser: deleteFirebaseUser }) };
});

import { createApp } from '../src/app';
import prisma from '../src/config/database';
import { priceAlertService } from '../src/modules/watchlist/priceAlert.service';
import { isOnlinePaymentAvailable } from '../src/modules/order/order.payment-method';
import { storageService } from '../src/modules/upload/storage.service';
import { signAccessToken } from '../src/shared/middleware/auth.middleware';
import { env } from '../src/config/env';

const app = createApp();
const DAY = 24 * 60 * 60 * 1000;
const PASSWORD = 'password123';
const uid = () => crypto.randomBytes(6).toString('hex');
const as = (token: string) => ({ Authorization: `Bearer ${token}` });

let dbAvailable = false;

async function makePharmacy(country: string | null, currency: string | null, user: Record<string, unknown> = {}) {
  const owner = await prisma.user.create({
    data: {
      email: `country-${uid()}@example.com`, passwordHash: await bcrypt.hash(PASSWORD, 4),
      firstName: 'Asha', lastName: 'Roy', ...user,
    },
  });
  const pharmacy = await prisma.pharmacy.create({
    data: {
      userId: owner.id, name: `Shop ${uid()}`, licenseNumber: `LIC-${uid()}`, address: '1 Test Road',
      city: 'Town', district: 'Town', country, currency, latitude: 1, longitude: 1, verificationStatus: 'APPROVED',
    },
  });
  return { owner, pharmacy, token: signAccessToken({ userId: owner.id, role: owner.role }) };
}

async function makeListing(pharmacyId: string, medicineId?: string, finalPrice = 100) {
  const medicine = medicineId ?? (await prisma.medicine.create({
    data: { name: `Med ${uid()}`, company: 'Test Pharma', dosageForm: 'TABLET', packSize: '10', category: 'Generic' },
  })).id;
  return prisma.listing.create({
    data: {
      pharmacyId, medicineId: medicine, batchNumber: `B-${uid()}`, mfgDate: new Date(Date.now() - 200 * DAY),
      expiryDate: new Date(Date.now() + 300 * DAY), purchasePrice: 50, sellingPrice: finalPrice, finalPrice,
      availableQty: 100, status: 'ACTIVE',
    },
  });
}

const makeOrder = (buyerId: string, sellerId: string, listingId: string, overrides: Record<string, unknown> = {}) =>
  prisma.order.create({
    data: {
      orderNumber: `ORD-T-${uid()}`, buyerId, sellerId, status: 'DELIVERED', totalAmount: 500,
      items: { create: { listingId, medicineName: 'Med', batchNumber: 'B1', quantity: 5, unitPrice: 100, subtotal: 500 } },
      ...overrides,
    },
  });

const buy = (token: string, sellerId: string, listingId: string) =>
  request(app).post('/api/v1/buy-requests').set(as(token)).send({ sellerId, listingIds: [{ listingId, quantity: 1 }] });

const deleteAccount = (token: string, body: Record<string, unknown> = { confirm: 'DELETE', password: PASSWORD }) =>
  request(app).delete('/api/v1/auth/me').set(as(token)).send(body);

beforeAll(async () => {
  dbAvailable = await prisma.$queryRaw`SELECT 1`.then(() => true, () => false);
});
beforeEach((ctx) => {
  if (!dbAvailable) ctx.skip();
  deleteFirebaseUser.mockReset();
});

describe('trade inside one country', () => {
  it('lets a buyer order at home and fixes the currency on the request and the order', async () => {
    const [seller, buyer] = [await makePharmacy('LK', 'LKR'), await makePharmacy('LK', 'LKR')];
    const listing = await makeListing(seller.pharmacy.id);
    const sent = await buy(buyer.token, seller.pharmacy.id, listing.id);
    expect(sent.status).toBe(201);
    expect(sent.body.currency).toBe('LKR');
    const accepted = await request(app).post(`/api/v1/buy-requests/${sent.body.id}/respond`)
      .set(as(seller.token)).send({ action: 'accept' });
    expect(accepted.body.order.currency).toBe('LKR');
  });

  it('refuses a purchase, a cart item and an old request across a border', async () => {
    const [seller, buyer] = [await makePharmacy('IN', 'INR'), await makePharmacy('LK', 'LKR')];
    const listing = await makeListing(seller.pharmacy.id);
    const sent = await buy(buyer.token, seller.pharmacy.id, listing.id);
    expect(sent.status).toBe(400);
    expect(sent.body.error).toMatch(/own country/);
    const cart = await request(app).post('/api/v1/cart').set(as(buyer.token)).send({ listingId: listing.id, quantity: 1 });
    expect(cart.status).toBe(400);
    const old = await prisma.buyRequest.create({
      data: {
        requestNumber: `BR-${uid()}`, buyerId: buyer.owner.id, sellerId: seller.pharmacy.id, totalAmount: 100,
        items: { create: { listingId: listing.id, quantity: 1, unitPrice: 100, subtotal: 100 } },
      },
    });
    const accepted = await request(app).post(`/api/v1/buy-requests/${old.id}/respond`)
      .set(as(seller.token)).send({ action: 'accept' });
    expect(accepted.status).toBe(400);
  });

  it('filters search and comparison by country, and never ranks prices of different currencies', async () => {
    const [bd, india] = [await makePharmacy('LK', 'LKR'), await makePharmacy('IN', 'INR')];
    const listing = await makeListing(bd.pharmacy.id, undefined, 120);
    await makeListing(india.pharmacy.id, listing.medicineId, 90);
    const medicine = await prisma.medicine.findUniqueOrThrow({ where: { id: listing.medicineId } });

    const search = await request(app).get('/api/v1/listings/search').query({ q: medicine.name, country: 'lk' });
    expect(search.body.data).toHaveLength(1);
    expect(search.body.data[0].pharmacy).toMatchObject({ country: 'LK', currency: 'LKR' });
    const home = await request(app).get('/api/v1/listings/compare').query({ medicineId: medicine.id, country: 'LK' });
    expect(home.body.stats).toMatchObject({ sellerCount: 1, lowestPrice: 120 });
    const all = await request(app).get('/api/v1/listings/compare').query({ medicineId: medicine.id });
    expect(all.body.stats).toMatchObject({ sellerCount: 2, lowestPrice: 0 });
    expect((await request(app).get('/api/v1/listings/search').query({ country: 'ZZ' })).status).toBe(400);
  });

  it('sends price alerts only inside the country', async () => {
    const [seller, local, foreign] = [
      await makePharmacy('LK', 'LKR'), await makePharmacy('LK', 'LKR'), await makePharmacy('IN', 'INR'),
    ];
    const listing = await makeListing(seller.pharmacy.id);
    for (const { owner } of [local, foreign]) {
      await prisma.priceAlert.create({ data: { userId: owner.id, medicineId: listing.medicineId, maxPrice: 150 } });
    }
    await priceAlertService.evaluateListing(listing);
    const triggered = await prisma.triggeredAlert.findMany({ where: { medicineId: listing.medicineId } });
    expect(triggered.map((row) => row.userId)).toEqual([local.owner.id]);
    const note = await prisma.notification.findFirstOrThrow({ where: { userId: local.owner.id } });
    expect(note.body).toContain('LKR');
  });

  it('asks an older pharmacy for its country once, and labels its earlier records', async () => {
    const [seller, buyer] = [await makePharmacy(null, null), await makePharmacy('NP', 'NPR')];
    const listing = await makeListing(seller.pharmacy.id);
    const order = await makeOrder(buyer.owner.id, seller.pharmacy.id, listing.id);
    expect((await buy(buyer.token, seller.pharmacy.id, listing.id)).status).toBe(400);

    const set = (country: string) => request(app).patch('/api/v1/pharmacies/me/country').set(as(seller.token)).send({ country });
    expect((await set('XX')).status).toBe(400);
    expect((await set('NP')).body).toMatchObject({ country: 'NP', currency: 'NPR' });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).currency).toBe('NPR');
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe('ACTIVE');
    expect((await set('IN')).status).toBe(409);
    expect((await buy(buyer.token, seller.pharmacy.id, listing.id)).status).toBe(201);
  });

  it('pauses the listings when an admin moves a pharmacy to another currency', async () => {
    const [seller, admin] = [await makePharmacy('LK', 'LKR'), await makePharmacy('LK', 'LKR', { role: 'ADMIN' })];
    const listing = await makeListing(seller.pharmacy.id);
    const res = await request(app).patch(`/api/v1/admin/pharmacies/${seller.pharmacy.id}`)
      .set(as(admin.token)).send({ country: 'IN' });
    expect(res.body).toMatchObject({ country: 'IN', currency: 'INR' });
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe('PAUSED');
  });

  it('offers online payment only in the currency of the payment account', async () => {
    const [seller, buyer] = [await makePharmacy('LK', 'LKR'), await makePharmacy('LK', 'LKR')];
    const listing = await makeListing(seller.pharmacy.id);
    const order = await makeOrder(buyer.owner.id, seller.pharmacy.id, listing.id, { status: 'CONFIRMED', currency: 'LKR' });
    expect(env.RAZORPAY_CURRENCY).toBe('INR');
    expect(isOnlinePaymentAvailable({ currency: 'LKR' })).toBe(false);
    const res = await request(app).post('/api/v1/payments/create-order').set(as(buyer.token)).send({ orderId: order.id });
    expect(res.status).toBe(400);
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(0);
  });
});

describe('account deletion', () => {
  it('needs the typed confirmation and the right password', async () => {
    const account = await makePharmacy('IN', 'INR');
    expect((await deleteAccount(account.token, { password: PASSWORD })).status).toBe(400);
    expect((await deleteAccount(account.token, { confirm: 'DELETE' })).status).toBe(400);
    expect((await deleteAccount(account.token, { confirm: 'DELETE', password: 'wrong' })).status).toBe(400);
    const me = await request(app).get('/api/v1/auth/me').set(as(account.token));
    expect(me.body.hasPassword).toBe(true);
    expect(me.body).not.toHaveProperty('passwordHash');
  });

  it('refuses while goods or money are still owed, and changes nothing', async () => {
    const [seller, buyer] = [await makePharmacy('IN', 'INR'), await makePharmacy('IN', 'INR')];
    const listing = await makeListing(seller.pharmacy.id);
    const order = await makeOrder(buyer.owner.id, seller.pharmacy.id, listing.id, { status: 'SHIPPED' });
    expect((await deleteAccount(buyer.token)).status).toBe(409);
    expect((await deleteAccount(seller.token)).status).toBe(409);
    await prisma.order.update({ where: { id: order.id }, data: { status: 'CANCELLED', paymentStatus: 'PAID' } });
    expect((await deleteAccount(seller.token)).status).toBe(409);
    const kept = await prisma.user.findUniqueOrThrow({ where: { id: seller.owner.id } });
    expect(kept).toMatchObject({ firstName: 'Asha', isActive: true, deletedAt: null });
  });

  it('erases personal data, keeps the trade record and frees email and license', async () => {
    const firebaseUid = `fb-${uid()}`;
    const [seller, buyer] = [await makePharmacy('IN', 'INR', { firebaseUid }), await makePharmacy('IN', 'INR')];
    const [sold, unsold] = [await makeListing(seller.pharmacy.id), await makeListing(seller.pharmacy.id)];
    const order = await makeOrder(buyer.owner.id, seller.pharmacy.id, sold.id);
    const pending = await buy(buyer.token, seller.pharmacy.id, sold.id);
    await prisma.notification.create({ data: { userId: seller.owner.id, type: 'SYSTEM', title: 'x', body: 'y' } });

    expect((await deleteAccount(seller.token)).status).toBe(200);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: seller.owner.id } });
    expect(user).toMatchObject({
      firstName: 'Deleted', email: null, phone: null, passwordHash: null, firebaseUid: null, isActive: false,
    });
    const pharmacy = await prisma.pharmacy.findUniqueOrThrow({ where: { id: seller.pharmacy.id } });
    expect(pharmacy).toMatchObject({ name: seller.pharmacy.name, address: '', latitude: null, isActive: false });
    expect(await prisma.order.count({ where: { id: order.id } })).toBe(1);
    expect(await prisma.listing.count({ where: { id: unsold.id } })).toBe(0);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: sold.id } })).status).toBe('PAUSED');
    expect(await prisma.notification.count({ where: { userId: seller.owner.id } })).toBe(0);
    expect((await prisma.buyRequest.findUniqueOrThrow({ where: { id: pending.body.id } })).status).toBe('CANCELLED');
    expect(await prisma.notification.count({ where: { userId: buyer.owner.id, title: 'Buy Request Cancelled' } })).toBe(1);
    expect(deleteFirebaseUser).toHaveBeenCalledWith(firebaseUid);

    expect((await request(app).get('/api/v1/auth/me').set(as(seller.token))).status).toBe(401);
    expect((await request(app).get(`/api/v1/pharmacies/${seller.pharmacy.id}`)).status).toBe(404);

    const again = await request(app).post('/api/v1/auth/register')
      .send({ email: seller.owner.email, password: PASSWORD, firstName: 'Asha', lastName: 'Roy' });
    expect(again.status).toBe(201);
    const shop = await request(app).post('/api/v1/pharmacies/register').set(as(again.body.accessToken)).send({
      name: 'New shop', licenseNumber: seller.pharmacy.licenseNumber, address: '2 Test Road', city: 'Town', district: 'Town', country: 'IN',
    });
    expect(shop.status).toBe(201);
  });

  it('works without a password for a Google account, and forgets a shop that never traded', async () => {
    const account = await makePharmacy('IN', 'INR', { passwordHash: null });
    expect((await deleteAccount(account.token, { confirm: 'DELETE' })).status).toBe(200);
    const pharmacy = await prisma.pharmacy.findUniqueOrThrow({ where: { id: account.pharmacy.id } });
    expect(pharmacy.name).toBe('Closed pharmacy');
    expect(pharmacy.licenseNumber).not.toContain(account.pharmacy.licenseNumber);
  });

  it('deletes the own files but never a file that another account uses', async () => {
    const [account, other] = [await makePharmacy('IN', 'INR'), await makePharmacy('IN', 'INR')];
    const link = (name: string, signature: string) => `https://storage.example.com/documents/${name}?sig=${signature}`;
    const [own, shared] = [`${uid()}-own.pdf`, `${uid()}-shared.pdf`];
    const add = (pharmacyId: string, fileUrl: string) =>
      prisma.pharmacyDocument.create({ data: { pharmacyId, type: 'OTHER', fileUrl, fileName: 'x.pdf' } });
    await add(account.pharmacy.id, link(own, 'a'));
    await add(account.pharmacy.id, link(shared, 'b'));
    await add(other.pharmacy.id, link(shared, 'c'));
    const remove = vi.spyOn(storageService, 'deleteByStorageKey').mockResolvedValue();
    expect((await deleteAccount(account.token)).status).toBe(200);
    expect(remove.mock.calls).toEqual([[`documents/${own}`]]);
    remove.mockRestore();
  });

  it('is not available to admins', async () => {
    const admin = await makePharmacy('IN', 'INR', { role: 'ADMIN' });
    expect((await deleteAccount(admin.token)).status).toBe(403);
  });
});
