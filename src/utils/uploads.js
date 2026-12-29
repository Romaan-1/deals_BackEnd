// Сховище завантажених фото.
//  - Є налаштування R2_* → фото зберігаються в Cloudflare R2 і не зникають після перезапуску сервера.
//  - Немає → у папці uploads на диску (зручно для розробки).
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { AwsClient } = require('aws4fetch');
const db = require('../config/db');

const UPLOAD_DIR = path.resolve(__dirname, '../../uploads');
const TIMEOUT_MS = 20000;

const EXTENSIONS = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif'
};

// ---------- Налаштування R2 ----------
const env = (name) => (process.env[name] || '').trim();
const REQUIRED = ['R2_ACCOUNT_ID', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_PUBLIC_URL'];

const missing = REQUIRED.filter((name) => !env(name));
const useR2 = missing.length === 0;

const r2 = useR2 && {
    // R2_ENDPOINT потрібен лише для сховищ з окремою юрисдикцією (наприклад, EU)
    bucketUrl: `${(env('R2_ENDPOINT') || `https://${env('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`).replace(/\/+$/, '')}/${env('R2_BUCKET')}`,
    publicUrl: env('R2_PUBLIC_URL').replace(/\/+$/, ''),
    client: new AwsClient({
        accessKeyId: env('R2_ACCESS_KEY_ID'),
        secretAccessKey: env('R2_SECRET_ACCESS_KEY'),
        service: 's3',
        region: 'auto',
        retries: 2
    })
};

const describeStorage = () => {
    if (useR2) return `Cloudflare R2, сховище «${env('R2_BUCKET')}» (${r2.publicUrl})`;
    if (missing.length < REQUIRED.length) return `папка uploads. ⚠️ R2 налаштовано не повністю, бракує: ${missing.join(', ')}`;
    return 'папка uploads на диску';
};

const r2Request = async (method, key, options = {}) => {
    const res = await r2.client.fetch(`${r2.bucketUrl}/${key}`, {
        method,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...options
    });
    if (!res.ok) {
        const code = (await res.text()).match(/<Code>(\w+)<\/Code>/)?.[1] || '';
        throw new Error(`R2 ${method} ${res.status} ${code}`.trim());
    }
};

// ---------- Збереження ----------
// Справжній тип файлу за першими байтами: назві й типу від клієнта довіряти не можна
const detectImageType = (buffer) => {
    if (buffer.length < 12) return null;
    if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
    if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (/^GIF8[79]a$/.test(buffer.toString('latin1', 0, 6))) return 'image/gif';
    if (buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
    return null;
};

// Повертає адресу фото: повну для R2 або /uploads/<файл> для диска. null - якщо це не зображення
const saveImage = async (buffer) => {
    const type = detectImageType(buffer);
    if (!type) return null;
    const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${EXTENSIONS[type]}`;

    if (useR2) {
        await r2Request('PUT', name, {
            body: buffer,
            headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, immutable' }
        });
        return `${r2.publicUrl}/${name}`;
    }
    await fs.writeFile(path.join(UPLOAD_DIR, name), buffer);
    return `/uploads/${name}`;
};

// ---------- Видалення ----------
// Чиє це фото: { name, remove } для наших завантажень або null для чужих посилань та емодзі
const findStored = (url) => {
    if (typeof url !== 'string') return null;
    if (useR2 && url.startsWith(`${r2.publicUrl}/`)) {
        const name = url.slice(r2.publicUrl.length + 1);
        return /^[\w-]+\.\w+$/.test(name) ? { name, remove: () => r2Request('DELETE', name) } : null;
    }
    const m = url.match(/\/uploads\/([\w-]+\.\w+)$/);
    return m ? { name: m[1], remove: () => fs.unlink(path.join(UPLOAD_DIR, m[1])) } : null;
};

// Після видалення закладу/акції прибирає їхні завантажені фото, якщо ними більше ніхто не користується.
// Помилки лише логуються: залишений файл не страшний, а видалення даних уже відбулося.
const removeUnusedUploads = async (urls) => {
    const unique = [...new Set(urls.filter(Boolean))];
    for (const url of unique) {
        const stored = findStored(url);
        if (!stored) continue;
        try {
            const used = await db.query(
                `SELECT 1 FROM places WHERE logo_url LIKE $1
                 UNION ALL SELECT 1 FROM promotions WHERE image_url LIKE $1
                 LIMIT 1`,
                [`%/${stored.name}`]
            );
            if (used.rows.length === 0) await stored.remove();
        } catch (error) {
            if (error.code !== 'ENOENT') console.error('⚠️ Не вдалося видалити файл', url, error.message);
        }
    }
};

module.exports = { UPLOAD_DIR, IMAGE_TYPES: Object.keys(EXTENSIONS), saveImage, removeUnusedUploads, describeStorage };