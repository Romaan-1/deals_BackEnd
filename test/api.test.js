// Інтеграційні тести API: справжній сервер і справжня PostgreSQL (база «<DB_NAME>_test»).
// Розділи йдуть по порядку й спираються на попередні: зареєстрований на початку мерчант
// далі створює заклад, адмін його перевіряє, користувач зберігає акцію і так далі.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { ROOT, resetDatabase, startServer, query } = require('./helpers/testServer');

const PORT = Number(process.env.TEST_API_PORT) || 5057;
const PASSWORD = 'Promo2026!'; // пароль тестових акаунтів із db/seed.sql

let server;
let uploadsBefore;
const uploads = () => fs.readdirSync(path.join(ROOT, 'uploads'));

before(async () => {
    fs.mkdirSync(path.join(ROOT, 'uploads'), { recursive: true });
    uploadsBefore = new Set(uploads());
    await resetDatabase();
    server = await startServer({ port: PORT });
});

after(async () => {
    await server?.stop();
    // прибираємо файли, які завантажили самі тести
    uploads().filter((f) => !uploadsBefore.has(f)).forEach((f) => fs.unlinkSync(path.join(ROOT, 'uploads', f)));
});

const call = async (method, url, { token, body, form } = {}) => {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
    }
    const res = await fetch(server.api + url, { method, headers, body: payload });
    return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
};

const login = async (email, password = PASSWORD) =>
    (await call('POST', '/auth/login', { body: { email, password } })).data.token;

// Розділ = один тест, кожна перевірка в ньому = підтест з окремим рядком у звіті
const section = (name, run) =>
    test(name, (t) => run((title, ok, details = '') =>
        t.test(title, () => assert.ok(ok, `${title}${details === '' ? '' : `\nОтримано: ${details}`}`))));

// Дані, які розділи передають один одному
let hackerToken, admin, merchant, merchant2, user;
let cats, regs, placeBody, verifiedPlace, newPlace, pizzaPromo, kavaPromo, m2;

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const imageForm = (content = png, type = 'image/png', name = 'a.png') => {
    const form = new FormData();
    form.append('image', new Blob([content], { type }), name);
    return form;
};

section('Авторизація', async (check) => {
    let r = await call('POST', '/auth/register', { body: { email: 'hacker@x.ua', password: 'secret123', full_name: 'Hacker', role: 'admin' } });
    await check('Реєстрація з role=admin дає роль user', r.status === 201 && r.data.user.role === 'user', JSON.stringify(r.data));
    hackerToken = r.data.token;

    r = await call('POST', '/auth/register', { body: { email: 'shop@x.ua', password: 'secret123', full_name: 'Shop Owner', role: 'merchant' } });
    await check('Реєстрація мерчанта працює', r.status === 201 && r.data.user.role === 'merchant');
    merchant2 = r.data.token;

    r = await call('POST', '/auth/register', { body: { email: 'bad', password: '1', full_name: 'X' } });
    await check('Некоректний email/пароль відхилено', r.status === 400);

    r = await call('POST', '/auth/login', { body: { email: 'nobody@x.ua', password: 'whatever' } });
    const r2 = await call('POST', '/auth/login', { body: { email: 'user@promohub.ua', password: 'wrong' } });
    await check('Однакова помилка для неіснуючого email і невірного пароля', r.status === 401 && r2.status === 401 && r.data.error === r2.data.error);

    r = await call('POST', '/auth/google', { body: { email: 'admin@promohub.ua', full_name: 'Fake' } });
    await check('Google-вхід без токена (лише email) відхилено', r.status === 400, JSON.stringify(r.data));

    r = await call('POST', '/auth/forgot-password', { body: { email: 'nobody@x.ua' } });
    const rf = await call('POST', '/auth/forgot-password', { body: { email: 'user@promohub.ua' } });
    await check('forgot-password не розкриває, чи існує email', r.status === 200 && rf.status === 200 && r.data.message === rf.data.message);

    admin = await login('admin@promohub.ua');
    merchant = await login('merchant@promohub.ua');
    user = await login('user@promohub.ua');
    await check('Тестові акаунти з seed входять', admin && merchant && user);

    r = await call('GET', '/admin/stats', { token: 'garbage.token.here' });
    await check('Підроблений токен -> 401', r.status === 401);
});

