import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { customerSessionCache } from '../middleware/auth.middleware.js';
import { sendOtpEmail, sendPasswordResetOtpEmail } from '../utils/mailer.js';

const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const RESET_OTP_TTL_MS = 10 * 60 * 1000;
const RESET_OTP_COOLDOWN_MS = 60 * 1000;
const MAX_RESET_OTP_ATTEMPTS = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const GENERIC_FORGOT_MESSAGE =
  'ប្រសិនបើអ៊ីមែលនេះមានក្នុងប្រព័ន្ធ លេខកូដ ៦ ខ្ទង់ត្រូវបានផ្ញើទៅកាន់អ៊ីមែលរបស់អ្នកហើយ';
const GENERIC_RESET_INVALID_MESSAGE =
  'លេខកូដសម្ងាត់មិនត្រឹមត្រូវ ឬផុតកំណត់ហើយ';

function hashResetOtp(email, code) {
  return crypto
    .createHmac('sha256', env.jwtSecret)
    .update(`customer-password-reset:${email}:${code}`)
    .digest('hex');
}

function isStrongResetPassword(password) {
  if (typeof password !== 'string') return false;
  if (password.length < 8 || password.length > 128) return false;
  return /[A-Za-z]/.test(password) && /\d/.test(password);
}

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function timingSafeEqualsStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hasValidImageMagicBytes(mimeSubtype, base64Payload) {
  try {
    const buf = Buffer.from(base64Payload.slice(0, 32), 'base64');
    const sub = mimeSubtype.toLowerCase();
    if (sub === 'png') {
      return (
        buf.length >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47
      );
    }
    if (sub === 'jpeg' || sub === 'jpg') {
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (sub === 'webp') {
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    }
    return false;
  } catch {
    return false;
  }
}

function signToken(customer) {
  return jwt.sign(
    {
      id: customer.id,
      email: customer.email,
      role: customer.role || 'customer',
      tv: Number(customer.tokenVersion) || 1,
    },
    env.jwtSecret,
    { expiresIn: '7d' },
  );
}

function sanitizeCustomer(id, data, token = '') {
  return {
    id,
    name: data.name || 'អតិថិជន',
    email: data.email || '',
    phone: data.phone || '',
    address: data.address || '',
    avatar: data.avatar || '',
    role: data.role || 'customer',
    ...(token ? { token } : {}),
  };
}

export async function registerCustomer(req, res, next) {
  try {
    const db = req.app.locals.getDb();
    const {
      name = '',
      email = '',
      password = '',
      phone = '',
      address = '',
    } = req.body || {};

    const cleanName = String(name).trim().slice(0, 80);
    const cleanEmail = String(email).trim().toLowerCase().slice(0, 120);
    const cleanPassword = String(password).trim();
    const cleanPhone = String(phone).trim().slice(0, 30);
    const cleanAddress = String(address).trim().slice(0, 300);

    if (
      cleanName.length < 2 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) ||
      cleanPassword.length < 6 ||
      cleanPassword.length > 128
    ) {
      return res.status(400).json({
        success: false,
        message: 'សូមបំពេញឈ្មោះ អ៊ីមែល និងពាក្យសម្ងាត់ (៦–១២៨ តួអក្សរ) ឱ្យបានត្រឹមត្រូវ',
      });
    }

    const existingSnap = await db
      .collection('customers')
      .where('email', '==', cleanEmail)
      .limit(1)
      .get();

    if (!existingSnap.empty) {
      const existingDoc = existingSnap.docs[0];
      if (existingDoc.data().isVerified) {
        return res.status(409).json({
          success: false,
          message: 'អ៊ីមែលនេះត្រូវបានចុះឈ្មោះរួចហើយ',
        });
      }
    }

    const passwordHash = await bcrypt.hash(cleanPassword, 10);
    const otpCode = generateOtp();
    const now = new Date().toISOString();
    const payload = {
      name: cleanName,
      email: cleanEmail,
      passwordHash,
      phone: cleanPhone,
      address: cleanAddress,
      role: 'customer',
      isVerified: false,
      otpCode,
      otpExpiresAt: Date.now() + OTP_TTL_MS,
      otpAttempts: 0,
      updatedAt: now,
    };

    if (!existingSnap.empty) {
      await existingSnap.docs[0].ref.update(payload);
    } else {
      await db.collection('customers').add({
        ...payload,
        createdAt: now,
      });
    }

    const emailSent = await sendOtpEmail({
      to: cleanEmail,
      name: cleanName,
      code: otpCode,
    });

    if (env.nodeEnv === 'production' && !emailSent) {
      return res.status(503).json({
        success: false,
        message: 'មិនអាចផ្ញើអ៊ីមែលផ្ទៀងផ្ទាត់បានទេ សូមព្យាយាមម្តងទៀត',
      });
    }

    return res.status(201).json({
      success: true,
      emailSent,
      ...(env.nodeEnv !== 'production' && !emailSent ? { devCode: otpCode } : {}),
      message: 'លេខកូដសម្ងាត់ ៦ ខ្ទង់ត្រូវបានផ្ញើទៅកាន់អ៊ីមែលរបស់អ្នក',
    });
  } catch (err) {
    return next(err);
  }
}

