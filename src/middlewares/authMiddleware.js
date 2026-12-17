const db = require('../config/db');
const { verifyJwt } = require('../utils/jwt');

const extractToken = (req) => {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');
    return scheme === 'Bearer' && token ? token : null;
};

// Роль і сам користувач беруться з БД при кожному запиті, а не лише з токена:
// якщо адмін зняв комусь права або видалив акаунт, старий токен одразу перестає діяти.
const loadUser = async (token) => {
    const payload = verifyJwt(token);
    const result = await db.query(
        'SELECT id, email, full_name, role FROM users WHERE id = $1',
        [payload.id]
    );
    return result.rows[0] || null;
};

const verifyToken = async (req, res, next) => {
    const token = extractToken(req);
    if (!token) {
        return res.status(401).json({ error: 'Потрібна авторизація. Увійдіть в акаунт.' });
    }

    try {
        const user = await loadUser(token);
        if (!user) {
            return res.status(401).json({ error: 'Акаунт не знайдено. Увійдіть знову.' });
        }
        req.user = user;
        next();
    } catch (error) {
        return res.status(401).json({ error: 'Сесія недійсна або завершилась. Увійдіть знову.' });
    }
};

// Для публічних маршрутів, яким корисно знати користувача (напр. власник бачить свій
// неперевірений заклад). Якщо токена немає або він недійсний — просто йдемо далі.
const optionalAuth = async (req, res, next) => {
    const token = extractToken(req);
    if (token) {
        try {
            req.user = (await loadUser(token)) || undefined;
        } catch {
            req.user = undefined;
        }
    }
    next();
};

const requireAdmin = (req, res, next) => {
    if (req.user && req.user.role === 'admin') return next();
    return res.status(403).json({ error: 'Потрібні права адміністратора.' });
};

const requireMerchant = (req, res, next) => {
    if (req.user && (req.user.role === 'merchant' || req.user.role === 'admin')) return next();
    return res.status(403).json({ error: 'Доступ лише для представників закладів.' });
};

module.exports = {
    verifyToken,
    optionalAuth,
    requireAdmin,
    requireMerchant
};
