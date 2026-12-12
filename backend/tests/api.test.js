import assert from 'node:assert/strict';
import test from 'node:test';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { catalogCache } from '../src/utils/cache.js';
import { createMockFirestore } from './helpers/firestore.js';

// Prevent unit/contract tests from sending real Gmail SMTP emails to mock addresses
env.nodeEnv = 'test';
env.smtpUser = '';
env.smtpPass = '';

function createMockFirestore(initialCollections = {}) {
  const store = new Map();
  for (const [name, docs] of Object.entries(initialCollections)) {
    const colMap = new Map();
    for (const [id, data] of Object.entries(docs)) {
      colMap.set(id, { ...data });
    }
    store.set(name, colMap);
  }

  function ensureCollection(name) {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name);
  }

  function makeDocSnapshot(id, data) {
    return {
      id,
      exists: data !== undefined,
      data: () => (data ? { ...data } : undefined),
      ref: null,
    };
  }

  function makeDocRef(colName, id) {
    return {
      id,
      async get() {
        const col = ensureCollection(colName);
        const snap = makeDocSnapshot(id, col.get(id));
        snap.ref = this;
        return snap;
      },
      async set(data, opts = {}) {
        const col = ensureCollection(colName);
        const prev = opts.merge ? col.get(id) || {} : {};
        col.set(id, { ...prev, ...data });
      },
      async update(data) {
        const col = ensureCollection(colName);
        const prev = col.get(id) || {};
        col.set(id, { ...prev, ...data });
      },
    };
  }

  function makeQuery(colName, filters = [], maxLimit = null) {
    return {
      where(field, op, value) {
        return makeQuery(colName, [...filters, { field, op, value }], maxLimit);
      },
      limit(n) {
        return makeQuery(colName, filters, n);
      },
      async get() {
        const col = ensureCollection(colName);
        let entries = [...col.entries()];
        for (const f of filters) {
          if (f.op === '==') {
            entries = entries.filter(([, doc]) => doc[f.field] === f.value);
          }
        }
        if (maxLimit !== null) {
          entries = entries.slice(0, maxLimit);
        }
        const docs = entries.map(([id, data]) => {
          const snap = makeDocSnapshot(id, data);
          snap.ref = makeDocRef(colName, id);
          return snap;
        });
        return { empty: docs.length === 0, docs };
      },
    };
  }

  let autoIdCounter = 1;
  return {
    collection(name) {
      return {
        ...makeQuery(name),
        doc(id) {
          return makeDocRef(name, id);
        },
        async add(data) {
          const id = `auto_${autoIdCounter++}`;
          const ref = makeDocRef(name, id);
          await ref.set(data);
          return ref;
        },
      };
    },
    async runTransaction(fn) {
      const tx = {
        get: (ref) => ref.get(),
        set: (ref, data, opts) => ref.set(data, opts),
        update: (ref, data) => ref.update(data),
      };
      return fn(tx);
    },
  };
}