export async function verifyCustomerOtp(req, res, next) {
  try {
    const db = req.app.locals.getDb();
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase().slice(0, 120);
    const cleanCode = String(req.body?.code || '').trim();

    if (!cleanEmail || !/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({
        success: false,
        message: 'សូមបញ្ចូលអ៊ីមែល និងលេខកូដផ្ទៀងផ្ទាត់ ៦ ខ្ទង់ឱ្យបានត្រឹមត្រូវ',
      });
    }

    const snap = await db
      .collection('customers')
      .where('email', '==', cleanEmail)
      .limit(1)
      .get();

    if (snap.empty) {
      return res.status(400).json({
        success: false,
        message: 'លេខកូដសម្ងាត់មិនត្រឹមត្រូវ ឬផុតកំណត់ហើយ',
      });
    }

    const doc = snap.docs[0];
    const customer = doc.data();
    const attempts = Number(customer.otpAttempts || 0);

    if (!customer.otpCode || Date.now() > Number(customer.otpExpiresAt || 0) || attempts >= MAX_OTP_ATTEMPTS) {
      return res.status(400).json({
        success: false,
        message: 'លេខកូដសម្ងាត់ផុតកំណត់ ឬសាកល្បងខុសច្រើនដងពេក សូមផ្ញើលេខកូដថ្មីម្តងទៀត',
      });
    }

    if (!timingSafeEqualsStr(customer.otpCode, cleanCode)) {
      const nextAttempts = attempts + 1;
      await doc.ref.update({
        otpAttempts: nextAttempts,
        ...(nextAttempts >= MAX_OTP_ATTEMPTS
          ? { otpCode: null, otpExpiresAt: null }
          : {}),
        updatedAt: new Date().toISOString(),
      });

      return res.status(400).json({
        success: false,
        message:
          nextAttempts >= MAX_OTP_ATTEMPTS
            ? 'អ្នកបានវាយលេខកូដខុស ៥ ដងហើយ សូមចុចផ្ញើលេខកូដថ្មីម្តងទៀត'
            : 'លេខកូដសម្ងាត់មិនត្រឹមត្រូវទេ',
      });
    }

    await doc.ref.update({
      isVerified: true,
      otpCode: null,
      otpExpiresAt: null,
      otpAttempts: 0,
      updatedAt: new Date().toISOString(),
    });

    const token = signToken({ id: doc.id, ...customer });
    return res.status(200).json({
      success: true,
      data: sanitizeCustomer(doc.id, customer, token),
    });
  } catch (err) {
    return next(err);
  }
}

