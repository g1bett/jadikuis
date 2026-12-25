import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  getMidtransSnapUrl,
  getMidtransStatusUrl,
  getMidtransWebhookSecretKeys,
  isMidtransFailedStatus,
  isMidtransPaidStatus,
  parseMidtransGrossAmount,
  verifyMidtransSignature,
  verifyMidtransSignatureWithAnyKey,
} from '../lib/server/midtrans';
import {
  checkRateLimit,
  resetMemoryRateLimiterForTests,
} from '../lib/server/rate-limit';
import {
  generateShareCode,
  normalizeShareCode,
  SHARE_CODE_REGEX,
} from '../lib/server/share-code';
import {
  collectQuestionImagePaths,
  detectImageMimeFromMagicBytes,
  hasPdfMagicBytes,
  hasZipMagicBytes,
  isTrustedStorageImageUrl,
} from '../lib/server/storage';
import { verifySameOrigin } from '../lib/server/http';
import {
  canonicalizeEmailForCredits,
  isDisposableEmail,
} from '../lib/disposable-emails';

describe('Midtrans payment security & environment switching', () => {
  it('switches Snap & Status API URLs automatically between Sandbox and Production', () => {
    const prev = process.env.NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION;
    try {
      process.env.NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION = 'false';
      assert.equal(
        getMidtransSnapUrl(),
        'https://app.sandbox.midtrans.com/snap/v1/transactions'
      );
      assert.equal(
        getMidtransStatusUrl('JADIKUIS-123'),
        'https://api.sandbox.midtrans.com/v2/JADIKUIS-123/status'
      );

      process.env.NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION = 'true';
      assert.equal(
        getMidtransSnapUrl(),
        'https://app.midtrans.com/snap/v1/transactions'
      );
      assert.equal(
        getMidtransStatusUrl('JADIKUIS-123'),
        'https://api.midtrans.com/v2/JADIKUIS-123/status'
      );
    } finally {
      if (prev === undefined) {
        delete process.env.NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION;
      } else {
        process.env.NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION = prev;
      }
    }
  });

  it('verifies valid Midtrans SHA-512 webhook signatures and rejects tampered payloads', () => {
    const orderId = 'JADIKUIS-ABC123-1700000000';
    const statusCode = '200';
    const grossAmount = '25000.00';
    const serverKey = 'SB-Mid-server-TESTKEY';

    const validSig = crypto
      .createHash('sha512')
      .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
      .digest('hex');

    assert.equal(
      verifyMidtransSignature(orderId, statusCode, grossAmount, validSig, serverKey),
      true
    );
    assert.equal(
      verifyMidtransSignature(
        orderId,
        statusCode,
        '4000.00',
        validSig,
        serverKey
      ),
      false
    );
    assert.equal(
      verifyMidtransSignature(orderId, statusCode, grossAmount, 'deadbeef', serverKey),
      false
    );
  });

  it('supports separate MIDTRANS_SIGNATURE_SECRET_KEY alongside MIDTRANS_SERVER_KEY fallback', () => {
    const prevSig = process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
    const prevSrv = process.env.MIDTRANS_SERVER_KEY;
    try {
      process.env.MIDTRANS_SIGNATURE_SECRET_KEY = 'Mid-sig-SECRET';
      process.env.MIDTRANS_SERVER_KEY = 'Mid-server-APIKEY';

      const keys = getMidtransWebhookSecretKeys();
      assert.deepEqual(keys, ['Mid-sig-SECRET', 'Mid-server-APIKEY']);

      const orderId = 'JADIKUIS-XYZ999-1700000000';
      const statusCode = '200';
      const grossAmount = '4000.00';

      const sigWithDedicatedKey = crypto
        .createHash('sha512')
        .update(`${orderId}${statusCode}${grossAmount}Mid-sig-SECRET`)
        .digest('hex');

      const sigWithLegacyServerKey = crypto
        .createHash('sha512')
        .update(`${orderId}${statusCode}${grossAmount}Mid-server-APIKEY`)
        .digest('hex');

      assert.equal(
        verifyMidtransSignatureWithAnyKey(
          orderId,
          statusCode,
          grossAmount,
          sigWithDedicatedKey,
          keys
        ),
        true
      );
      assert.equal(
        verifyMidtransSignatureWithAnyKey(
          orderId,
          statusCode,
          grossAmount,
          sigWithLegacyServerKey,
          keys
        ),
        true
      );
      assert.equal(
        verifyMidtransSignatureWithAnyKey(
          orderId,
          statusCode,
          grossAmount,
          'deadbeef',
          keys
        ),
        false
      );
    } finally {
      if (prevSig === undefined) {
        delete process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
      } else {
        process.env.MIDTRANS_SIGNATURE_SECRET_KEY = prevSig;
      }
      if (prevSrv === undefined) {
        delete process.env.MIDTRANS_SERVER_KEY;
      } else {
        process.env.MIDTRANS_SERVER_KEY = prevSrv;
      }
    }
  });

  it('parses integer IDR gross_amount strictly', () => {
    assert.equal(parseMidtransGrossAmount('25000.00'), 25000);
    assert.equal(parseMidtransGrossAmount(4000), 4000);
    assert.equal(parseMidtransGrossAmount('40000.50'), null);
    assert.equal(parseMidtransGrossAmount('0'), null);
    assert.equal(parseMidtransGrossAmount('-100'), null);
    assert.equal(parseMidtransGrossAmount('abc'), null);
  });

  it('classifies Midtrans settlement/capture/failure statuses accurately', () => {
    assert.equal(isMidtransPaidStatus('settlement'), true);
    assert.equal(isMidtransPaidStatus('capture', 'accept'), true);
    assert.equal(isMidtransPaidStatus('capture', 'challenge'), false);
    assert.equal(isMidtransPaidStatus('capture', 'deny'), false);
    assert.equal(isMidtransPaidStatus('pending'), false);

    assert.equal(isMidtransFailedStatus('expire'), true);
    assert.equal(isMidtransFailedStatus('cancel'), true);
    assert.equal(isMidtransFailedStatus('deny'), true);
    assert.equal(isMidtransFailedStatus('settlement'), false);
  });
});