section('Категорії / міста', async (check) => {
    let r = await call('POST', '/categories', { body: { name: 'Спам' } });
    await check('POST /categories без токена -> 401', r.status === 401);
    r = await call('POST', '/categories', { token: user, body: { name: 'Спам' } });
    await check('POST /categories від user -> 403', r.status === 403);
    r = await call('POST', '/categories', { token: admin, body: { name: 'Аптеки', icon: '💊' } });
    await check('Адмін створює категорію (slug без Date.now)', r.status === 201 && r.data.slug === 'apteky', JSON.stringify(r.data));
    r = await call('POST', '/categories', { token: admin, body: { name: 'аптеки' } });
    await check('Дубль категорії -> 409', r.status === 409);

    r = await call('POST', '/regions', { body: { name: 'Тернопіль' } });
    await check('POST /regions без токена -> 401', r.status === 401);
    r = await call('POST', '/regions', { token: user, body: { name: '<script>alert(1)</script>' } });
    await check('Сміттєва назва міста відхилена', r.status === 400);
    r = await call('POST', '/regions', { token: user, body: { name: 'тернопіль' } });
    await check('Користувач додає місто, назва з великої літери', r.status === 201 && r.data.name === 'Тернопіль' && r.data.slug === 'ternopil', JSON.stringify(r.data));
    r = await call('POST', '/regions', { token: user, body: { name: 'Тернопіль' } });
    await check('Повторне місто повертає існуюче', r.status === 200 && r.data.slug === 'ternopil');
    r = await call('POST', '/regions', { token: user, body: { name: 'коломия' } });
    await check('Місто з seed.sql не дублюється, хоча slug там інший', r.status === 200 && r.data.slug === 'kolomyia', JSON.stringify(r.data));
});

section('Каталог', async (check) => {
    let r = await call('GET', '/promotions');
    const titles = r.data.map((p) => p.title);
    await check('Каталог не показує акції неперевіреного закладу', r.status === 200 && titles.length === 16 && !titles.includes('Фрукти за суперціною'), titles.join(' | '));
});

section('Одна акція за посиланням «Поділитися»', async (check) => {
    const list = (await call('GET', '/promotions')).data;
    const id = list[0].id;
    let r = await call('GET', `/promotions/${id}`);
    await check('Гість отримує акцію із закладом і містом', r.status === 200 && r.data.id === id && r.data.place_name === list[0].place_name && r.data.region_name && r.data.is_expired === false, JSON.stringify(r.data));
    await check('Службові поля модерації не віддаються', !('hidden_reason' in r.data) && !('is_hidden' in r.data));

    const hidden = (await query("SELECT id FROM promotions WHERE title = 'Фрукти за суперціною'"))[0].id;
    r = await call('GET', `/promotions/${hidden}`);
    await check('Акція неперевіреного закладу → 404', r.status === 404, r.status);

    const before = (await query('SELECT end_date FROM promotions WHERE id = $1', [id]))[0].end_date;
    await query("UPDATE promotions SET end_date = NOW() - INTERVAL '1 hour' WHERE id = $1", [id]);
    r = await call('GET', `/promotions/${id}`);
    await check('Завершена акція відкривається з is_expired = true', r.status === 200 && r.data.is_expired === true, r.status);
    await query('UPDATE promotions SET end_date = $2, is_hidden = TRUE WHERE id = $1', [id, before]);
    r = await call('GET', `/promotions/${id}`);
    await check('Прихована адміністратором → 404', r.status === 404, r.status);
    await query('UPDATE promotions SET is_hidden = FALSE WHERE id = $1', [id]);

    const bad = await Promise.all(['999999', 'abc', '0', '1;DROP'].map((v) => call('GET', `/promotions/${encodeURIComponent(v)}`)));
    await check('Неіснуючий або некоректний id → 404', bad.every((x) => x.status === 404), bad.map((x) => x.status).join(','));
    r = await call('GET', '/promotions/my');
    await check('/promotions/my, як і раніше, лише для бізнесу', r.status === 401, r.status);
});

