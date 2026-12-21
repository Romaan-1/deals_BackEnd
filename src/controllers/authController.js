const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { signToken, publicUser } = require('../utils/jwt');
const { isEmail, normalizeEmail, str } = require('../utils/validate');
const { sendMail } = require('../utils/mailer');
const { passwordResetEmail, passwordChangedEmail } = require('../utils/emailTemplates');

// Самостійно можна зареєструватися лише як користувач або представник закладу.
// Роль admin видає тільки інший адміністратор через /admin/users/:id/role.
const SELF_SERVICE_ROLES = ['user', 'merchant'];
const MIN_PASSWORD_LENGTH = 6;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 година

const pickRole = (role) => (SELF_SERVICE_ROLES.includes(role) ? role : 'user');

// Однакова відповідь для «немає такого email» і «невірний пароль»,
// щоб не можна було перебором дізнатись, які email зареєстровані.
const INVALID_CREDENTIALS = 'Невірний email або пароль';

// 🔑 1. Вхід
const login = async (req, res) => {
    const email = normalizeEmail(req.body.email);
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!email || !password) {
        return res.status(400).json({ error: 'Заповніть email та пароль' });
    }

    try {
        const result = await db.query('SELECT * FROM users WHERE email = $1', [email]);
        const user = result.rows[0];

        const isMatch = user ? await bcrypt.compare(password, user.password_hash) : false;
        if (!isMatch) {
            return res.status(401).json({ error: INVALID_CREDENTIALS });
        }

        res.json({ token: signToken(user), user: publicUser(user) });
    } catch (error) {
        console.error('❌ Помилка входу:', error.message);
        res.status(500).json({ error: 'Помилка сервера при вході' });
    }
};

// 📝 2. Реєстрація
const register = async (req, res) => {
    const email = normalizeEmail(req.body.email);
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const fullName = str(req.body.full_name, 150);
    const role = pickRole(req.body.role);

    if (!email || !password || !fullName) {
        return res.status(400).json({ error: 'Заповніть усі обов\'язкові поля' });
    }
    if (!isEmail(email)) {
        return res.status(400).json({ error: 'Некоректний email' });
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `Пароль має містити щонайменше ${MIN_PASSWORD_LENGTH} символів` });
    }

    try {
        const existing = await db.query('SELECT id FROM users WHERE email = $1', [email]);
        if (existing.rows.length > 0) {
            return res.status(400).json({ error: 'Користувач з таким email вже існує' });
        }

        const passwordHash = await bcrypt.hash(password, 10);
        const result = await db.query(
            `INSERT INTO users (email, password_hash, full_name, role)
             VALUES ($1, $2, $3, $4)
             RETURNING id, email, full_name, role`,
            [email, passwordHash, fullName, role]
        );

        const user = result.rows[0];
        res.status(201).json({ token: signToken(user), user: publicUser(user) });
    } catch (error) {
        console.error('❌ Помилка реєстрації:', error.message);
        res.status(500).json({ error: 'Помилка сервера при реєстрації' });
    }
};

// 🔑 3. Запит на відновлення пароля (вимога 116).
// Відповідь завжди однакова — так не можна перевірити, чи зареєстрований email.
// У базі зберігається лише SHA-256 від токена: навіть якщо базу вкрадуть, посилання з листів не спрацюють.
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const RESEND_COOLDOWN_MS = 60 * 1000; // не частіше одного листа на хвилину для однієї адреси

