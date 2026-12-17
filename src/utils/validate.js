// Невеликі перевірки вхідних даних, спільні для контролерів

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const isEmail = (value) => typeof value === 'string' && EMAIL_RE.test(value.trim());

const normalizeEmail = (value) => String(value || '').trim().toLowerCase();

// Додатне ціле число (id з URL або тіла запиту) або null
const toId = (value) => {
    const n = Number(value);
    return Number.isInteger(n) && n > 0 ? n : null;
};

// Обрізаний рядок або '' (не пропускає об'єкти/масиви)
const str = (value, maxLength = 1000) =>
    typeof value === 'string' || typeof value === 'number'
        ? String(value).trim().slice(0, maxLength)
        : '';

// URL зображення: http(s)://, /uploads/... або короткий емодзі
const isSafeImageValue = (value) => {
    if (!value) return true;
    const v = String(value).trim();
    if (/^https?:\/\//i.test(v)) return true;
    if (/^\/uploads\/[\w.-]+$/.test(v)) return true;
    return [...v].length <= 4 && !/[<>"'`]/.test(v); // емодзі-заглушка
};

const isSafeLink = (value) => !value || /^https?:\/\/[^\s]+$/i.test(String(value).trim());

// Дата (Date) або null, якщо не задана; undefined, якщо формат неправильний
const parseDate = (value) => {
    if (value === null || value === undefined || value === '') return null;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return undefined;
    return d;
};

module.exports = { isEmail, normalizeEmail, toId, str, isSafeImageValue, isSafeLink, parseDate };