describe('Rate limiter', () => {
  beforeEach(() => {
    resetMemoryRateLimiterForTests();
  });

  it('blocks requests once the configured limit is exceeded within the window', async () => {
    const key = 'test:shared:user1';
    const r1 = await checkRateLimit(key, { limit: 2, windowMs: 60_000 });
    const r2 = await checkRateLimit(key, { limit: 2, windowMs: 60_000 });
    const r3 = await checkRateLimit(key, { limit: 2, windowMs: 60_000 });

    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 1);
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 0);
    assert.equal(r3.allowed, false);
    assert.equal(r3.remaining, 0);
    assert.ok(r3.retryAfterSeconds >= 1);
  });
});

describe('Share codes & storage cleanup helpers', () => {
  it('generates and normalizes 6-character uppercase alphanumeric share codes', () => {
    const code = generateShareCode();
    assert.match(code, SHARE_CODE_REGEX);
    assert.equal(normalizeShareCode('  a7x9k2 '), 'A7X9K2');
    assert.equal(normalizeShareCode('12345'), null);
    assert.equal(normalizeShareCode('ABC-12'), null);
  });

  it('extracts unique storage paths from question and option image URLs', () => {
    const paths = collectQuestionImagePaths([
      {
        image_url:
          'https://proj.supabase.co/storage/v1/object/public/question-images/tryouts/t1/q1.png?v=1',
        option_images: {
          A: 'https://proj.supabase.co/storage/v1/object/public/question-images/tryouts/t1/optA.png',
          B: 'https://external.example.com/ignored.png',
        },
      },
      {
        image_url:
          'https://proj.supabase.co/storage/v1/object/public/question-images/tryouts/t1/q1.png',
      },
    ]);

    assert.deepEqual(paths.sort(), [
      'tryouts/t1/optA.png',
      'tryouts/t1/q1.png',
    ]);
  });
});

