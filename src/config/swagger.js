const swaggerDocument = {
    openapi: '3.0.0',
    info: {
        title: 'PromoHUB API',
        version: '1.0.0',
        description: 'REST API платформи локальних знижок та акцій «Promo»'
    },
    servers: [
        {
            url: 'http://localhost:5000/api',
            description: 'Локальний сервер розробки'
        }
    ],
    components: {
        securitySchemes: {
            bearerAuth: {
                type: 'http',
                scheme: 'bearer',
                bearerFormat: 'JWT',
                description: 'Введіть JWT-токен, отриманий після /auth/login'
            }
        }
    },
    tags: [
        { name: 'Auth', description: 'Реєстрація, вхід та відновлення пароля' },
        { name: 'Regions & Categories', description: 'Міста та категорії акцій' },
        { name: 'Promotions', description: 'Акції та знижки' },
        { name: 'Places', description: 'Заклади та магазини' },
        { name: 'Reviews', description: 'Відгуки та рейтинг закладів' },
        { name: 'Favorites', description: 'Обрані акції користувача' },
        { name: 'Upload', description: 'Завантаження зображень' },
        { name: 'Admin', description: 'Адміністрування та статистика' }
    ],
    paths: {
        // ================= AUTH =================
        '/auth/register': {
            post: {
                tags: ['Auth'],
                summary: 'Реєстрація нового користувача або мерчанта',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['email', 'password', 'full_name'],
                                properties: {
                                    email: { type: 'string', example: 'user@example.com' },
                                    password: { type: 'string', example: '123456' },
                                    full_name: { type: 'string', example: 'Роман Григоришин' },
                                    role: { type: 'string', enum: ['user', 'merchant'], example: 'user' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    201: { description: 'Користувача створено' },
                    400: { description: 'Помилка валідації або email вже зайнятий' }
                }
            }
        },
        '/auth/login': {
            post: {
                tags: ['Auth'],
                summary: 'Вхід у систему та отримання JWT-токена',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['email', 'password'],
                                properties: {
                                    email: { type: 'string', example: 'admin@promo.ua' },
                                    password: { type: 'string', example: 'admin123' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: 'Успішний вхід (повертає token і дані user)' },
                    401: { description: 'Невірний email або пароль' }
                }
            }
        },
        '/auth/forgot-password': {
            post: {
                tags: ['Auth'],
                summary: 'Запит на відновлення пароля',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['email'],
                                properties: {
                                    email: { type: 'string', example: 'user@example.com' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: 'Інструкції для скидання пароля сформовано' }
                }
            }
        },
        '/auth/reset-password': {
            post: {
                tags: ['Auth'],
                summary: 'Встановлення нового пароля',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['token', 'newPassword'],
                                properties: {
                                    token: { type: 'string' },
                                    newPassword: { type: 'string', example: 'newpass123' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: 'Пароль успішно змінено' }
                }
            }
        },

        // ================= REGIONS & CATEGORIES =================
        '/regions': {
            get: {
                tags: ['Regions & Categories'],
                summary: 'Список міст',
                responses: {
                    200: { description: 'Масив доступних міст' }
                }
            },
            post: {
                tags: ['Regions & Categories'],
                summary: 'Створити місто',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['name'],
                                properties: {
                                    name: { type: 'string', example: 'Коломия' },
                                    slug: { type: 'string', example: 'kolomyia' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    201: { description: 'Місто додано' }
                }
            }
        },
        '/categories': {
            get: {
                tags: ['Regions & Categories'],
                summary: 'Список категорій',
                responses: {
                    200: { description: 'Масив категорій' }
                }
            },
            post: {
                tags: ['Regions & Categories'],
                summary: 'Створити категорію',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['name'],
                                properties: {
                                    name: { type: 'string', example: 'Кавʼярні та кафе' },
                                    icon: { type: 'string', example: '☕' },
                                    slug: { type: 'string', example: 'cafes' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    201: { description: 'Категорію створено' }
                }
            }
        },

        // ================= PROMOTIONS =================
        '/promotions': {
            get: {
                tags: ['Promotions'],
                summary: 'Список акцій з фільтрацією',
                parameters: [
                    {
                        name: 'category_id',
                        in: 'query',
                        required: false,
                        schema: { type: 'integer' },
                        description: 'ID категорії для фільтрації'
                    },
                    {
                        name: 'region_id',
                        in: 'query',
                        required: false,
                        schema: { type: 'integer' },
                        description: 'ID міста для фільтрації'
                    },
                    {
                        name: 'search',
                        in: 'query',
                        required: false,
                        schema: { type: 'string' },
                        description: 'Пошук за назвою акції або закладу'
                    },
                    { name: 'sort', in: 'query', required: false, schema: { type: 'string', enum: ['newest', 'discount', 'ending_soon', 'rating'] }, description: 'Сортування' },
                    { name: 'min_discount', in: 'query', required: false, schema: { type: 'integer' }, description: 'Мінімальна знижка у відсотках (30, 50)' },
                    { name: 'ending_within_hours', in: 'query', required: false, schema: { type: 'integer' }, description: 'Лише акції, що закінчуються протягом N годин' },
                    { name: 'limit', in: 'query', required: false, schema: { type: 'integer', maximum: 60 }, description: 'Розмір сторінки (без параметра — всі)' },
                    { name: 'offset', in: 'query', required: false, schema: { type: 'integer' }, description: 'Зсув для пагінації. Загальна кількість — у заголовку X-Total-Count' }
                ],
                responses: {
                    200: { description: 'Список активних акцій' }
                }
            },
            post: {
                tags: ['Promotions'],
                summary: 'Додати акцію (Merchant / Admin)',
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['place_id', 'title', 'discount_value'],
                                properties: {
                                    place_id: { type: 'integer', example: 1 },
                                    title: { type: 'string', example: 'Знижка -30% на всю каву' },
                                    description: { type: 'string', example: 'Діє щодня до 12:00' },
                                    discount_value: { type: 'string', example: '-30%' },
                                    image_url: { type: 'string', example: 'https://images.unsplash.com/photo-1509042239860-f550ce710b93' },
                                    link_url: { type: 'string', example: 'https://example.com/promo' },
                                    start_date: { type: 'string', format: 'date-time' },
                                    end_date: { type: 'string', format: 'date-time' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    201: { description: 'Акцію створено' },
                    403: { description: 'Недостатньо прав' }
                }
            }
        },
        '/promotions/{id}': {
            get: {
                tags: ['Promotions'],
                summary: 'Одна акція за ID (сторінка /promo/:id та прев\'ю посилань)',
                parameters: [
                    { name: 'id', in: 'path', required: true, schema: { type: 'integer' } }
                ],
                responses: {
                    200: { description: 'Дані акції та is_expired' },
                    404: { description: 'Акцію не знайдено, її приховано або заклад не перевірено' }
                }
            },
            put: {
                tags: ['Promotions'],
                summary: 'Редагувати акцію (Merchant / Admin)',
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: 'id', in: 'path', required: true, schema: { type: 'integer' } }
                ],
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                properties: {
                                    title: { type: 'string' },
                                    description: { type: 'string' },
                                    discount_value: { type: 'string' },
                                    is_active: { type: 'boolean' },
                                    link_url: { type: 'string' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: 'Акцію оновлено' },
                    404: { description: 'Акцію не знайдено' }
                }
            },
            delete: {
                tags: ['Promotions'],
                summary: 'Видалити акцію (Власник або Admin)',
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: 'id', in: 'path', required: true, schema: { type: 'integer' } }
                ],
                responses: {
                    200: { description: 'Акцію видалено' },
                    403: { description: 'Немає прав для видалення' }
                }
            }
        },

        // ================= PLACES =================
        '/places/popular': {
            get: {
                tags: ['Places'],
                summary: 'Список популярних верифікованих закладів',
                responses: {
                    200: { description: 'Топ-10 закладів за рейтингом' }
                }
            }
        },
        '/places/my': {
            get: {
                tags: ['Places'],
                summary: 'Мої заклади (кабінет Merchant)',
                security: [{ bearerAuth: [] }],
                responses: {
                    200: { description: 'Список закладів поточного користувача' }
                }
            }
        },
        '/places/{id}': {
            delete: {
                tags: ['Places'],
                summary: 'Видалити заклад разом з акціями, відгуками, обраним і статистикою (власник або Admin)',
                description: 'Завантажені фото закладу та його акцій видаляються з диска, якщо ними більше ніхто не користується.',
                security: [{ bearerAuth: [] }],
                parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
                responses: { 200: { description: 'Видалено; deleted — скільки акцій, відгуків і записів в обраному зникло' }, 403: { description: 'Чужий заклад' }, 404: { description: 'Не знайдено' } }
            },
            get: {
                tags: ['Places'],
                summary: 'Детальна інформація про заклад та його акції',
                parameters: [
                    { name: 'id', in: 'path', required: true, schema: { type: 'integer' } }
                ],
                responses: {
                    200: { description: 'Обʼєкт { place, promotions }' },
                    404: { description: 'Заклад не знайдено' }
                }
            }
        },
        '/places': {
            post: {
                tags: ['Places'],
                summary: 'Створити новий заклад (Merchant / Admin)',
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['name', 'address', 'category_id', 'region_id'],
                                properties: {
                                    name: { type: 'string', example: 'Львівські Круасани' },
                                    address: { type: 'string', example: 'вул. Галицька, 1' },
                                    category_id: { type: 'integer', example: 2 },
                                    region_id: { type: 'integer', example: 2 },
                                    logo_url: { type: 'string', example: '🥐' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    201: { description: 'Заклад створено' }
                }
            }
        },

        // ================= REVIEWS =================
        '/places/{id}/reviews': {
            get: {
                tags: ['Reviews'],
                summary: 'Отримати всі відгуки про заклад',
                parameters: [
                    { name: 'id', in: 'path', required: true, schema: { type: 'integer' } }
                ],
                responses: {
                    200: { description: 'Список відгуків із оцінками' }
                }
            },
            post: {
                tags: ['Reviews'],
                summary: 'Додати або оновити відгук про заклад',
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: 'id', in: 'path', required: true, schema: { type: 'integer' } }
                ],
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['rating'],
                                properties: {
                                    rating: { type: 'integer', minimum: 1, maximum: 5, example: 5 },
                                    comment: { type: 'string', example: 'Чудовий сервіс і швидке обслуговування!' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: 'Відгук збережено, рейтинг оновлено' }
                }
            }
        },
        '/reviews/{reviewId}': {
            delete: {
                tags: ['Reviews'],
                summary: 'Видалити відгук (власний для user, будь-який для admin)',
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: 'reviewId', in: 'path', required: true, schema: { type: 'integer' } }
                ],
                responses: {
                    200: { description: 'Відгук видалено' },
                    403: { description: 'Можна видаляти лише власні відгуки' }
                }
            }
        },

        // ================= FAVORITES =================
        '/favorites': {
            get: {
                tags: ['Favorites'],
                summary: 'Отримати список обраних акцій користувача',
                security: [{ bearerAuth: [] }],
                responses: {
                    200: { description: 'Масив збережених акцій' }
                }
            },
            post: {
                tags: ['Favorites'],
                summary: 'Додати акцію в обране',
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['promotion_id'],
                                properties: {
                                    promotion_id: { type: 'integer', example: 1 }
                                }
                            }
                        }
                    }
                },
                responses: {
                    201: { description: 'Акцію додано в обране' }
                }
            }
        },
        '/favorites/{promotion_id}': {
            delete: {
                tags: ['Favorites'],
                summary: 'Видалити акцію з обраного',
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: 'promotion_id', in: 'path', required: true, schema: { type: 'integer' } }
                ],
                responses: {
                    200: { description: 'Акцію видалено з обраного' }
                }
            }
        },

        // ================= UPLOAD =================
        '/upload': {
            post: {
                tags: ['Upload'],
                summary: 'Завантажити зображення (JPG, PNG, WEBP, GIF до 5 МБ) у Cloudflare R2',
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        'multipart/form-data': {
                            schema: {
                                type: 'object',
                                properties: {
                                    image: { type: 'string', format: 'binary' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: 'Повертає URL завантаженого файлу' },
                    400: { description: 'Не зображення або файл більший за 5 МБ' },
                    502: { description: 'Сховище фото недоступне' }
                }
            }
        },

        // ================= ADMIN =================
        '/admin/stats': {
            get: {
                tags: ['Admin'],
                summary: 'Загальна статистика платформи (Admin)',
                security: [{ bearerAuth: [] }],
                responses: {
                    200: { description: 'Статистика закладів, акцій та користувачів' }
                }
            }
        },
        '/admin/users': {
            get: {
                tags: ['Admin'],
                summary: 'Список усіх користувачів (Admin)',
                security: [{ bearerAuth: [] }],
                responses: {
                    200: { description: 'Масив зареєстрованих користувачів' }
                }
            }
        },
        '/admin/users/{id}/role': {
            put: {
                tags: ['Admin'],
                summary: 'Змінити роль користувача (Admin)',
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: 'id', in: 'path', required: true, schema: { type: 'integer' } }
                ],
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['role'],
                                properties: {
                                    role: { type: 'string', enum: ['user', 'merchant', 'admin'], example: 'merchant' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: 'Роль користувача оновлено' }
                }
            }
        },
        '/admin/places/pending': {
            get: {
                tags: ['Admin'],
                summary: 'Заклади, що очікують на модерацію (Admin)',
                security: [{ bearerAuth: [] }],
                responses: {
                    200: { description: 'Список непідтверджених закладів' }
                }
            }
        },
        '/admin/places/{id}/approve': {
            put: {
                tags: ['Admin'],
                summary: 'Підтвердити заклад (Admin)',
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: 'id', in: 'path', required: true, schema: { type: 'integer' } }
                ],
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['is_verified'],
                                properties: {
                                    is_verified: { type: 'boolean', example: true }
                                }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: 'Статус верифікації закладу оновлено' }
                }
            }
        },
        '/events': {
            post: {
                tags: ['Analytics'],
                summary: 'Надіслати пачку подій аналітики (перегляд, клік «Забрати», відкриття закладу)',
                description: 'Токен необов\'язковий. Гостю потрібен visitor_id (8–64 символи). Повтори від того самого відвідувача не рахуються: перегляди — 30 хв, кліки — 1 хв. Події власника закладу й адміна ігноруються.',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                properties: {
                                    visitor_id: { type: 'string', example: '3f1c2a9e-7b4d-4c1e-9a77-2d5b8e0c1f00' },
                                    events: {
                                        type: 'array',
                                        maxItems: 30,
                                        items: {
                                            type: 'object',
                                            properties: {
                                                type: { type: 'string', enum: ['view', 'click', 'place_view'] },
                                                promotion_id: { type: 'integer', example: 1 },
                                                place_id: { type: 'integer', example: 1 }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                },
                responses: { 202: { description: 'Прийнято, у відповіді — скільки подій записано' }, 400: { description: 'Немає visitor_id або подій' } }
            }
        },
        '/merchant/analytics': {
            get: {
                tags: ['Analytics'],
                summary: 'Статистика закладів мерчанта за 7 або 30 днів (Merchant/Admin)',
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: 'days', in: 'query', required: false, schema: { type: 'integer', enum: [7, 30] } },
                    { name: 'place_id', in: 'query', required: false, schema: { type: 'integer' }, description: 'Лише один заклад' }
                ],
                responses: {
                    200: { description: 'totals, previous (попередній період), daily (по днях), top (топ-10 акцій)' },
                    403: { description: 'Не мерчант або чужий заклад' }
                }
            }
        },
        '/admin/places': {
            get: {
                tags: ['Admin'],
                summary: 'Усі заклади платформи зі статусом, власником і кількістю акцій (Admin)',
                security: [{ bearerAuth: [] }],
                responses: { 200: { description: 'status: verified | pending | rejected' } }
            }
        },
        '/admin/places/{id}/reject': {
            put: {
                tags: ['Admin'],
                summary: 'Відхилити заклад з причиною (Admin)',
                security: [{ bearerAuth: [] }],
                parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
                requestBody: {
                    required: true,
                    content: { 'application/json': { schema: { type: 'object', required: ['reason'], properties: { reason: { type: 'string', example: 'Додайте робочий телефон' } } } } }
                },
                responses: { 200: { description: 'Заклад відхилено' }, 400: { description: 'Не вказано причину' } }
            }
        },
        '/admin/places/rejected': {
            get: {
                tags: ['Admin'],
                summary: 'Відхилені заклади (Admin)',
                security: [{ bearerAuth: [] }],
                responses: { 200: { description: 'Список відхилених закладів з причинами' } }
            }
        },
        '/admin/promotions/{id}/visibility': {
            put: {
                tags: ['Admin'],
                summary: 'Приховати або показати акцію (Admin)',
                security: [{ bearerAuth: [] }],
                parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
                requestBody: {
                    required: true,
                    content: { 'application/json': { schema: { type: 'object', required: ['is_hidden'], properties: { is_hidden: { type: 'boolean', example: true }, reason: { type: 'string', example: 'Неправдива знижка' } } } } }
                },
                responses: { 200: { description: 'Видимість змінено' } }
            }
        }
    }
};