export async function resendCustomerOtp(req, res, next) {
  try {
    const db = req.app.locals.getDb();
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase().slice(0, 120);
    if (!cleanEmail) {
      return res.status(400).json({
        success: false,
        message: 'សូមបញ្ចូលអ៊ីមែល',
      });
    }

    const snap = await db
      .collection('customers')
      .where('email', '==', cleanEmail)
      .limit(1)
      .get();

    // Generic success response prevents user email enumeration
    if (snap.empty) {
      return res.status(200).json({
        success: true,
        emailSent: false,
        message: 'ប្រសិនបើអ៊ីមែលនេះមានក្នុងប្រព័ន្ធ លេខកូដថ្មីត្រូវបានផ្ញើរួចហើយ',
      });
    }

    const doc = snap.docs[0];
    const customer = doc.data();
    const otpCode = generateOtp();

    await doc.ref.update({
      otpCode,
      otpExpiresAt: Date.now() + OTP_TTL_MS,
      otpAttempts: 0,
      updatedAt: new Date().toISOString(),
    });

    const emailSent = await sendOtpEmail({
      to: cleanEmail,
      name: customer.name,
      code: otpCode,
    });

    if (env.nodeEnv === 'production' && !emailSent) {
      return res.status(503).json({
        success: false,
        message: 'មិនអាចផ្ញើអ៊ីមែលថ្មីបានទេ សូមព្យាយាមម្តងទៀត',
      });
    }

    return res.status(200).json({
      success: true,
      emailSent,
      ...(env.nodeEnv !== 'production' && !emailSent ? { devCode: otpCode } : {}),
      message: 'លេខកូដថ្មីត្រូវបានផ្ញើទៅកាន់អ៊ីមែលរបស់អ្នក',
    });
  } catch (err) {
    return next(err);
  }
}

export async function loginCustomer(req, res, next) {
  try {
    const db = req.app.locals.getDb();
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase().slice(0, 120);
    const cleanPassword = String(req.body?.password || '').trim();

    if (!cleanEmail || !cleanPassword) {
      return res.status(400).json({
        success: false,
        message: 'សូមបញ្ចូលអ៊ីមែល និងពាក្យសម្ងាត់',
      });
    }

    const snap = await db
      .collection('customers')
      .where('email', '==', cleanEmail)
      .limit(1)
      .get();

    if (snap.empty) {
      return res.status(401).json({
        success: false,
        message: 'អុីមែល ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ',
      });
    }

    const doc = snap.docs[0];
    const customer = doc.data();
    const isMatch = await bcrypt.compare(cleanPassword, customer.passwordHash || '');

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'អុីមែល ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ',
      });
    }

    if (!customer.isVerified) {
      const otpCode =
        customer.otpCode && Date.now() < Number(customer.otpExpiresAt || 0)
          ? customer.otpCode
          : generateOtp();

      await doc.ref.update({
        otpCode,
        otpExpiresAt: Date.now() + OTP_TTL_MS,
        otpAttempts: 0,
      });

      const emailSent = await sendOtpEmail({
        to: cleanEmail,
        name: customer.name,
        code: otpCode,
      });

      return res.status(403).json({
        success: false,
        requireVerification: true,
        emailSent,
        ...(env.nodeEnv !== 'production' && !emailSent ? { devCode: otpCode } : {}),
        message: 'Account not verified',
      });
    }

    const token = signToken({ id: doc.id, ...customer });
    return res.status(200).json({
      success: true,
      data: sanitizeCustomer(doc.id, customer, token),
    });
  } catch (err) {
    return next(err);
  }
}

export async function getCustomerMe(req, res, next) {
  try {
    const db = req.app.locals.getDb();
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }

    const docSnap = await db.collection('customers').doc(userId).get();
    if (!docSnap.exists) {
      return res.status(404).json({ success: false, message: 'Customer not found' });
    }

    return res.status(200).json({
      success: true,
      data: sanitizeCustomer(docSnap.id, docSnap.data()),
    });
  } catch (err) {
    return next(err);
  }
}