section('Пагінація, сортування, фільтри (вимоги 102, 122)', async (check) => {
    let r = await call('GET', '/promotions?limit=5&offset=0');
    const total = Number(r.headers.get('x-total-count'));
    await check('limit=5 → 5 акцій і X-Total-Count = 16', r.data.length === 5 && total === 16, `${r.data.length} / ${total}`);
    const page2 = await call('GET', '/promotions?limit=5&offset=5');
    await check('offset=5 → наступні 5 без повторів', page2.data.length === 5 && !page2.data.some((p) => r.data.some((q) => q.id === p.id)));
    r = await call('GET', '/promotions?limit=5&offset=15');
    await check('Остання сторінка: 1 акція', r.data.length === 1, r.data.length);
    r = await call('GET', '/promotions?sort=discount');
    await check('sort=discount → першою -60%', r.data[0].discount_value === '-60%', r.data[0].discount_value);
    r = await call('GET', '/promotions?min_discount=50');
    await check('min_discount=50 → лише ≥50%', r.data.length === 3 && r.data.every((p) => parseInt(p.discount_value.replace(/\D/g, ''), 10) >= 50), r.data.map((p) => p.discount_value).join(','));
    r = await call('GET', '/promotions?ending_within_hours=24');
    await check('ending_within_hours=24 → лише ті, що закінчуються за добу', r.data.length >= 1 && r.data.every((p) => new Date(p.end_date) - Date.now() <= 864e5), r.data.length);
    r = await call('GET', '/promotions?sort=ending_soon');
    const ends = r.data.filter((p) => p.end_date).map((p) => new Date(p.end_date).getTime());
    await check('sort=ending_soon → за зростанням дати', ends.every((t, i) => i === 0 || t >= ends[i - 1]));
    r = await call('GET', '/promotions?sort=DROP TABLE&limit=abc');
    await check('Невідоме сортування/ліміт ігнорується', r.status === 200 && r.data.length === 16);

    r = await call('GET', '/places/popular');
    const kava = r.data.find((p) => p.slug === 'kava-na-teatralnii');
    await check('Популярні: active_promos_count, reviews_count, category_name, rating=null', kava && kava.active_promos_count === 3 && kava.reviews_count === 0 && kava.category_name && kava.rating === null, JSON.stringify(kava));
    await check('Популярні: лише перевірені заклади', r.data.every((p) => p.is_verified));

    cats = (await call('GET', '/categories')).data;
    regs = (await call('GET', '/regions')).data;
    const myPlaces = (await call('GET', '/places/my', { token: merchant })).data;
    const pendingPlace = myPlaces.find((p) => !p.is_verified);
    verifiedPlace = myPlaces.find((p) => p.is_verified);

    r = await call('GET', `/places/${pendingPlace.id}`);
    await check('Неперевірений заклад прихований від гостя (404)', r.status === 404);
    r = await call('GET', `/places/${pendingPlace.id}`, { token: merchant });
    await check('…але видимий власнику', r.status === 200);
    r = await call('GET', `/places/${pendingPlace.id}`, { token: admin });
    await check('…і адміну', r.status === 200);
});

section('Заклади', async (check) => {
    let r;
    placeBody = { name: 'Піца Хаус', address: 'вул. Шевченка, 1', category_id: cats[0].id, region_id: regs[0].id, logo_url: '🍕', working_hours: '10–22', phone: '+380 50 123 45 67' };
    r = await call('POST', '/places', { token: merchant2, body: placeBody });
    await check('Новий заклад іде на модерацію (is_verified=false)', r.status === 201 && r.data.is_verified === false, JSON.stringify(r.data));
    newPlace = r.data;

    r = await call('POST', '/places', { token: user, body: placeBody });
    await check('Звичайний user не може створити заклад', r.status === 403);

    r = await call('POST', '/places', { token: merchant2, body: { ...placeBody, logo_url: 'javascript:alert(1)' } });
    await check('Небезпечний logo_url відхилено', r.status === 400);

    r = await call('PUT', `/places/${newPlace.id}`, { token: merchant2, body: { ...placeBody, name: 'Піца Хаус 2' } });
    await check('PUT /places/:id працює для власника (раніше 404)', r.status === 200 && r.data.name === 'Піца Хаус 2');
    r = await call('PUT', `/places/${newPlace.id}`, { token: merchant, body: { ...placeBody, name: 'Вкрадено' } });
    await check('Чужий мерчант не може редагувати заклад', r.status === 403);
    r = await call('PUT', `/places/${newPlace.id}`, { token: admin, body: { ...placeBody, name: 'Піца Хаус' } });
    await check('Адмін може редагувати будь-який заклад', r.status === 200);
});

section('Акції', async (check) => {
    let r;
    const future = new Date(Date.now() + 3 * 864e5).toISOString();
    r = await call('POST', '/promotions', { token: merchant, body: { place_id: newPlace.id, title: 'Чужа акція', discount_value: '-99%' } });
    await check('Не можна створити акцію в чужому закладі', r.status === 403);

    r = await call('POST', '/promotions', { token: merchant2, body: { place_id: newPlace.id, title: 'Кальцоне -20%', discount_value: '-20%', end_date: future, link_url: 'javascript:alert(1)' } });
    await check('Небезпечне посилання акції відхилено', r.status === 400);

    r = await call('POST', '/promotions', { token: merchant2, body: { place_id: newPlace.id, title: 'Кальцоне -20%', discount_value: '-20%', end_date: new Date(Date.now() - 1000).toISOString() } });
    await check('Дата завершення в минулому відхилена', r.status === 400);

    r = await call('POST', '/promotions', { token: merchant2, body: { place_id: newPlace.id, title: 'Кальцоне -20%', discount_value: '-20%', end_date: future, image_url: '🍕' } });
    await check('Акцію у своєму (неперевіреному) закладі створено з поясненням', r.status === 201 && r.data.message, JSON.stringify(r.data));
    pizzaPromo = r.data;

    r = await call('GET', '/promotions/my', { token: merchant2 });
    await check('GET /promotions/my показує акцію неперевіреного закладу власнику', r.status === 200 && r.data.length === 1 && r.data[0].id === pizzaPromo.id);
    r = await call('GET', '/promotions?search=Кальцоне');
    await check('…але її немає в публічному каталозі', r.data.length === 0);

    const merchantPromos = (await call('GET', '/promotions/my', { token: merchant })).data;
    kavaPromo = merchantPromos.find((p) => p.place_id === verifiedPlace.id);

    r = await call('PUT', `/promotions/${kavaPromo.id}`, { token: merchant2, body: { ...kavaPromo, title: 'Зламано' } });
    await check('Чужий мерчант НЕ може редагувати акцію (раніше міг)', r.status === 403);
    r = await call('DELETE', `/promotions/${kavaPromo.id}`, { token: merchant2 });
    await check('Чужий мерчант НЕ може видалити акцію (раніше міг)', r.status === 403);
    r = await call('PUT', `/promotions/${pizzaPromo.id}`, { token: merchant2, body: { ...pizzaPromo, place_id: verifiedPlace.id } });
    await check('Не можна перенести свою акцію в чужий заклад', r.status === 403);
    r = await call('PUT', `/promotions/${kavaPromo.id}`, { token: merchant, body: { ...kavaPromo, title: 'Оновлена назва', is_active: undefined } });
    await check('Власник редагує свою акцію', r.status === 200 && r.data.title === 'Оновлена назва' && r.data.is_active === true);
});

