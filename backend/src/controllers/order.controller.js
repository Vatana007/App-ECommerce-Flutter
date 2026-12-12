import crypto from 'node:crypto';
import { catalogCache } from '../utils/cache.js';

const SHIPPING_FEES = {
  standard: 0,
  express: 3.0,
  pickup: 0,
};

class OrderValidationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function resolveDeliveryFee(orderType, shippingOptionId) {
  if (orderType === 'pickup' || shippingOptionId === 'pickup') {
    return SHIPPING_FEES.pickup;
  }
  if (shippingOptionId === 'express') {
    return SHIPPING_FEES.express;
  }
  return SHIPPING_FEES.standard;
}

export async function createOrder(req, res, next) {
  try {
    const db = req.app.locals.getDb();
    const body = req.body || {};
    const rawItems = Array.isArray(body.items) ? body.items : [];

    if (rawItems.length === 0 || rawItems.length > 50) {
      return res.status(400).json({
        success: false,
        message: 'សូមជ្រើសរើសមុខម្ហូបចន្លោះពី ១ ដល់ ៥០ មុខ',
      });
    }

    // Aggregate requested quantities per dishId first so duplicate lines can't bypass stock.
    const requestedQtyByDish = new Map();
    const orderedDishIds = [];

    for (const item of rawItems) {
      const dishId = String(item?.dishId || item?.productId || '').trim();
      if (!dishId) {
        return res.status(400).json({
          success: false,
          message: 'មុខម្ហូប "unknown" មិនមានក្នុងប្រព័ន្ធទេ',
        });
      }

      const qty = Number(item?.quantity);
      if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
        return res.status(400).json({
          success: false,
          message: 'ចំនួនមុខម្ហូបត្រូវជាលេខគត់ចន្លោះពី ១ ដល់ ៥០',
        });
      }

      if (!requestedQtyByDish.has(dishId)) {
        orderedDishIds.push(dishId);
      }
      requestedQtyByDish.set(dishId, (requestedQtyByDish.get(dishId) || 0) + qty);
    }

    const orderType = body.orderType === 'pickup' ? 'pickup' : 'delivery';
    const shippingOptionId = String(body.shippingOptionId || '').trim().toLowerCase();
    const deliveryFee = resolveDeliveryFee(orderType, shippingOptionId);

    // Validate promo upfront (read-only) before opening the stock/order transaction.
    let appliedPromo = null;
    if (body.promoCode) {
      const cleanCode = String(body.promoCode).trim().toUpperCase().slice(0, 32);
      const promoDoc = await db.collection('promos').doc(cleanCode).get();
      if (!promoDoc.exists) {
        return res.status(400).json({
          success: false,
          message: 'កូដបញ្ចុះតម្លៃមិនត្រឹមត្រូវទេ',
        });
      }
      const promo = promoDoc.data();
      if (promo.active === false) {
        return res.status(400).json({
          success: false,
          message: 'កូដបញ្ចុះតម្លៃនេះផុតកំណត់ហើយ',
        });
      }
      appliedPromo = { code: cleanCode, ...promo };
    }

    const nowIso = new Date().toISOString();
    const orderId = `PY-ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const resolvedCustomerId = req.user?.id || 'guest';
    const rawKhqrMd5 = body.khqr_md5 ? String(body.khqr_md5).trim() : null;
    const khqrMd5 =
      rawKhqrMd5 && /^[a-f0-9]{32}$/i.test(rawKhqrMd5) ? rawKhqrMd5 : null;

    const createdOrder = await db.runTransaction(async (tx) => {
      // 1. Read all dish docs + optional KHQR tx doc inside the transaction first.
      const dishRefs = new Map();
      const dishSnaps = new Map();
      for (const dishId of orderedDishIds) {
        const ref = db.collection('dishes').doc(dishId);
        dishRefs.set(dishId, ref);
        dishSnaps.set(dishId, await tx.get(ref));
      }

      const txRef = khqrMd5
        ? db.collection('khqr_transactions').doc(khqrMd5)
        : null;
      const txSnap = txRef ? await tx.get(txRef) : null;

      // 2. Validate existence, available stock, prices, promo, and KHQR payment.
      let computedSubtotal = 0;
      const stockUpdates = [];

      for (const dishId of orderedDishIds) {
        const snap = dishSnaps.get(dishId);
        if (!snap || !snap.exists) {
          throw new OrderValidationError(
            400,
            `មុខម្ហូប "${dishId}" មិនមានក្នុងប្រព័ន្ធទេ`,
          );
        }

        const catalogDish = snap.data();
        const dishName =
          catalogDish.name_km || catalogDish.name || catalogDish.name_en || dishId;
        const availableStock = Math.max(
          0,
          Math.round(Number(catalogDish.stock ?? 0)),
        );
        const totalRequested = requestedQtyByDish.get(dishId);

        if (availableStock <= 0) {
          throw new OrderValidationError(
            409,
            `មុខម្ហូប "${dishName}" អស់ស្តុកហើយ`,
          );
        }
        if (totalRequested > availableStock) {
          throw new OrderValidationError(
            409,
            `មុខម្ហូប "${dishName}" នៅសល់ស្តុកតែ ${availableStock} ប៉ុណ្ណោះ`,
          );
        }

        stockUpdates.push({
          ref: dishRefs.get(dishId),
          nextStock: availableStock - totalRequested,
        });
      }

      const normalizedItems = [];
      for (const item of rawItems) {
        const dishId = String(item?.dishId || item?.productId || '').trim();
        const catalogDish = dishSnaps.get(dishId).data();
        const qty = Number(item.quantity);
        const unitPrice = Number(catalogDish.price);
        computedSubtotal += unitPrice * qty;

        normalizedItems.push({
          dishId,
          name_km: catalogDish.name_km || catalogDish.name || '',
          name_en: catalogDish.name_en || '',
          price: unitPrice,
          quantity: qty,
          image: (catalogDish.images && catalogDish.images[0]) || '',
        });
      }

      let discount = 0;
      let appliedPromoCode = null;
      if (appliedPromo) {
        const minSubtotal = Number(appliedPromo.minSubtotal) || 0;
        if (computedSubtotal < minSubtotal) {
          throw new OrderValidationError(
            400,
            `ត្រូវការចំណាយយ៉ាងតិច $${minSubtotal.toFixed(2)}`,
          );
        }
        const rate = Math.max(0, Number(appliedPromo.rate) || 0);
        discount =
          appliedPromo.discount_type === 'fixed'
            ? Math.min(computedSubtotal, rate)
            : Number(((computedSubtotal * rate) / 100).toFixed(2));
        appliedPromoCode = appliedPromo.code;
      }

      const total = Number(
        Math.max(0, computedSubtotal - discount + deliveryFee).toFixed(2),
      );

      let isPaid = false;
      if (txSnap && txSnap.exists) {
        const txData = txSnap.data();
        const expectedKhr = Math.max(100, Math.round(total * 4100));
        const txAmount = Number(txData.amount) || 0;
        const amountMatches =
          txData.currency === 'USD'
            ? Math.abs(txAmount - total) <= 0.02
            : Math.abs(txAmount - expectedKhr) <= 100;

        if (txData.isPaid === true && !txData.usedForOrderId && amountMatches) {
          isPaid = true;
        }
      }

      // 3. Apply atomic writes: deduct dish stock, mark KHQR used, and save order.
      for (const update of stockUpdates) {
        tx.set(
          update.ref,
          { stock: update.nextStock, updatedAt: nowIso },
          { merge: true },
        );
      }

      if (isPaid && txRef) {
        tx.set(
          txRef,
          { usedForOrderId: orderId, usedAt: nowIso },
          { merge: true },
        );
      }

      const orderDoc = {
        orderId,
        customer_id: resolvedCustomerId,
        customerName: String(body.customerName || 'អតិថិជន').trim().slice(0, 80),
        phone: String(body.phone || '').trim().slice(0, 30),
        email: String(body.email || '').trim().slice(0, 120),
        orderType,
        shippingOptionId:
          shippingOptionId || (orderType === 'pickup' ? 'pickup' : 'standard'),
        deliveryDistrict: body.deliveryDistrict
          ? String(body.deliveryDistrict).trim().slice(0, 80)
          : null,
        address: String(body.address || '').trim().slice(0, 300),
        notes: String(body.notes || '').trim().slice(0, 300),
        paymentMethod: 'khqr',
        isPaid,
        payment_status: isPaid ? 'paid' : 'unpaid',
        status: isPaid ? 'preparing' : 'pending',
        items: normalizedItems,
        subtotal: Number(computedSubtotal.toFixed(2)),
        deliveryFee,
        discount,
        total,
        promoCode: appliedPromoCode,
        khqr_string: body.khqr_string ? String(body.khqr_string).slice(0, 1024) : null,
        khqr_md5: rawKhqrMd5,
        paid_at: isPaid ? nowIso : null,
        stockDeducted: true,
        createdAt: nowIso,
      };

      tx.set(db.collection('orders').doc(orderId), orderDoc);
      return { id: orderId, ...orderDoc };
    });

    catalogCache.invalidate('dishes');

    return res.status(201).json({
      data: createdOrder,
    });
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return res.status(err.status).json({
        success: false,
        message: err.message,
      });
    }
    return next(err);
  }
}

export async function getMyOrders(req, res, next) {
  try {
    const db = req.app.locals.getDb();
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }

    const snap = await db
      .collection('orders')
      .where('customer_id', '==', userId)
      .get();

    // Sort in Node.js to avoid requiring manual Firestore composite indexes
    const orders = snap.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }))
      .sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      );

    return res.status(200).json({ data: orders });
  } catch (err) {
    return next(err);
  }
}

export async function getOrderById(req, res, next) {
  try {
    const db = req.app.locals.getDb();
    const id = String(req.params.id || '').trim().slice(0, 64);

    let foundDoc = null;
    const doc = await db.collection('orders').doc(id).get();
    if (doc.exists) {
      foundDoc = { id: doc.id, ...doc.data() };
    } else {
      const snap = await db
        .collection('orders')
        .where('orderId', '==', id)
        .limit(1)
        .get();

      if (!snap.empty) {
        const found = snap.docs[0];
        foundDoc = { id: found.id, ...found.data() };
      }
    }

    if (!foundDoc) {
      return res.status(404).json({
        success: false,
        message: 'រកមិនឃើញការកុម្ម៉ង់នេះទេ',
      });
    }

    // Enforce ownership (IDOR protection) for customer-owned orders
    if (
      foundDoc.customer_id &&
      foundDoc.customer_id !== 'guest' &&
      req.user?.id !== foundDoc.customer_id
    ) {
      return res.status(403).json({
        success: false,
        message: 'អ្នកមិនមានសិទ្ធិមើលវិក្កយបត្រនេះទេ',
      });
    }

    return res.status(200).json({ data: foundDoc });
  } catch (err) {
    return next(err);
  }
}