export async function updateCustomerProfile(req, res, next) {
  try {
    const db = req.app.locals.getDb();
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }

    const docRef = db.collection('customers').doc(userId);
    const docSnap = await docRef.get();
    if (!docSnap.exists) {
      return res.status(404).json({ success: false, message: 'Customer not found' });
    }

    const body = req.body || {};
    const updates = {
      updatedAt: new Date().toISOString(),
    };

    if (body.name !== undefined) {
      const cleanName = String(body.name).trim().slice(0, 80);
      if (cleanName.length >= 2) {
        updates.name = cleanName;
      }
    }

    if (body.phone !== undefined) {
      updates.phone = String(body.phone).trim().slice(0, 30);
    }

    if (body.address !== undefined) {
      updates.address = String(body.address).trim().slice(0, 300);
    }

    if (body.avatar !== undefined) {
      const cleanAvatar = String(body.avatar).trim();
      const isEmpty = cleanAvatar === '';
      const dataMatch = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(
        cleanAvatar,
      );
      const isHttpsUrl = /^https:\/\/.+/i.test(cleanAvatar);

      const validDataImage =
        Boolean(dataMatch) && hasValidImageMagicBytes(dataMatch[1], dataMatch[2]);

      if (!isEmpty && !validDataImage && !isHttpsUrl) {
        return res.status(400).json({
          success: false,
          message: 'ទម្រង់រូបភាពមិនត្រឹមត្រូវទេ (គាំទ្រ JPG, PNG, WebP ឬ HTTPS URL)',
        });
      }
      if (cleanAvatar.length > 350000) {
        return res.status(413).json({
          success: false,
          message: 'ទំហំរូបភាពធំពេក សូមជ្រើសរូបភាពតូចជាងនេះ',
        });
      }
      updates.avatar = cleanAvatar;
    }

    await docRef.update(updates);

    const updated = { ...docSnap.data(), ...updates };
    return res.status(200).json({
      success: true,
      data: sanitizeCustomer(docSnap.id, updated),
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Initiates a hardened server-side password reset via 6-digit Gmail OTP.
 * - Never leaks whether the email exists (zero enumeration)
 * - Never leaks OTP / devCode / delivery status in HTTP response
 * - Stores only HMAC-SHA256 hash of the OTP in Firestore (never plaintext)
 * - Enforces server-side 60s resend cooldown per account
 */
export async function forgotCustomerPassword(req, res, next) {
  try {
    const rawEmail = req.body?.email;
    if (typeof rawEmail !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'សូមបញ្ចូលអ៊ីមែលឱ្យបានត្រឹមត្រូវ',
      });
    }

    const cleanEmail = rawEmail.trim().toLowerCase().slice(0, 120);
    if (!EMAIL_RE.test(cleanEmail)) {
      return res.status(400).json({
        success: false,
        message: 'សូមបញ្ចូលអ៊ីមែលឱ្យបានត្រឹមត្រូវ',
      });
    }

    const db = req.app.locals.getDb();
    const snap = await db
      .collection('customers')
      .where('email', '==', cleanEmail)
      .limit(1)
      .get();

    // Always return identical generic 200 to prevent email enumeration
    if (snap.empty) {
      return res.status(200).json({
        success: true,
        message: GENERIC_FORGOT_MESSAGE,
      });
    }

    const doc = snap.docs[0];
    const customer = doc.data();

    // Only verified accounts can reset password; still return generic 200
    if (customer.isVerified !== true) {
      return res.status(200).json({
        success: true,
        message: GENERIC_FORGOT_MESSAGE,
      });
    }

    const now = Date.now();
    const lastSentAt = Number(customer.resetOtpLastSentAt || 0);
    if (lastSentAt > 0 && now - lastSentAt < RESET_OTP_COOLDOWN_MS) {
      return res.status(200).json({
        success: true,
        message: GENERIC_FORGOT_MESSAGE,
      });
    }

    const otpCode = generateOtp();
    const resetOtpHash = hashResetOtp(cleanEmail, otpCode);

    await doc.ref.update({
      resetOtpHash,
      resetOtpExpiresAt: now + RESET_OTP_TTL_MS,
      resetOtpAttempts: 0,
      resetOtpLastSentAt: now,
      updatedAt: new Date(now).toISOString(),
    });

    const mailSender =
      typeof req.app.locals.sendPasswordResetOtpEmail === 'function'
        ? req.app.locals.sendPasswordResetOtpEmail
        : sendPasswordResetOtpEmail;

    await mailSender({
      to: cleanEmail,
      name: customer.name,
      code: otpCode,
    });

    return res.status(200).json({
      success: true,
      message: GENERIC_FORGOT_MESSAGE,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Completes password reset atomically inside a Firestore transaction:
 * - Strict type validation (anti-object/NoSQL injection)
 * - Constant-time HMAC-SHA256 verification
 * - Atomic attempt counter with automatic OTP wipe after 5 failed guesses (anti-race-condition)
 * - Strong password policy (8-128 chars, letters + numbers) with bcrypt cost 12
 * - Increments `tokenVersion` & clears session cache to instantly revoke all old JWTs
 */
export async function resetCustomerPassword(req, res, next) {
  try {
    const rawEmail = req.body?.email;
    const rawCode = req.body?.code;
    const rawNewPassword = req.body?.newPassword;

    if (
      typeof rawEmail !== 'string' ||
      typeof rawCode !== 'string' ||
      typeof rawNewPassword !== 'string'
    ) {
      return res.status(400).json({
        success: false,
        message: 'ទិន្នន័យមិនត្រឹមត្រូវទេ',
      });
    }

    const cleanEmail = rawEmail.trim().toLowerCase().slice(0, 120);
    const cleanCode = rawCode.trim();
    const cleanNewPassword = rawNewPassword.trim();

    if (!EMAIL_RE.test(cleanEmail) || !/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({
        success: false,
        message: GENERIC_RESET_INVALID_MESSAGE,
      });
    }

    if (!isStrongResetPassword(cleanNewPassword)) {
      return res.status(400).json({
        success: false,
        message: 'ពាក្យសម្ងាត់ថ្មីត្រូវមានយ៉ាងតិច ៨ តួអក្សរ និងមានទាំងអក្សរ និងលេខ',
      });
    }

    const db = req.app.locals.getDb();
    const snap = await db
      .collection('customers')
      .where('email', '==', cleanEmail)
      .limit(1)
      .get();

    if (snap.empty) {
      return res.status(400).json({
        success: false,
        message: GENERIC_RESET_INVALID_MESSAGE,
      });
    }

    const docRef = snap.docs[0].ref;
    const docId = snap.docs[0].id;
    const candidateHash = hashResetOtp(cleanEmail, cleanCode);

    // Pre-hash password outside the Firestore transaction to keep the transaction fast & atomic
    const nextPasswordHash = await bcrypt.hash(cleanNewPassword, 12);

    const outcome = await db.runTransaction(async (tx) => {
      const freshSnap = await tx.get(docRef);
      if (!freshSnap.exists) {
        return { ok: false, status: 400, message: GENERIC_RESET_INVALID_MESSAGE };
      }

      const customer = freshSnap.data();
      const now = Date.now();
      const storedHash = typeof customer.resetOtpHash === 'string' ? customer.resetOtpHash : '';
      const expiresAt = Number(customer.resetOtpExpiresAt || 0);
      const attempts = Number(customer.resetOtpAttempts || 0);

      if (customer.isVerified !== true || !storedHash || now > expiresAt) {
        if (storedHash && now > expiresAt) {
          tx.update(docRef, {
            resetOtpHash: null,
            resetOtpExpiresAt: null,
            resetOtpAttempts: 0,
            updatedAt: new Date(now).toISOString(),
          });
        }
        return { ok: false, status: 400, message: GENERIC_RESET_INVALID_MESSAGE };
      }

      if (!timingSafeEqualsStr(storedHash, candidateHash)) {
        const nextAttempts = attempts + 1;
        const exhausted = nextAttempts >= MAX_RESET_OTP_ATTEMPTS;
        tx.update(docRef, {
          resetOtpAttempts: exhausted ? 0 : nextAttempts,
          ...(exhausted
            ? {
                resetOtpHash: null,
                resetOtpExpiresAt: null,
              }
            : {}),
          updatedAt: new Date(now).toISOString(),
        });
        return {
          ok: false,
          status: exhausted ? 429 : 400,
          message: exhausted
            ? 'អ្នកបានវាយលេខកូដខុស ៥ ដងហើយ លេខកូដត្រូវបានលុបចោល សូមស្នើសុំលេខកូដថ្មីម្តងទៀត'
            : GENERIC_RESET_INVALID_MESSAGE,
        };
      }

      const nextTokenVersion = (Number(customer.tokenVersion) || 1) + 1;
      tx.update(docRef, {
        passwordHash: nextPasswordHash,
        tokenVersion: nextTokenVersion,
        passwordChangedAt: now,
        resetOtpHash: null,
        resetOtpExpiresAt: null,
        resetOtpAttempts: 0,
        resetOtpLastSentAt: null,
        updatedAt: new Date(now).toISOString(),
      });

      return { ok: true, nextTokenVersion };
    });

    if (!outcome.ok) {
      return res.status(outcome.status).json({
        success: false,
        message: outcome.message,
      });
    }

    // Immediately revoke all existing cached customer JWTs
    customerSessionCache.invalidate(`customer:${docId}`);

    return res.status(200).json({
      success: true,
      message: 'កំណត់ពាក្យសម្ងាត់ថ្មីដោយជោគជ័យ សូមចូលគណនីដោយប្រើពាក្យសម្ងាត់ថ្មី',
    });
  } catch (err) {
    return next(err);
  }
}