section('Модерація', async (check) => {
    let r = await call('GET', '/admin/places/pending', { token: admin });
    await check('Адмін бачить заклади на модерації з email власника', r.status === 200 && r.data.length === 2 && r.data.every((p) => p.merchant_email));
});

section('Відхилення закладу (вимога 114)', async (check) => {
    let r = await call('PUT', `/admin/places/${newPlace.id}/reject`, { token: user, body: { reason: 'Тест' } });
    await check('Звичайний користувач не може відхилити заклад', r.status === 403);
    r = await call('PUT', `/admin/places/${newPlace.id}/reject`, { token: admin, body: { reason: ' ' } });
    await check('Відхилення без причини → 400', r.status === 400);
    r = await call('PUT', `/admin/places/${newPlace.id}/reject`, { token: admin, body: { reason: 'Додайте реальну адресу та телефон' } });
    await check('Адмін відхиляє заклад з причиною', r.status === 200 && r.data.place.rejection_reason === 'Додайте реальну адресу та телефон' && r.data.place.is_verified === false);
    r = await call('GET', '/admin/places/pending', { token: admin });
    await check('Відхилений заклад зник з черги модерації', !r.data.some((p) => p.id === newPlace.id));
    r = await call('GET', '/admin/places/rejected', { token: admin });
    await check('…і є у списку відхилених', r.data.some((p) => p.id === newPlace.id && p.merchant_email));
    r = await call('GET', '/admin/stats', { token: admin });
    await check('Статистика: places.rejected = 1', r.data.places.rejected === 1 && r.data.places.pending === 1, JSON.stringify(r.data.places));
    r = await call('GET', '/places/my', { token: merchant2 });
    await check('Мерчант бачить причину відхилення в кабінеті', r.data[0].rejection_reason === 'Додайте реальну адресу та телефон');
    r = await call('PUT', `/places/${newPlace.id}`, { token: merchant2, body: { ...r.data[0], phone: '+380 67 111 22 33' } });
    await check('Після редагування заклад повертається на модерацію', r.status === 200 && r.data.rejection_reason === null && r.data.is_verified === false, JSON.stringify(r.data).slice(0, 200));
    r = await call('GET', '/admin/places/pending', { token: admin });
    await check('…і знову в черзі', r.data.some((p) => p.id === newPlace.id));

    r = await call('PUT', `/admin/places/${newPlace.id}/approve`, { token: admin, body: { is_verified: 'yes' } });
    await check('approve приймає лише boolean', r.status === 400);
    r = await call('PUT', `/admin/places/${newPlace.id}/approve`, { token: admin, body: { is_verified: true } });
    await check('Адмін схвалює заклад', r.status === 200 && r.data.place.is_verified === true);
    r = await call('GET', '/promotions?search=Кальцоне');
    await check('Після схвалення акція з\'явилась у каталозі', r.data.length === 1);
});

