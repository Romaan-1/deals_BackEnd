const fs = require('fs/promises');
const path = require('path');
const db = require('../config/db');

const UPLOAD_DIR = path.resolve(__dirname, '../../uploads');

// Шлях /uploads/<файл> → абсолютний шлях на диску (лише всередині папки uploads)
const toDiskPath = (url) => {
    if (typeof url !== 'string') return null;
    const m = url.match(/\/uploads\/([\w.-]+)$/);
    if (!m) return null;
    const file = path.join(UPLOAD_DIR, m[1]);
    return file.startsWith(UPLOAD_DIR + path.sep) ? file : null;
};

// Після видалення закладу/акції прибирає їхні завантажені фото, якщо ними більше ніхто не користується.
// Помилки лише логуються: залишений файл не страшний, а видалення даних уже відбулося.
const removeUnusedUploads = async (urls) => {
    const unique = [...new Set(urls.filter(Boolean))];
    for (const url of unique) {
        const file = toDiskPath(url);
        if (!file) continue;
        try {
            const name = `%/uploads/${path.basename(file)}`;
            const used = await db.query(
                `SELECT 1 FROM places WHERE logo_url LIKE $1
                 UNION ALL SELECT 1 FROM promotions WHERE image_url LIKE $1
                 LIMIT 1`,
                [name]
            );
            if (used.rows.length === 0) await fs.unlink(file);
        } catch (error) {
            if (error.code !== 'ENOENT') console.error('⚠️ Не вдалося видалити файл', url, error.message);
        }
    }
};

module.exports = { removeUnusedUploads };