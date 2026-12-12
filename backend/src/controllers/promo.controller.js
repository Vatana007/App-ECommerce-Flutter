export async function listActivePromos(req, res, next) {
  try {
    const db = req.app.locals.getDb();
    const promoSnap = await db.collection('promos').get();

    const activePromos = promoSnap.docs
      .map((doc) => {
        const d = doc.data() || {};
        return {
          code: String(d.code || doc.id || '').trim().toUpperCase(),
          discount_type: d.discount_type === 'fixed' ? 'fixed' : 'percentage',
          rate: Number(d.rate) || 0,
          minSubtotal: Number(d.minSubtotal) || 0,
          active: d.active !== false,
          description: String(d.description || '').trim(),
        };
      })
      .filter((promo) => promo.code && promo.active)
      .map(({ active: _active, ...publicPromo }) => publicPromo);

    return res.status(200).json({ data: activePromos });
  } catch (err) {
    return next(err);
  }
}

export async function validatePromo(req, res, next) {
  try {
    const db = req.app.locals.getDb();
    const cleanCode = String(req.body?.code || '').trim().toUpperCase();
    const subtotal = Number(req.body?.subtotal) || 0;

    if (!cleanCode) {
      return res.status(400).json({
        success: false,
        message: 'សូមបញ្ចូលកូដបញ្ចុះតម្លៃ',
      });
    }

    const doc = await db.collection('promos').doc(cleanCode).get();
    if (!doc.exists) {
      return res.status(404).json({
        success: false,
        message: 'កូដបញ្ចុះតម្លៃមិនត្រឹមត្រូវទេ',
      });
    }

    const promo = doc.data();
    if (promo.active === false) {
      return res.status(400).json({
        success: false,
        message: 'កូដបញ្ចុះតម្លៃនេះផុតកំណត់ហើយ',
      });
    }

    const minSubtotal = Number(promo.minSubtotal) || 0;
    if (subtotal < minSubtotal) {
      return res.status(400).json({
        success: false,
        message: `ត្រូវការចំណាយយ៉ាងតិច $${minSubtotal.toFixed(2)}`,
      });
    }

    return res.status(200).json({
      data: {
        code: cleanCode,
        discount_type: promo.discount_type || 'percentage',
        rate: Number(promo.rate) || 0,
        minSubtotal,
      },
    });
  } catch (err) {
    return next(err);
  }
}