section('Приховування акцій (вимога 114)', async (check) => {
    let r = await call('PUT', `/admin/promotions/${pizzaPromo.id}/visibility`, { token: merchant2, body: { is_hidden: true } });
    await check('Мерчант не може приховувати акції', r.status === 403);
    r = await call('PUT', `/admin/promotions/${pizzaPromo.id}/visibility`, { token: admin, body: { is_hidden: 'так' } });
    await check('visibility приймає лише boolean', r.status === 400);
    await call('POST', '/favorites', { token: user, body: { promotion_id: pizzaPromo.id } });
    r = await call('PUT', `/admin/promotions/${pizzaPromo.id}/visibility`, { token: admin, body: { is_hidden: true, reason: 'Неправдива знижка' } });
    await check('Адмін приховує акцію з причиною', r.status === 200 && r.data.promotion.is_hidden === true && r.data.promotion.hidden_reason === 'Неправдива знижка');
    r = await call('GET', '/promotions?search=Кальцоне');
    await check('Прихована акція зникла з каталогу', r.data.length === 0);
    r = await call('GET', `/places/${newPlace.id}`);
    await check('…і зі сторінки закладу', !r.data.promotions.some((p) => p.id === pizzaPromo.id));
    r = await call('GET', '/favorites', { token: user });
    const favHidden = r.data.find((p) => p.promotion_id === pizzaPromo.id);
    await check('В обраному вона стала «завершеною», причина не розкривається', favHidden && favHidden.is_expired === true && !('hidden_reason' in favHidden));
    r = await call('POST', '/favorites', { token: admin, body: { promotion_id: pizzaPromo.id } });
    await check('Приховану акцію не можна додати в обране', r.status === 404);
    r = await call('GET', '/promotions/my', { token: merchant2 });
    const mine = r.data.find((p) => p.id === pizzaPromo.id);
    await check('Мерчант бачить свою акцію прихованою з причиною', mine && mine.is_hidden === true && mine.hidden_reason === 'Неправдива знижка');
    r = await call('PUT', `/promotions/${pizzaPromo.id}`, { token: merchant2, body: { ...mine, title: 'Кальцоне -20% (виправлено)' } });
    await check('Редагування мерчантом не знімає приховування', r.status === 200 && r.data.is_hidden === true);
    r = await call('GET', '/admin/stats', { token: admin });
    await check('Статистика: promotions.hidden = 1', r.data.promotions.hidden === 1);
    r = await call('PUT', `/admin/promotions/${pizzaPromo.id}/visibility`, { token: admin, body: { is_hidden: false } });
    await check('Адмін знову показує акцію (причина очищається)', r.status === 200 && r.data.promotion.is_hidden === false && r.data.promotion.hidden_reason === null);
    r = await call('GET', '/promotions?search=Кальцоне');
    await check('Акція повернулась у каталог', r.data.length === 1);
    await call('DELETE', `/favorites/${pizzaPromo.id}`, { token: user });

    r = await call('GET', '/admin/promotions', { token: admin });
    await check('GET /admin/promotions повертає всі акції з is_live', r.status === 200 && r.data.length >= 5 && 'is_live' in r.data[0]);
    r = await call('GET', '/admin/promotions', { token: merchant });
    await check('…і закритий для мерчанта', r.status === 403);
});

section('Відгуки / рейтинг', async (check) => {
    let r = await call('POST', `/places/${verifiedPlace.id}/reviews`, { token: merchant, body: { rating: 5 } });
    await check('Власник не може оцінити свій заклад', r.status === 403);
    r = await call('POST', `/places/${verifiedPlace.id}/reviews`, { token: user, body: { rating: 4, comment: 'Смачно' } });
    await check('Відгук оновлює рейтинг', r.status === 200 && r.data.newRating === 4);
    const reviews = (await call('GET', `/places/${verifiedPlace.id}/reviews`)).data;
    r = await call('DELETE', `/reviews/${reviews[0].id}`, { token: hackerToken });
    await check('Не можна видалити чужий відгук', r.status === 403);
    r = await call('DELETE', `/reviews/${reviews[0].id}`, { token: user });
    await check('Після видалення останнього відгуку рейтинг = null (не 4.5)', r.status === 200 && r.data.newRating === null, JSON.stringify(r.data));
});

section('Обране', async (check) => {
    let r = await call('POST', '/favorites', { token: user, body: { promotion_id: kavaPromo.id } });
    await check('Додати в обране', r.status === 201);
    r = await call('POST', '/favorites', { token: user, body: { promotion_id: kavaPromo.id } });
    await check('Повторне додавання — без помилки', r.status === 200);
    r = await call('GET', '/favorites', { token: user });
    await check('Обране містить image_url, place_id і is_expired', r.status === 200 && r.data[0].image_url !== undefined && r.data[0].place_id && r.data[0].is_expired === false);
});

section('Ролі', async (check) => {
    let r;
    const users = (await call('GET', '/admin/users', { token: admin })).data;
    const me = users.find((u) => u.email === 'admin@promohub.ua');
    r = await call('PUT', `/admin/users/${me.id}/role`, { token: admin, body: { role: 'user' } });
    await check('Адмін не може зняти права сам із себе', r.status === 400);
    m2 = users.find((u) => u.email === 'shop@x.ua');
    r = await call('PUT', `/admin/users/${m2.id}/role`, { token: admin, body: { role: 'user' } });
    await check('Адмін понижує мерчанта', r.status === 200);
    r = await call('POST', '/promotions', { token: merchant2, body: { place_id: newPlace.id, title: 'Після пониження', discount_value: '-5%' } });
    await check('Старий токен пониженого мерчанта одразу втрачає права', r.status === 403);
});