const clientUrl = () => (process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim().replace(/\/$/, '');

const forgotPassword = async (req, res) => {
    const email = normalizeEmail(req.body.email);
    const genericMessage = 'Якщо такий акаунт існує, ми надіслали на email посилання для відновлення пароля.';

    if (!isEmail(email)) {
        return res.status(400).json({ error: 'Вкажіть коректний email' });
    }

    try {
        const userRes = await db.query(
            'SELECT id, full_name, reset_token_expires FROM users WHERE email = $1',
            [email]
        );
        const user = userRes.rows[0];
        if (!user) return res.json({ message: genericMessage });

        // Захист від засипання скриньки листами: повторний запит протягом хвилини ігноруємо
        const issuedAt = user.reset_token_expires ? new Date(user.reset_token_expires).getTime() - RESET_TOKEN_TTL_MS : 0;
        if (Date.now() - issuedAt < RESEND_COOLDOWN_MS) {
            return res.json({ message: genericMessage });
        }

        const token = crypto.randomBytes(32).toString('hex');
        const expires = new Date(Date.now() + RESET_TOKEN_TTL_MS);
        await db.query(
            'UPDATE users SET reset_token = $1, reset_token_expires = $2 WHERE id = $3',
            [hashToken(token), expires, user.id]
        );

        const resetUrl = `${clientUrl()}/reset-password/${token}`;
        const mail = passwordResetEmail({
            name: user.full_name,
            resetUrl,
            ttlMinutes: Math.round(RESET_TOKEN_TTL_MS / 60000)
        });

        // Лист надсилаємо без очікування: відповідь не повинна чекати поштовий сервіс
        // (інакше за часом відповіді можна було б здогадатися, що email існує)
        sendMail({ to: email, ...mail })
            .then(({ provider }) => provider !== 'console' && console.log(`📧 Лист для відновлення пароля надіслано (${provider})`))
            .catch((err) => console.error('❌ Не вдалося надіслати лист для відновлення пароля:', err.message));

        res.json({ message: genericMessage });
    } catch (error) {
        console.error('❌ Помилка forgotPassword:', error.message);
        res.status(500).json({ error: 'Помилка сервера при обробці запиту' });
    }
};

// 🔑 4. Новий пароль за токеном із листа
const resetPassword = async (req, res) => {
    const token = str(req.body.token, 128);
    const newPassword = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';

    if (!token || newPassword.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `Пароль має містити щонайменше ${MIN_PASSWORD_LENGTH} символів` });
    }

    try {
        const userRes = await db.query(
            'SELECT id, email, full_name FROM users WHERE reset_token = $1 AND reset_token_expires > NOW()',
            [hashToken(token)]
        );
        const user = userRes.rows[0];
        if (!user) {
            return res.status(400).json({ error: 'Посилання для відновлення застаріло або недійсне' });
        }

        const passwordHash = await bcrypt.hash(newPassword, 10);
        await db.query(
            'UPDATE users SET password_hash = $1, reset_token = NULL, reset_token_expires = NULL WHERE id = $2',
            [passwordHash, user.id]
        );

        const mail = passwordChangedEmail({
            name: user.full_name,
            loginUrl: `${clientUrl()}/login`,
            forgotUrl: `${clientUrl()}/forgot-password`
        });
        sendMail({ to: user.email, ...mail })
            .catch((err) => console.error('❌ Не вдалося надіслати сповіщення про зміну пароля:', err.message));

        res.json({ message: 'Пароль успішно змінено! Тепер ви можете увійти.' });
    } catch (error) {
        console.error('❌ Помилка resetPassword:', error.message);
        res.status(500).json({ error: 'Помилка сервера при зміні пароля' });
    }
};

// 🌐 5. Вхід через Google
// Фронтенд передає access_token, отриманий від Google. Сервер сам питає Google,
// кому належить токен, і бере email звідти. Довіряти email із тіла запиту не можна:
// інакше будь-хто увійде під чужим акаунтом.
const verifyGoogleAccessToken = async (accessToken) => {
    const infoRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    if (!infoRes.ok) return null;
    const info = await infoRes.json();

    // Токен має бути виданий саме для нашого застосунку
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId || (info.aud !== clientId && info.azp !== clientId)) return null;

    const emailVerified = info.email_verified === true || info.email_verified === 'true';
    if (!info.email || !emailVerified) return null;

    let name = '';
    try {
        const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { Authorization: `Bearer ${accessToken}` }
        });
        if (profileRes.ok) name = (await profileRes.json()).name || '';
    } catch {
        // ім'я необов'язкове
    }

    return { email: normalizeEmail(info.email), name };
};

const googleAuth = async (req, res) => {
    const accessToken = str(req.body.access_token, 4096);
    if (!accessToken) {
        return res.status(400).json({ error: 'Не передано токен Google' });
    }

    try {
        const google = await verifyGoogleAccessToken(accessToken);
        if (!google) {
            return res.status(401).json({ error: 'Google не підтвердив вхід. Спробуйте ще раз.' });
        }

        let result = await db.query('SELECT * FROM users WHERE email = $1', [google.email]);
        let user = result.rows[0];

        if (!user) {
            // Випадковий пароль: увійти за паролем можна лише після «Забули пароль?»
            const randomHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
            result = await db.query(
                `INSERT INTO users (email, password_hash, full_name, role)
                 VALUES ($1, $2, $3, $4)
                 RETURNING id, email, full_name, role`,
                [google.email, randomHash, str(google.name, 150) || 'Користувач Google', pickRole(req.body.role)]
            );
            user = result.rows[0];
        }

        res.json({ token: signToken(user), user: publicUser(user) });
    } catch (error) {
        console.error('❌ Помилка входу через Google:', error.message);
        res.status(500).json({ error: 'Помилка сервера при вході через Google' });
    }
};

module.exports = {
    login,
    register,
    forgotPassword,
    resetPassword,
    googleAuth,
    verifyGoogleAccessToken
};