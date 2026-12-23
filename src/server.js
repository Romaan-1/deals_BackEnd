const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const { describeMailer } = require('./utils/mailer');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cors = require('cors');
const multer = require('multer');
const swaggerUi = require('swagger-ui-express');

const { getSecret } = require('./utils/jwt');
const { verifyToken } = require('./middlewares/authMiddleware');

// ---------- Перевірка налаштувань до старту ----------
try {
    getSecret();
} catch (err) {
    console.error(`❌ ${err.message}`);
    console.error('   Згенерувати секрет: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"');
    process.exit(1);
}
if (!process.env.GOOGLE_CLIENT_ID) {
    console.warn('⚠️  GOOGLE_CLIENT_ID не задано — вхід через Google буде вимкнено.');
}

const app = express();
app.set('trust proxy', 1); // коректні IP для rate limit за проксі (Render, Nginx)

// ---------- Безпека ----------
app.use(
    helmet({
        contentSecurityPolicy: false, // API віддає JSON; CSP заважав би Swagger UI
        crossOriginResourcePolicy: { policy: 'cross-origin' } // щоб фронтенд міг показувати /uploads
    })
);

const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

app.use(
    cors({
        origin: (origin, cb) => {
            // Без Origin — запити з Postman/curl/Swagger на тому ж сервері
            if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
            return cb(null, false);
        },
        exposedHeaders: ['X-Total-Count']
    })
);

app.use(express.json({ limit: '100kb' }));

// ---------- Обмеження частоти запитів ----------
// За замовчуванням 100 запитів на хвилину з IP (вимога 113). Для автотестів можна підняти через RATE_LIMIT_PER_MIN.
const limitFromEnv = (name, fallback) => {
    const n = parseInt(process.env[name], 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
};

const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: limitFromEnv('RATE_LIMIT_PER_MIN', 100),
    // Події аналітики мають свій ліміт і не з'їдають ліміт користувача на звичайні запити
    skip: (req) => req.path === '/events',
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Забагато запитів з вашого IP. Спробуйте ще раз через хвилину.' }
});

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: limitFromEnv('AUTH_LIMIT_PER_15MIN', 15),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Забагато спроб авторизації. Зачекайте 15 хвилин.' }
});

const eventsLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: limitFromEnv('EVENTS_LIMIT_PER_MIN', 60),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Забагато подій аналітики' }
});

app.use('/api/', apiLimiter);
app.use('/api/events', eventsLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);
app.use('/api/auth/google', authLimiter);

// ---------- Swagger ----------
const swaggerDocument = require('./config/swagger');
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// ---------- Завантаження зображень ----------
const uploadDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}
app.use('/uploads', express.static(uploadDir, { maxAge: '7d' }));

const ALLOWED_IMAGE_TYPES = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif'
};

const upload = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => cb(null, uploadDir),
        // Ім'я файлу генерує сервер, розширення — за типом, а не з імені від клієнта
        filename: (req, file, cb) =>
            cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ALLOWED_IMAGE_TYPES[file.mimetype]}`)
    }),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (ALLOWED_IMAGE_TYPES[file.mimetype]) return cb(null, true);
        cb(new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'image'));
    }
});

// 🖼️ Лише для авторизованих користувачів
app.post('/api/upload', verifyToken, upload.single('image'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'Будь ласка, оберіть файл зображення' });
    }
    const relativeUrl = `/uploads/${req.file.filename}`;
    const publicBase = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
    // url — відносний шлях (фронтенд сам додає адресу сервера), imageUrl — повна адреса
    res.json({ url: relativeUrl, imageUrl: `${publicBase}${relativeUrl}` });
});

// ---------- Маршрути API ----------
const promoRoutes = require('./routes/promoRoutes');
app.use('/api', promoRoutes);

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

// Невідомий маршрут API
app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Маршрут не знайдено' });
});

// ---------- Єдиний обробник помилок ----------
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        const message = err.code === 'LIMIT_FILE_SIZE'
            ? 'Файл завеликий (максимум 5 МБ)'
            : 'Дозволені лише зображення JPG, PNG, WEBP або GIF';
        return res.status(400).json({ error: message });
    }
    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'Некоректний JSON у тілі запиту' });
    }
    if (err.type === 'entity.too.large') {
        return res.status(413).json({ error: 'Занадто великий запит' });
    }
    console.error('❌ Неочікувана помилка:', err);
    res.status(500).json({ error: 'Внутрішня помилка сервера' });
});

// ---------- Запуск ----------
const PORT = process.env.PORT || 5000;
if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Сервер запущено на порту ${PORT} 🚀`);
        console.log(`Swagger: http://localhost:${PORT}/api-docs 📖`);
        console.log(`Пошта: ${describeMailer()} 📧`);
    });
}

module.exports = app;