section('Завантаження фото', async (check) => {
    let r;
    r = await call('POST', '/upload', { form: imageForm() });
    await check('Upload без токена -> 401', r.status === 401);
    r = await call('POST', '/upload', { token: user, form: imageForm() });
    await check('Upload повертає url (/uploads/...) для фронтенду', r.status === 200 && /^\/uploads\/[\w-]+\.png$/.test(r.data.url) && r.data.imageUrl.endsWith(r.data.url), JSON.stringify(r.data));
    const img = await fetch(server.url + r.data.url);
    await check('Завантажений файл віддається', img.status === 200);
    r = await call('POST', '/upload', { token: user, form: imageForm('<?php echo 1; ?>', 'application/x-php', 'shell.php') });
    await check('Не-зображення відхилено', r.status === 400, JSON.stringify(r.data));
    r = await call('POST', '/upload', { token: user, form: imageForm('<html><script>alert(1)</script></html>', 'image/png', 'fake.png') });
    await check('HTML під виглядом PNG відхилено', r.status === 400, JSON.stringify(r.data));
});

// Замість справжнього Cloudflare R2 - маленький сервер, який запам'ятовує запити
section('Фото в Cloudflare R2', async (check) => {
    const files = new Map();
    let broken = false;
    const storage = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
            if (broken) return res.writeHead(403).end('<Error><Code>AccessDenied</Code></Error>');
            if (req.method === 'PUT') files.set(req.url, { type: req.headers['content-type'], auth: req.headers.authorization, body: Buffer.concat(chunks) });
            if (req.method === 'DELETE') files.delete(req.url);
            res.writeHead(req.method === 'DELETE' ? 204 : 200).end();
        });
    });
    await new Promise((resolve) => storage.listen(0, '127.0.0.1', resolve));
    const PUBLIC = 'https://img.example.test';
    const r2Server = await startServer({
        port: PORT + 10,
        env: {
            R2_ACCOUNT_ID: 'acc', R2_BUCKET: 'promo-test', R2_ACCESS_KEY_ID: 'key', R2_SECRET_ACCESS_KEY: 'secret',
            R2_PUBLIC_URL: `${PUBLIC}/`, R2_ENDPOINT: `http://127.0.0.1:${storage.address().port}`
        }
    });
    const send = async (method, url, body) => {
        const form = body instanceof FormData;
        const res = await fetch(r2Server.api + url, {
            method,
            headers: { Authorization: `Bearer ${merchant}`, ...(form ? {} : { 'Content-Type': 'application/json' }) },
            body: form ? body : body && JSON.stringify(body)
        });
        return { status: res.status, data: await res.json().catch(() => null) };
    };

    try {
        await check('Під час запуску видно, що фото йдуть у R2', r2Server.output().includes('Cloudflare R2') && !r2Server.output().includes('secret'));
        const before = uploads().length;
        let r = await send('POST', '/upload', imageForm());
        const url = r.data.url;
        const key = `/promo-test/${String(url).split('/').pop()}`;
        await check('Повертається публічна адреса фото', r.status === 200 && url.startsWith(`${PUBLIC}/`) && r.data.imageUrl === url, JSON.stringify(r.data));
        await check('Файл записано у сховище з правильним типом і підписом', files.get(key)?.type === 'image/png' && files.get(key).body.equals(Buffer.from(png)) && /^AWS4-HMAC-SHA256 /.test(files.get(key).auth), [...files.keys()].join());
        await check('На диск сервера нічого не пишеться', uploads().length === before);

        const placeId = (await query("SELECT p.id FROM places p JOIN users u ON u.id = p.merchant_id WHERE u.email = 'merchant@promohub.ua' AND p.is_verified ORDER BY p.id LIMIT 1"))[0].id;
        const promo = { place_id: placeId, title: 'Акція з фото', discount_value: '-5%', image_url: url };
        const first = (await send('POST', '/promotions', promo)).data;
        const second = (await send('POST', '/promotions', promo)).data;
        await check('Акції з фото створено', first.id && second.id && first.image_url === url, JSON.stringify(first));
        await send('DELETE', `/promotions/${first.id}`);
        await check('Фото лишається, поки ним користується інша акція', files.has(key));
        await send('DELETE', `/promotions/${second.id}`);
        await check('Після видалення останньої акції фото прибрано з R2', !files.has(key));

        broken = true;
        r = await send('POST', '/upload', imageForm());
        await check('Сховище недоступне → 502 зі зрозумілим текстом', r.status === 502 && /Сховище фото/.test(r.data.error), JSON.stringify(r));
    } finally {
        await r2Server.stop();
        storage.close();
    }
});