describe('SSRF, CSRF, Magic Bytes, and Credit Anti-Farming defenses', () => {
  it('allows only project Supabase question-images URLs and blocks SSRF targets', () => {
    const prev = process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://myproj.supabase.co';
    try {
      assert.equal(
        isTrustedStorageImageUrl(
          'https://myproj.supabase.co/storage/v1/object/public/question-images/tryouts/123/img.png'
        ),
        true
      );
      assert.equal(
        isTrustedStorageImageUrl('http://169.254.169.254/latest/meta-data/'),
        false
      );
      assert.equal(
        isTrustedStorageImageUrl('http://127.0.0.1:3000/internal.png'),
        false
      );
      assert.equal(
        isTrustedStorageImageUrl(
          'https://otherproj.supabase.co/storage/v1/object/public/question-images/img.png'
        ),
        false
      );
      assert.equal(
        isTrustedStorageImageUrl(
          'https://myproj.supabase.co/storage/v1/object/public/question-images/../../secret'
        ),
        false
      );
    } finally {
      if (prev === undefined) {
        delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      } else {
        process.env.NEXT_PUBLIC_SUPABASE_URL = prev;
      }
    }
  });

  it('validates image, PDF, and DOCX/ZIP binary magic bytes', () => {
    const pngHeader = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
    ]);
    const jpgHeader = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const webpHeader = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
    ]);
    const svgSpoof = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
    const pdfHeader = new TextEncoder().encode('%PDF-1.7\n');
    const zipHeader = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]);

    assert.equal(detectImageMimeFromMagicBytes(pngHeader), 'image/png');
    assert.equal(detectImageMimeFromMagicBytes(jpgHeader), 'image/jpeg');
    assert.equal(detectImageMimeFromMagicBytes(webpHeader), 'image/webp');
    assert.equal(detectImageMimeFromMagicBytes(svgSpoof), null);
    assert.equal(hasPdfMagicBytes(pdfHeader), true);
    assert.equal(hasPdfMagicBytes(svgSpoof), false);
    assert.equal(hasZipMagicBytes(zipHeader), true);
    assert.equal(hasZipMagicBytes(svgSpoof), false);
  });

  it('enforces CSRF same-origin checks on mutating requests', () => {
    const allowedReq = new Request('https://jadikuis.id/api/tryout/generate', {
      method: 'POST',
      headers: {
        host: 'jadikuis.id',
        origin: 'https://jadikuis.id',
        'sec-fetch-site': 'same-origin',
      },
    });
    assert.equal(verifySameOrigin(allowedReq), null);

    const crossOriginReq = new Request('https://jadikuis.id/api/tryout/generate', {
      method: 'POST',
      headers: {
        host: 'jadikuis.id',
        origin: 'https://evil.example.com',
      },
    });
    assert.equal(verifySameOrigin(crossOriginReq)?.status, 403);

    const secFetchCrossReq = new Request('https://jadikuis.id/api/profile/avatar', {
      method: 'POST',
      headers: {
        host: 'jadikuis.id',
        'sec-fetch-site': 'cross-site',
      },
    });
    assert.equal(verifySameOrigin(secFetchCrossReq)?.status, 403);
  });

  it('blocks disposable email domains and canonicalizes +alias / Gmail dot variants', () => {
    assert.equal(isDisposableEmail('hacker@mailinator.com'), true);
    assert.equal(isDisposableEmail('sub@a.yopmail.com'), true);
    assert.equal(isDisposableEmail('siswa@gmail.com'), false);

    assert.equal(
      canonicalizeEmailForCredits('B.u.d.i+123@Gmail.com'),
      'budi@gmail.com'
    );
    assert.equal(
      canonicalizeEmailForCredits('budi+promo@googlemail.com'),
      'budi@gmail.com'
    );
    assert.equal(
      canonicalizeEmailForCredits('rina+test@kampus.ac.id'),
      'rina@kampus.ac.id'
    );
  });
});
