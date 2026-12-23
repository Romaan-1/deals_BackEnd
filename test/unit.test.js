// Модульні тести: чисті функції та модулі, яким не потрібні база й мережа
const { describe, test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'unit-test-secret-unit-test-secret-unit';
process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';

const slugify = require('../src/utils/slugify');
const v = require('../src/utils/validate');
const { getSecret, signToken, verifyJwt, publicUser } = require('../src/utils/jwt');
const { sendMail } = require('../src/utils/mailer');
const { passwordResetEmail } = require('../src/utils/emailTemplates');
const { verifyGoogleAccessToken } = require('../src/controllers/authController');

const realFetch = global.fetch;

describe('slugify', () => {
    test('транслітерує українську', () => {
        assert.equal(slugify('Коломия'), 'kolomyya');
        assert.equal(slugify('Щедрий Борщ'), 'shchedryy-borshch');
    });
    test('прибирає апостроф, лапки й зайві дефіси', () => {
        assert.equal(slugify("  Кав'ярня «Щастя»!  "), 'kavyarnya-shchastya');
    });
    test('порожній рядок не ламає функцію', () => assert.equal(slugify(), ''));
});

describe('validate', () => {
    test('isEmail', () => {
        assert.ok(v.isEmail('user@promohub.ua'));
        for (const bad of ['user', 'user@', 'a b@x.ua', 'user@x', null, {}]) assert.ok(!v.isEmail(bad), String(bad));
    });
    test('toId пропускає лише додатні цілі', () => {
        assert.equal(v.toId('5'), 5);
        for (const bad of ['0', '-1', '1.5', 'abc', '1; DROP TABLE users', null]) assert.equal(v.toId(bad), null, String(bad));
    });
    test('str обрізає рядок і відкидає об’єкти', () => {
        assert.equal(v.str('  текст  '), 'текст');
        assert.equal(v.str('абвгд', 3), 'абв');
        assert.equal(v.str({ $ne: 1 }), '');
    });
    test('isSafeLink і isSafeImageValue не пропускають javascript:', () => {
        assert.ok(v.isSafeLink('https://promohub.qpon/a'));
        assert.ok(!v.isSafeLink('javascript:alert(1)'));
        assert.ok(v.isSafeImageValue('/uploads/a.png'));
        assert.ok(v.isSafeImageValue('🍕'));
        assert.ok(!v.isSafeImageValue('javascript:alert(1)'));
        assert.ok(!v.isSafeImageValue('/uploads/../.env'));
    });
    test('parseDate розрізняє «не задано» і «неправильний формат»', () => {
        assert.equal(v.parseDate(''), null);
        assert.equal(v.parseDate('не дата'), undefined);
        assert.ok(v.parseDate('2026-12-31') instanceof Date);
    });
});

describe('jwt', () => {
    test('підписаний токен перевіряється', () => {
        const payload = verifyJwt(signToken({ id: 7, role: 'user', email: 'a@b.ua' }));
        assert.equal(payload.id, 7);
    });
    test('змінений токен відхиляється', () => {
        const [h, , s] = signToken({ id: 7, role: 'user', email: 'a@b.ua' }).split('.');
        const forged = Buffer.from(JSON.stringify({ id: 7, role: 'admin' })).toString('base64url');
        assert.throws(() => verifyJwt(`${h}.${forged}.${s}`));
    });
    test('без секрету або з коротким секретом — помилка', () => {
        const saved = process.env.JWT_SECRET;
        process.env.JWT_SECRET = 'short';
        assert.throws(getSecret, /JWT_SECRET/);
        process.env.JWT_SECRET = saved;
    });
    test('publicUser не віддає хеш пароля', () => {
        const user = publicUser({ id: 1, email: 'a@b.ua', full_name: 'А', role: 'user', password_hash: 'x', reset_token: 'y' });
        assert.deepEqual(Object.keys(user).sort(), ['email', 'full_name', 'id', 'role']);
    });
});

describe('пошта', () => {
    const MAIL_KEYS = ['MAIL_PROVIDER', 'BREVO_API_KEY', 'RESEND_API_KEY', 'MAIL_FROM', 'MAIL_FROM_NAME'];
    let saved;
    let calls;
    const mail = { to: 'u@x.ua', ...passwordResetEmail({ name: 'Олена <script>', resetUrl: 'http://x/reset-password/abc', ttlMinutes: 60 }) };

    beforeEach(() => {
        saved = Object.fromEntries(MAIL_KEYS.map((k) => [k, process.env[k]]));
        MAIL_KEYS.forEach((k) => delete process.env[k]);
        calls = [];
        global.fetch = async (url, opts) => {
            calls.push({ url, headers: opts.headers, body: JSON.parse(opts.body) });
            return { ok: true, status: 200, json: async () => ({ messageId: '<m1>', id: 'r1' }) };
        };
    });
    afterEach(() => {
        global.fetch = realFetch;
        MAIL_KEYS.forEach((k) => (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k])));
    });

    test('шаблон екранує ім’я і має текстову версію', () => {
        assert.ok(mail.html.includes('Олена &lt;script&gt;') && !mail.html.includes('<script>'));
        assert.ok(mail.html.includes('http://x/reset-password/abc') && mail.text.includes('http://x/reset-password/abc'));
    });
    test('Brevo: адреса, ключ і тіло запиту', async () => {
        Object.assign(process.env, { BREVO_API_KEY: 'bk', MAIL_FROM: 'noreply@x.ua' });
        const result = await sendMail(mail);
        assert.deepEqual(result, { provider: 'brevo', id: '<m1>' });
        assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
        assert.equal(calls[0].headers['api-key'], 'bk');
        assert.equal(calls[0].body.sender.email, 'noreply@x.ua');
        assert.equal(calls[0].body.to[0].email, 'u@x.ua');
    });
    test('Resend: адреса, ключ і відправник', async () => {
        Object.assign(process.env, { RESEND_API_KEY: 'rk', MAIL_FROM: 'noreply@x.ua', MAIL_FROM_NAME: 'PromoHUB' });
        await sendMail(mail);
        assert.equal(calls[0].url, 'https://api.resend.com/emails');
        assert.equal(calls[0].headers.Authorization, 'Bearer rk');
        assert.equal(calls[0].body.from, 'PromoHUB <noreply@x.ua>');
    });
    test('без ключів лист іде в консоль, а не в мережу', async (t) => {
        t.mock.method(console, 'log', () => {});
        assert.equal((await sendMail(mail)).provider, 'console');
        assert.equal(calls.length, 0);
    });
    test('Brevo без MAIL_FROM — зрозуміла помилка', async () => {
        process.env.BREVO_API_KEY = 'bk';
        await assert.rejects(sendMail(mail), /MAIL_FROM/);
    });
    test('помилка сервісу передається з кодом і текстом', async () => {
        Object.assign(process.env, { BREVO_API_KEY: 'bk', MAIL_FROM: 'noreply@x.ua' });
        global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ message: 'Key not found' }) });
        await assert.rejects(sendMail(mail), { message: 'Brevo 401: Key not found' });
    });
});

describe('вхід через Google', () => {
    const verifyWith = (info) => {
        global.fetch = async (url) => ({
            ok: Boolean(info),
            json: async () => (String(url).includes('tokeninfo') ? info : { name: 'Real Person' })
        });
        return verifyGoogleAccessToken('token');
    };
    const valid = { aud: process.env.GOOGLE_CLIENT_ID, email: 'Real@Gmail.com', email_verified: 'true' };
    afterEach(() => { global.fetch = realFetch; });

    test('приймає токен нашого застосунку', async () => {
        const profile = await verifyWith(valid);
        assert.equal(profile.email, 'real@gmail.com');
        assert.equal(profile.name, 'Real Person');
    });
    test('відхиляє токен іншого застосунку', async () => assert.equal(await verifyWith({ ...valid, aud: 'evil-app' }), null));
    test('відхиляє непідтверджений email', async () => assert.equal(await verifyWith({ ...valid, email_verified: 'false' }), null));
    test('відхиляє, коли Google відповів помилкою', async () => assert.equal(await verifyWith(null), null));
});