section('Аналітика (вимога 121)', async (check) => {
    let r;
    await call('PUT', `/admin/users/${m2.id}/role`, { token: admin, body: { role: 'merchant' } }); // повертаємо роль після тесту пониження
    const ev = (body, token) => call('POST', '/events', { token, body });
    r = await ev({ events: [{ type: 'view', promotion_id: pizzaPromo.id }] });
    await check('Подія без visitor_id від гостя → 400', r.status === 400);
    r = await ev({ visitor_id: 'test-visitor-0001', events: [{ type: 'view', promotion_id: pizzaPromo.id }] });
    await check('Перегляд від гостя записано', r.status === 202 && r.data.accepted === 1, JSON.stringify(r.data));
    r = await ev({ visitor_id: 'test-visitor-0001', events: [{ type: 'view', promotion_id: pizzaPromo.id }] });
    await check('Повторний перегляд того самого відвідувача не рахується', r.data.accepted === 0);
    r = await ev({
        visitor_id: 'test-visitor-0002', events: [
            { type: 'view', promotion_id: pizzaPromo.id },
            { type: 'click', promotion_id: pizzaPromo.id },
            { type: 'click', promotion_id: pizzaPromo.id },
            { type: 'favorite', promotion_id: pizzaPromo.id },
            { type: 'view', promotion_id: 999999 },
            { type: 'place_view', place_id: newPlace.id }
        ]
    });
    await check('Пачка: view + 1 click + place_view; дубль кліку, favorite від клієнта й неіснуюча акція відкинуті', r.data.accepted === 3, JSON.stringify(r.data));
    r = await ev({ events: [{ type: 'view', promotion_id: pizzaPromo.id }] }, merchant2);
    await check('Перегляди власника закладу не рахуються', r.status === 202 && r.data.accepted === 0);
    r = await ev({ visitor_id: 'x', events: [{ type: 'view', promotion_id: pizzaPromo.id }] });
    await check('Некоректний visitor_id → 400', r.status === 400);
    r = await call('POST', '/favorites', { token: user, body: { promotion_id: pizzaPromo.id } });
    await check('Додавання в обране записує подію favorite', r.status === 201);

    r = await call('GET', '/merchant/analytics?days=7', { token: merchant2 });
    const t = r.data.totals;
    await check('Аналітика: 2 перегляди, 1 клік, 1 збереження, 1 відкриття сторінки', t.views === 2 && t.clicks === 1 && t.favorites === 1 && t.place_views === 1, JSON.stringify(t));
    await check('Аналітика: конверсія 50% і 2 унікальні відвідувачі', t.ctr === 50 && t.visitors === 2, JSON.stringify(t));
    await check('Аналітика: 7 днів, сьогодні в кінці', r.data.daily.length === 7 && r.data.daily[6].views === 2 && r.data.daily[6].date === r.data.to);
    await check('Аналітика: акція в топі зі статистикою', r.data.top.some((p) => p.id === pizzaPromo.id && p.views === 2 && p.clicks === 1));
    await check('Аналітика: лише свої заклади', r.data.places.length === 1 && r.data.places[0].id === newPlace.id);
    r = await call('GET', '/merchant/analytics?days=30', { token: merchant2 });
    await check('Аналітика за 30 днів → 30 точок', r.data.days === 30 && r.data.daily.length === 30);
    r = await call('GET', '/merchant/analytics?place_id=1', { token: merchant2 });
    await check('Чужий заклад → 403', r.status === 403);
    r = await call('GET', '/merchant/analytics', { token: user });
    await check('Звичайний користувач → 403', r.status === 403);
    r = await call('GET', '/merchant/analytics?days=30', { token: merchant });
    await check('Демо-дані: є поточний і попередній період', r.data.totals.views > 0 && r.data.previous.views > 0 && r.data.top.length === 10, JSON.stringify(r.data.previous));
    await call('DELETE', `/favorites/${pizzaPromo.id}`, { token: user });
});

