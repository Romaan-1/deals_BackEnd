const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const express = require('express');
const rateLimit = require('express-rate-limit');
const cors = require('cors');
const fs = require('fs');
const multer = require('multer');
const swaggerUi = require('swagger-ui-express');

const app = express();

// 1. Загальний захист API від спаму та DDoS (макс. 100 запитів на хвилину з одного IP)
const apiLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 хвилина
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        error: 'Забагато запитів з вашого IP. Спробуйте ще раз через хвилину.'
    }
});

// 2. Посилений захист від спаму на вхід, реєстрацію та відновлення пароля (макс. 15 спроб за 15 хв)
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 хвилин
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        error: 'Забагато спроб авторизації. Зачекайте 15 хвилин.'
    }
});

// Підключаємо лімітери до маршрутів
app.use('/api/', apiLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);

// Базові мідлвари
app.use(cors());
app.use(express.json());
const swaggerDocument = require('./config/swagger');
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// Створення та публічна роздача папки /uploads для збереження фото
const uploadDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}
app.use('/uploads', express.static(uploadDir));

// Налаштування Multer для завантаження файлів
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + path.extname(file.originalname));
    }
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

// 🖼️ Ендпоінт завантаження зображення
app.post('/api/upload', upload.single('image'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'Будь ласка, оберіть файл зображення' });
    }
    const imageUrl = `http://localhost:5000/uploads/${req.file.filename}`;
    res.json({ imageUrl });
});

// 🔗 Маршрути API
const promoRoutes = require('./routes/promoRoutes');
app.use('/api', promoRoutes);

// Запуск сервера
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Сервер запущено на порту ${PORT} 🚀`);
    console.log(`Swagger: http://localhost:${PORT}/api-docs 📖`);
});