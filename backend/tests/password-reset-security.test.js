import assert from 'node:assert/strict';
import test from 'node:test';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { customerSessionCache } from '../src/middleware/auth.middleware.js';
import { createMockFirestore } from './helpers/firestore.js';

env.nodeEnv = 'test';
env.smtpUser = '';
env.smtpPass = '';

test('Hardened customer forgot/reset password security suite', async () => {
  customerSessionCache.invalidate();
  const initialPasswordHash = await bcrypt.hash('OldPass123', 10);

  const mockDb = createMockFirestore({
    customers: {
      cust_verified: {
        name: 'Lihour Tester',
        email: 'lihour@example.com',
        passwordHash: initialPasswordHash,
        phone: '012345678',
        address: 'Phnom Penh',
        role: 'customer',
        isVerified: true,
        tokenVersion: 1,
      },
      cust_unverified: {
        name: 'Pending User',
        email: 'pending@example.com',
        passwordHash: initialPasswordHash,
        role: 'customer',
        isVerified: false,
        tokenVersion: 1,
      },
    },
  });

  const sentEmails = [];
  const app = createApp({ dbProvider: () => mockDb });
  app.locals.sendPasswordResetOtpEmail = async (payload) => {
    sentEmails.push(payload);
    return true;
  };

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/auth/customer`;

  try {
    // 1. Login first to obtain an active JWT (to test revocation after password reset)
    const loginRes = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lihour@example.com', password: 'OldPass123' }),
    });
    assert.equal(loginRes.status, 200);
    const oldToken = (await loginRes.json()).data.token;
    assert.ok(oldToken);

    const meBeforeRes = await fetch(`${baseUrl}/me`, {
      headers: { Authorization: `Bearer ${oldToken}` },
    });
    assert.equal(meBeforeRes.status, 200);

    // 2. Zero Email Enumeration & Zero OTP Leak across unknown, unverified, and verified emails
    const unknownRes = await fetch(`${baseUrl}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.com' }),
    });
    const unverifiedRes = await fetch(`${baseUrl}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pending@example.com' }),
    });
    const verifiedRes = await fetch(`${baseUrl}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lihour@example.com' }),
    });

    assert.equal(unknownRes.status, 200);
    assert.equal(unverifiedRes.status, 200);
    assert.equal(verifiedRes.status, 200);

    const unknownJson = await unknownRes.json();
    const unverifiedJson = await unverifiedRes.json();
    const verifiedJson = await verifiedRes.json();

    assert.deepEqual(unknownJson, unverifiedJson);
    assert.deepEqual(verifiedJson, unknownJson);
    assert.equal(verifiedJson.devCode, undefined);
    assert.equal(verifiedJson.otp, undefined);
    assert.equal(verifiedJson.emailSent, undefined);

    // Only the verified account actually received an OTP email
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, 'lihour@example.com');
    assert.match(sentEmails[0].code, /^\d{6}$/);
    const firstOtp = sentEmails[0].code;

    // 3. Verify Firestore stores ONLY HMAC hash, never plaintext OTP
    const storedAfterForgot = (await mockDb.collection('customers').doc('cust_verified').get()).data();
    assert.equal(storedAfterForgot.resetOtpCode, undefined);
    assert.match(storedAfterForgot.resetOtpHash, /^[a-f0-9]{64}$/);
    assert.ok(!storedAfterForgot.resetOtpHash.includes(firstOtp));

    // 4. 60-second resend cooldown prevents email bombing
    const spamRes = await fetch(`${baseUrl}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lihour@example.com' }),
    });
    assert.equal(spamRes.status, 200);
    assert.equal(sentEmails.length, 1);

    // 5. Reject type confusion / NoSQL object injection & weak passwords
    const typeAttackRes = await fetch(`${baseUrl}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: { $ne: null },
        code: { $gt: '' },
        newPassword: ['StrongPass123'],
      }),
    });
    assert.equal(typeAttackRes.status, 400);

    const weakPwRes = await fetch(`${baseUrl}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'lihour@example.com',
        code: firstOtp,
        newPassword: 'short',
      }),
    });
    assert.equal(weakPwRes.status, 400);

    // 6. Brute-force protection: 5 wrong guesses permanently wipe the OTP
    const wrongOtp = firstOtp === '000000' ? '111111' : '000000';
    for (let i = 1; i <= 5; i += 1) {
      const badRes = await fetch(`${baseUrl}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'lihour@example.com',
          code: wrongOtp,
          newPassword: 'NewStrongPass99',
        }),
      });
      assert.equal(badRes.status, i < 5 ? 400 : 429);
    }

    // Even the real OTP is now dead after lockout
    const deadOtpRes = await fetch(`${baseUrl}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'lihour@example.com',
        code: firstOtp,
        newPassword: 'NewStrongPass99',
      }),
    });
    assert.equal(deadOtpRes.status, 400);

    // 7. Re-issue fresh OTP (simulate cooldown elapsed) and test expiration
    await mockDb.collection('customers').doc('cust_verified').update({
      resetOtpLastSentAt: Date.now() - 120 * 1000,
    });
    const secondForgotRes = await fetch(`${baseUrl}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lihour@example.com' }),
    });
    assert.equal(secondForgotRes.status, 200);
    assert.equal(sentEmails.length, 2);
    const expiredOtp = sentEmails[1].code;

    await mockDb.collection('customers').doc('cust_verified').update({
      resetOtpExpiresAt: Date.now() - 1000,
    });
    const expiredRes = await fetch(`${baseUrl}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'lihour@example.com',
        code: expiredOtp,
        newPassword: 'NewStrongPass99',
      }),
    });
    assert.equal(expiredRes.status, 400);

    // 8. Happy path reset -> Single-use anti-replay -> Instant old JWT revocation -> New login works
    await mockDb.collection('customers').doc('cust_verified').update({
      resetOtpLastSentAt: Date.now() - 120 * 1000,
    });
    const thirdForgotRes = await fetch(`${baseUrl}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lihour@example.com' }),
    });
    assert.equal(thirdForgotRes.status, 200);
    assert.equal(sentEmails.length, 3);
    const validOtp = sentEmails[2].code;

    const resetOkRes = await fetch(`${baseUrl}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'lihour@example.com',
        code: validOtp,
        newPassword: 'NewStrongPass99',
      }),
    });
    assert.equal(resetOkRes.status, 200);
    const resetOkJson = await resetOkRes.json();
    assert.equal(resetOkJson.success, true);
    assert.equal(resetOkJson.token, undefined);

    // Replay with same OTP must fail
    const replayRes = await fetch(`${baseUrl}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'lihour@example.com',
        code: validOtp,
        newPassword: 'AnotherPass88',
      }),
    });
    assert.equal(replayRes.status, 400);

    // Old stolen JWT must be IMMEDIATELY revoked
    const meRevokedRes = await fetch(`${baseUrl}/me`, {
      headers: { Authorization: `Bearer ${oldToken}` },
    });
    assert.equal(meRevokedRes.status, 401);

    // Old password must fail
    const oldLoginRes = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lihour@example.com', password: 'OldPass123' }),
    });
    assert.equal(oldLoginRes.status, 401);

    // New password must succeed and produce a working JWT
    const newLoginRes = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lihour@example.com', password: 'NewStrongPass99' }),
    });
    assert.equal(newLoginRes.status, 200);
    const newToken = (await newLoginRes.json()).data.token;
    const meNewRes = await fetch(`${baseUrl}/me`, {
      headers: { Authorization: `Bearer ${newToken}` },
    });
    assert.equal(meNewRes.status, 200);
  } finally {
    server.close();
  }
});