test('Phum Yeung Firebase Node.js API end-to-end contract', async () => {
  catalogCache.invalidate();
  const mockDb = createMockFirestore({
    categories: {
      specials: {
        name_km: 'មុខម្ហូបពិសេស',
        name_en: 'Chef Specials',
        icon: 'sparkles',
        products_count: 1,
        sortOrder: 1,
      },
    },
    dishes: {
      dish_1: {
        name: 'កង្កែបចំបើងពិសេស',
        name_km: 'កង្កែបចំបើងពិសេស',
        name_en: 'Special Fried Straw Frog Legs',
        description: 'ម្ហូបឆ្ងាញ់',
        price: 4.5,
        stock: 10,
        images: ['/images/foods/frog.jpg'],
        category_id: 'specials',
        featured: true,
        rating: 5.0,
        review_count: 35,
      },
    },
    promos: {
      PHUM10: {
        code: 'PHUM10',
        discount_type: 'percentage',
        rate: 10,
        minSubtotal: 0,
        active: true,
      },
      PAUSED20: {
        code: 'PAUSED20',
        discount_type: 'percentage',
        rate: 20,
        minSubtotal: 0,
        active: false,
      },
    },
  });

  const app = createApp({ dbProvider: () => mockDb });
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Health
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { ok: true, db: 'firestore' });

    // 2. Catalog
    const catRes = await fetch(`${baseUrl}/categories`);
    assert.equal(catRes.status, 200);
    const catJson = await catRes.json();
    assert.equal(catJson.data.length, 1);
    assert.equal(catJson.data[0].id, 'specials');

    const dishRes = await fetch(`${baseUrl}/dishes?category_id=specials&search=frog`);
    assert.equal(dishRes.status, 200);
    const dishJson = await dishRes.json();
    assert.equal(dishJson.data.length, 1);
    assert.equal(dishJson.data[0].price, 4.5);

    // 3. Register -> Verify OTP -> Login -> Profile Update
    const regRes = await fetch(`${baseUrl}/auth/customer/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Sok Dara',
        email: 'dara@example.com',
        password: 'password123',
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = await regRes.json();
    assert.equal(regJson.success, true);
    assert.equal(regJson.devCode.length, 6);

    const verifyRes = await fetch(`${baseUrl}/auth/customer/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'dara@example.com',
        code: regJson.devCode,
      }),
    });
    assert.equal(verifyRes.status, 200);
    const verifyJson = await verifyRes.json();
    assert.ok(verifyJson.data.token);

    const token = verifyJson.data.token;
    const customerId = verifyJson.data.id;

    const profRes = await fetch(`${baseUrl}/auth/customer/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        phone: '012 345 678',
        address: 'Phnom Penh',
      }),
    });
    assert.equal(profRes.status, 200);
    assert.equal((await profRes.json()).data.phone, '012 345 678');

    // 3b. Upload Avatar (base64 data URI) & verify phone/address preserved
    const sampleAvatar = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const avatarRes = await fetch(`${baseUrl}/auth/customer/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ avatar: sampleAvatar }),
    });
    assert.equal(avatarRes.status, 200);
    const avatarJson = await avatarRes.json();
    assert.equal(avatarJson.data.avatar, sampleAvatar);
    assert.equal(avatarJson.data.phone, '012 345 678');

    const meRes = await fetch(`${baseUrl}/auth/customer/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.data.id, customerId);
    assert.equal(meJson.data.phone, '012 345 678');

    // 3c. Reject fake/non-image base64 payload disguised as PNG
    const badAvatarRes = await fetch(`${baseUrl}/auth/customer/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        avatar: 'data:image/png;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      }),
    });
    assert.equal(badAvatarRes.status, 400);

    // 4. Promo List & Validation
    const activePromosRes = await fetch(`${baseUrl}/promos`);
    assert.equal(activePromosRes.status, 200);
    const activePromosJson = await activePromosRes.json();
    assert.deepEqual(
      activePromosJson.data.map((p) => p.code),
      ['PHUM10'],
    );

    const promoRes = await fetch(`${baseUrl}/promos/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'phum10', subtotal: 9.0 }),
    });
    assert.equal(promoRes.status, 200);
    assert.equal((await promoRes.json()).data.rate, 10);

    // 5. Bakong KHQR Generate
    const khqrRes = await fetch(`${baseUrl}/payments/bakong/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'Idempotency-Key': 'initial-checkout-0001' },
      body: JSON.stringify({
        amount: 18450,
        currency: 'KHR',
        billNumber: 'PY-ORD-123456',
      }),
    });
    assert.equal(khqrRes.status, 200);
    const khqrJson = await khqrRes.json();
    assert.ok(khqrJson.data.qr.startsWith('000201'));
    assert.equal(khqrJson.data.md5.length, 32);
    assert.ok(khqrJson.data.qrImage.startsWith('data:image/png;base64,'));

    // 6. Security checks on Create Order -> IDOR Protection -> Verified KHQR Order
    // 6a. Reject unknown dishId
    const badDishOrderRes = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': 'unknown-checkout-0001',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        items: [{ dishId: 'fake_dish', quantity: 1 }],
      }),
    });
    assert.equal(badDishOrderRes.status, 400);

    // 6b. Server ignores client-spoofed isPaid=true, price=0.01, discount=999
    const spoofedOrderRes = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': 'unpaid-checkout-0001',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        customerName: 'Sok Dara',
        phone: '012 345 678',
        address: 'Phnom Penh',
        orderType: 'delivery',
        shippingOptionId: 'standard',
        paymentMethod: 'khqr',
        isPaid: true,
        items: [{ dishId: 'dish_1', quantity: 2, price: 0.01 }],
        deliveryFee: 0,
        discount: 999,
        promoCode: 'PHUM10',
      }),
    });
    assert.equal(spoofedOrderRes.status, 201);
    const orderJson = await spoofedOrderRes.json();
    assert.equal(orderJson.data.subtotal, 9);
    assert.equal(orderJson.data.discount, 0.9);
    assert.equal(orderJson.data.total, 8.1);
    assert.equal(orderJson.data.isPaid, false);
    assert.equal(orderJson.data.status, 'pending');

    // 6c. Verified server khqr_transactions marks order paid & blocks MD5 replay
    const paidKhqrRes = await fetch(`${baseUrl}/payments/bakong/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'Idempotency-Key': 'paid-checkout-000001' },
      body: JSON.stringify({
        amount: 33210,
        currency: 'KHR',
        billNumber: 'PY-ORD-PAID',
      }),
    });
    const paidKhqr = (await paidKhqrRes.json()).data;
    await mockDb.collection('khqr_transactions').doc(paidKhqr.md5).set({ isPaid: true }, { merge: true });

    const paidOrderRes = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': 'paid-checkout-000001',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        customerName: 'Sok Dara',
        phone: '012 345 678',
        address: 'Phnom Penh',
        orderType: 'delivery',
        promoCode: 'PHUM10',
        khqr_md5: paidKhqr.md5,
        items: [{ dishId: 'dish_1', quantity: 2 }],
      }),
    });
    assert.equal(paidOrderRes.status, 201);
    const paidOrderJson = await paidOrderRes.json();
    assert.equal(paidOrderJson.data.isPaid, true);
    assert.equal(paidOrderJson.data.status, 'preparing');

    // Replay same MD5 must NOT mark a second order as paid
    const replayOrderRes = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': 'replay-checkout-0001',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        customerName: 'Sok Dara',
        phone: '012 345 678',
        address: 'Phnom Penh',
        khqr_md5: paidKhqr.md5,
        items: [{ dishId: 'dish_1', quantity: 2 }],
      }),
    });
    assert.equal(replayOrderRes.status, 403);

    const myOrdersRes = await fetch(`${baseUrl}/orders/my-orders`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(myOrdersRes.status, 200);
    assert.equal((await myOrdersRes.json()).data.length, 2);

    // 6d. IDOR protection: unauthenticated order detail blocked (403), owner allowed (200)
    const idorRes = await fetch(`${baseUrl}/orders/${orderJson.data.orderId}`);
    assert.equal(idorRes.status, 403);

    const detailRes = await fetch(`${baseUrl}/orders/${orderJson.data.orderId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(detailRes.status, 200);
    assert.equal((await detailRes.json()).data.orderId, orderJson.data.orderId);

    // 7. Login (verified), dish by ID, resend OTP, and Bakong check-md5 fallback
    const loginRes = await fetch(`${baseUrl}/auth/customer/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'dara@example.com',
        password: 'password123',
      }),
    });
    assert.equal(loginRes.status, 200);
    assert.ok((await loginRes.json()).data.token);

    const singleDishRes = await fetch(`${baseUrl}/dishes/dish_1`);
    assert.equal(singleDishRes.status, 200);
    const singleDishJson = await singleDishRes.json();
    assert.equal(singleDishJson.data.id, 'dish_1');
    // Started at 10, three orders of qty=2 each => 4 remaining
    assert.equal(singleDishJson.data.stock, 4);

    // 7b. Reject order when requested quantity exceeds remaining stock (4)
    const overStockRes = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        customerName: 'Sok Dara',
        phone: '012 345 678',
        address: 'Phnom Penh',
        items: [{ dishId: 'dish_1', quantity: 5 }],
      }),
    });
    assert.equal(overStockRes.status, 409);

    // Reject duplicate dish lines whose combined quantity exceeds remaining stock (3 + 2 > 4)
    const dupOverStockRes = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        customerName: 'Sok Dara',
        phone: '012 345 678',
        address: 'Phnom Penh',
        items: [
          { dishId: 'dish_1', quantity: 3 },
          { dishId: 'dish_1', quantity: 2 },
        ],
      }),
    });
    assert.equal(dupOverStockRes.status, 409);

    // Buy exact remaining 4 => succeeds and leaves stock=0
    const buyLastRes = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        customerName: 'Sok Dara',
        phone: '012 345 678',
        address: 'Phnom Penh',
        items: [{ dishId: 'dish_1', quantity: 4 }],
      }),
    });
    assert.equal(buyLastRes.status, 201);

    const depletedDishRes = await fetch(`${baseUrl}/dishes/dish_1`);
    assert.equal(depletedDishRes.status, 200);
    assert.equal((await depletedDishRes.json()).data.stock, 0);

    // Buying when stock === 0 must be rejected with 409
    const outOfStockRes = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        customerName: 'Sok Dara',
        phone: '012 345 678',
        address: 'Phnom Penh',
        items: [{ dishId: 'dish_1', quantity: 1 }],
      }),
    });
    assert.equal(outOfStockRes.status, 409);

    const checkMd5Res = await fetch(`${baseUrl}/payments/bakong/check-md5`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ md5: khqrJson.data.md5 }),
    });
    assert.equal(checkMd5Res.status, 200);
    assert.equal((await checkMd5Res.json()).isPaid, false);

    // 8. Unauthenticated protected route returns 401
    const unauthRes = await fetch(`${baseUrl}/orders/my-orders`);
    assert.equal(unauthRes.status, 401);

    // 9. OTP 5-attempt brute-force lockout invalidates OTP code
    const reg2Res = await fetch(`${baseUrl}/auth/customer/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Lockout',
        email: 'lockout@example.com',
        password: 'password123',
      }),
    });
    const realOtp2 = (await reg2Res.json()).devCode;
    for (let i = 0; i < 5; i++) {
      const wrongOtpRes = await fetch(`${baseUrl}/auth/customer/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'lockout@example.com', code: '000000' }),
      });
      assert.equal(wrongOtpRes.status, 400);
    }
    // Even the real OTP must now fail because attempts reached 5 and invalidated OTP
    const afterLockoutRes = await fetch(`${baseUrl}/auth/customer/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lockout@example.com', code: realOtp2 }),
    });
    assert.equal(afterLockoutRes.status, 400);
  } finally {
    server.close();
  }
});