// ---------- Маршрути, додані у версії 1.1 ----------
const placeBodySchema = {
    type: 'object',
    required: ['name', 'address', 'category_id', 'region_id'],
    properties: {
        name: { type: 'string', example: 'Кава на Театральній' },
        address: { type: 'string', example: 'вул. Театральна, 12' },
        category_id: { type: 'integer', example: 1 },
        region_id: { type: 'integer', example: 4 },
        logo_url: { type: 'string', example: '☕' },
        working_hours: { type: 'string', example: 'Пн–Нд 08:00–21:00' },
        phone: { type: 'string', example: '+380 67 000 00 01' }
    }
};

Object.assign(swaggerDocument.paths, {
    '/auth/google': {
        post: {
            tags: ['Auth'],
            summary: 'Вхід через Google (сервер сам перевіряє access_token у Google)',
            requestBody: {
                required: true,
                content: {
                    'application/json': {
                        schema: {
                            type: 'object',
                            required: ['access_token'],
                            properties: {
                                access_token: { type: 'string', description: 'Токен з useGoogleLogin()' },
                                role: { type: 'string', enum: ['user', 'merchant'], example: 'user' }
                            }
                        }
                    }
                }
            },
            responses: {
                200: { description: 'token і дані user' },
                401: { description: 'Google не підтвердив токен' }
            }
        }
    },
    '/promotions/my': {
        get: {
            tags: ['Promotions'],
            summary: 'Акції моїх закладів, включно з завершеними та тими, що чекають модерації',
            security: [{ bearerAuth: [] }],
            responses: { 200: { description: 'Список акцій' }, 403: { description: 'Лише для мерчантів' } }
        }
    },
    '/admin/promotions': {
        get: {
            tags: ['Admin'],
            summary: 'Усі акції платформи з полем is_live (Admin)',
            security: [{ bearerAuth: [] }],
            responses: { 200: { description: 'Список усіх акцій' } }
        }
    },
    '/health': {
        get: {
            tags: ['Admin'],
            summary: 'Перевірка, що сервер працює',
            responses: { 200: { description: '{ status: "ok" }' } }
        }
    }
});

swaggerDocument.paths['/places/{id}'].put = {
    tags: ['Places'],
    summary: 'Редагувати заклад (власник або Admin)',
    security: [{ bearerAuth: [] }],
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
    requestBody: { required: true, content: { 'application/json': { schema: placeBodySchema } } },
    responses: {
        200: { description: 'Заклад оновлено' },
        403: { description: 'Заклад належить іншому власнику' },
        404: { description: 'Заклад не знайдено' }
    }
};

swaggerDocument.paths['/places'].post.summary = 'Створити заклад — потрапляє на модерацію (Merchant / Admin)';
swaggerDocument.paths['/places'].post.requestBody.content['application/json'].schema = placeBodySchema;
swaggerDocument.paths['/regions'].post.summary = 'Додати місто (потрібен вхід)';
swaggerDocument.paths['/regions'].post.security = [{ bearerAuth: [] }];
swaggerDocument.paths['/categories'].post.summary = 'Створити категорію (Admin)';
swaggerDocument.paths['/categories'].post.security = [{ bearerAuth: [] }];
swaggerDocument.paths['/promotions/{id}'].put.summary = 'Редагувати акцію (лише власник закладу або Admin)';
swaggerDocument.info.version = '1.1.0';

module.exports = swaggerDocument;