section('Видалення закладів', async (check) => {
    let r = await call('GET', '/admin/places', { token: admin });
    const allPlaces = r.data;
    await check('Адмін бачить усі заклади зі статусами й лічильниками', r.status === 200 && allPlaces.some((p) => p.status === 'verified') && allPlaces.some((p) => p.status === 'pending') && 'promotions_count' in allPlaces[0] && 'merchant_email' in allPlaces[0]);
    r = await call('GET', '/admin/places', { token: merchant });
    await check('Мерчант не бачить список усіх закладів', r.status === 403);
    r = await call('DELETE', `/places/${newPlace.id}`, { token: user });
    await check('Звичайний користувач не може видалити заклад', r.status === 403);
    r = await call('DELETE', `/places/${newPlace.id}`, { token: merchant });
    await check('Мерчант не може видалити чужий заклад', r.status === 403);

    // заклад із завантаженим логотипом: файл має зникнути разом із закладом
    const up = await call('POST', '/upload', { token: merchant2, form: imageForm() });
    r = await call('POST', '/places', { token: merchant2, body: { ...placeBody, name: 'Тимчасовий заклад', logo_url: up.data.url } });
    const tempPlace = r.data;
    await check('Створено заклад із завантаженим логотипом', r.status === 201 && tempPlace.logo_url === up.data.url, JSON.stringify(r.data).slice(0, 150));
    r = await call('DELETE', `/places/${tempPlace.id}`, { token: merchant2 });
    await check('Власник видаляє свій заклад', r.status === 200 && r.data.deleted.place === tempPlace.id);
    const logo = await fetch(server.url + up.data.url);
    await check('Файл логотипу видалено з диска', logo.status === 404, logo.status);

    await call('POST', '/favorites', { token: user, body: { promotion_id: pizzaPromo.id } });
    r = await call('DELETE', `/places/${newPlace.id}`, { token: admin });
    await check('Адмін видаляє заклад; у відповіді кількість акцій і відгуків', r.status === 200 && r.data.deleted.promotions >= 1 && r.data.deleted.favorites === 1, JSON.stringify(r.data));
    r = await call('GET', `/places/${newPlace.id}`);
    await check('Сторінка видаленого закладу → 404', r.status === 404);
    r = await call('GET', '/favorites', { token: user });
    await check('Акції видаленого закладу зникли з обраного', !r.data.some((f) => f.promotion_id === pizzaPromo.id));
    r = await call('GET', '/merchant/analytics', { token: merchant2 });
    await check('Статистика видаленого закладу теж видалена', r.status === 200 && r.data.places.length === 0 && r.data.totals.views === 0, JSON.stringify(r.data.totals));
    r = await call('DELETE', `/places/${newPlace.id}`, { token: admin });
    await check('Повторне видалення → 404', r.status === 404);
});

section('Різне', async (check) => {
    let r = await call('GET', '/nope');
    await check('Невідомий маршрут -> 404 JSON', r.status === 404 && r.data.error);
    const bad = await fetch(server.api + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json' });
    await check('Битий JSON -> 400, а не 500', bad.status === 400);
});

section('Відновлення пароля (вимога 116)', async (check) => {
    const email = 'user@promohub.ua';
    const links = () => server.output().match(/\/reset-password\/([0-9a-f]{64})/g) || [];
    // запит для цієї адреси вже був у розділі «Авторизація»
    await check('Лист із посиланням сформовано один раз', links().length === 1, links().length);
    const token = links()[0].split('/').pop();

    const [row] = await query('SELECT reset_token FROM users WHERE email = $1', [email]);
    await check('У базі лежить хеш, а не сам токен', /^[0-9a-f]{64}$/.test(row.reset_token) && row.reset_token !== token);

    await call('POST', '/auth/forgot-password', { body: { email } });
    await check('Повторний запит протягом хвилини не шле другий лист', links().length === 1, links().length);

    let r = await call('POST', '/auth/reset-password', { body: { token, newPassword: '123' } });
    await check('Закороткий пароль відхилено', r.status === 400);
    r = await call('POST', '/auth/reset-password', { body: { token: 'f'.repeat(64), newPassword: 'NewPass2026!' } });
    await check('Чужий токен відхилено', r.status === 400);
    r = await call('POST', '/auth/reset-password', { body: { token, newPassword: 'NewPass2026!' } });
    await check('Новий пароль збережено', r.status === 200, JSON.stringify(r.data));
    r = await call('POST', '/auth/reset-password', { body: { token, newPassword: 'Another2026!' } });
    await check('Те саме посилання вдруге не працює', r.status === 400);
    await check('Старий пароль більше не підходить', !(await login(email)));
    await check('Вхід з новим паролем працює', Boolean(await login(email, 'NewPass2026!')));
});

test('Обмеження частоти запитів (вимога 113)', async (t) => {
    // Окремий сервер зі стандартними лімітами
    const limited = await startServer({
        port: PORT + 1,
        env: { RATE_LIMIT_PER_MIN: '', AUTH_LIMIT_PER_15MIN: '' }
    });
    try {
        const signIn = () => fetch(`${limited.api}/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'nobody@x.ua', password: 'wrong' })
        });
        const attempts = [];
        for (let i = 0; i < 16; i++) attempts.push((await signIn()).status);
        await t.test('16-та спроба входу за 15 хвилин → 429', () => assert.deepEqual(attempts.slice(-2), [401, 429]));

        const statuses = [];
        for (let i = 0; i < 100; i++) statuses.push((await fetch(`${limited.api}/categories`)).status);
        await t.test('Понад 100 запитів за хвилину → 429', () => {
            assert.equal(statuses[0], 200);
            assert.equal(statuses.at(-1), 429);
        });
    } finally {
        await limited.stop();
    }
});