test('GET /api/promos returns empty list when all admin promos are paused', async () => {
  const pausedDb = createMockFirestore({
    promos: {
      PHUM10: {
        code: 'PHUM10',
        discount_type: 'percentage',
        rate: 10,
        minSubtotal: 0,
        active: false,
      },
      KHMER20: {
        code: 'KHMER20',
        discount_type: 'percentage',
        rate: 20,
        minSubtotal: 5,
        active: false,
      },
    },
  });

  const app = createApp({ dbProvider: () => pausedDb });
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/promos`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.deepEqual(json.data, []);
  } finally {
    server.close();
  }
});

test('GET /api/admin/customers returns sanitized customer accounts with order totals and enforces RBAC', async () => {
  const passwordHash = await bcrypt.hash('Password123!', 4);
  const db = createMockFirestore({
    admin_users: {
      mgr_1: {
        id: 'mgr_1',
        name: 'Manager User',
        email: 'mgr@phumyeung.kh',
        role: 'manager',
        status: 'active',
        tokenVersion: 1,
        passwordHash,
      },
      staff_1: {
        id: 'staff_1',
        name: 'Staff User',
        email: 'staff@phumyeung.kh',
        role: 'staff',
        status: 'active',
        tokenVersion: 1,
        passwordHash,
      },
    },
    customers: {
      cust_1: {
        name: 'Sokha Chan',
        email: 'sokha@example.com',
        phone: '012345678',
        address: 'Phnom Penh',
        isVerified: true,
        passwordHash: 'secret_hash_must_never_leak',
        otpCode: '999999',
        createdAt: '2026-12-10T10:00:00.000Z',
      },
      cust_2: {
        name: 'Dara Kim',
        email: 'dara@example.com',
        phone: '',
        address: '',
        isVerified: false,
        passwordHash: 'secret_hash_2',
        createdAt: '2026-12-11T10:00:00.000Z',
      },
    },
    orders: {
      ord_1: {
        orderId: 'ord_1',
        customer_id: 'cust_1',
        total: 12.5,
        status: 'completed',
      },
      ord_2: {
        orderId: 'ord_2',
        customer_id: 'cust_1',
        total: 5.0,
        status: 'cancelled',
      },
    },
  });

  const app = createApp({ dbProvider: () => db });
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Unauthenticated must be rejected
    const unauthRes = await fetch(`${baseUrl}/admin/customers`);
    assert.equal(unauthRes.status, 401);

    // Helper to login and build Cookie + CSRF headers
    const loginAdmin = async (email) => {
      const loginRes = await fetch(`${baseUrl}/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Password123!' }),
      });
      assert.equal(loginRes.status, 200);
      const setCookies = loginRes.headers.getSetCookie
        ? loginRes.headers.getSetCookie()
        : [loginRes.headers.get('set-cookie')].filter(Boolean);
      const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
      const body = await loginRes.json();
      return {
        Cookie: cookieHeader,
        'X-CSRF-Token': body.data.csrfToken,
      };
    };

    // 2. Staff role must be forbidden (403)
    const staffHeaders = await loginAdmin('staff@phumyeung.kh');
    const staffRes = await fetch(`${baseUrl}/admin/customers`, { headers: staffHeaders });
    assert.equal(staffRes.status, 403);

    // 3. Manager role can list all customer accounts cleanly sanitized
    const mgrHeaders = await loginAdmin('mgr@phumyeung.kh');
    const res = await fetch(`${baseUrl}/admin/customers`, { headers: mgrHeaders });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.data.length, 2);

    // Sorted newest first: cust_2 then cust_1
    assert.equal(json.data[0].id, 'cust_2');
    assert.equal(json.data[0].isVerified, false);
    assert.equal(json.data[0].passwordHash, undefined);

    assert.equal(json.data[1].id, 'cust_1');
    assert.equal(json.data[1].email, 'sokha@example.com');
    assert.equal(json.data[1].ordersCount, 2);
    assert.equal(json.data[1].totalSpent, 12.5);
    assert.equal(json.data[1].passwordHash, undefined);
    assert.equal(json.data[1].otpCode, undefined);
  } finally {
    server.close();
  }
});
