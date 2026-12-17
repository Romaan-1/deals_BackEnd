# PromoHUB — Backend

REST API платформи локальних акцій і знижок: Node.js, Express 5, PostgreSQL.

## Запуск з нуля

```bash
npm install
cp .env.example .env        # заповніть DB_* і JWT_SECRET
createdb -U postgres promo  # або через pgAdmin
psql -U postgres -d promo -f db/schema.sql
psql -U postgres -d promo -f db/seed.sql   # тестові дані (необов'язково)
npm run dev                 # http://localhost:5000, Swagger: /api-docs
```

`JWT_SECRET` згенерувати можна так:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Без нього сервер не запуститься.

## Оновлення вже існуючої бази

Якщо база створювалась раніше вручну, запустіть міграцію. Вона лише додає відсутнє і нічого не видаляє:

```bash
pg_dump -U postgres promo > backup.sql   # резервна копія
psql -U postgres -d promo -f db/migrations/001_cleanup.sql
```

## Тестові акаунти (після seed.sql)

| Email | Пароль | Роль |
|---|---|---|
| admin@promohub.ua | Promo2026! | адміністратор |
| merchant@promohub.ua | Promo2026! | представник закладу |
| user@promohub.ua | Promo2026! | користувач |

## Ролі та правила доступу

- **user** — каталог, обране, відгуки, додавання міста.
- **merchant** — усе вище + власні заклади та акції. Новий заклад потрапляє на модерацію, його акції з'являються в каталозі після схвалення.
- **admin** — модерація закладів, ролі користувачів, категорії, будь-які акції.
- Зареєструватися самостійно можна лише як `user` або `merchant`.
- Мерчант змінює і видаляє лише акції своїх закладів.
- Роль перевіряється в БД при кожному запиті, тож зміна ролі діє одразу.

## Структура

```
db/                 schema.sql, seed.sql, migrations/
src/server.js       налаштування Express, helmet, CORS, rate limit, upload
src/routes/         маршрути API
src/controllers/    логіка ендпоінтів
src/middlewares/    авторизація та ролі
src/utils/          JWT, slug, валідація, перевірка власника
```
