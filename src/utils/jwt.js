const jwt = require('jsonwebtoken');

// Єдине місце, де береться секрет. Без JWT_SECRET сервер не стартує (див. server.js),
// тому запасних значень на кшталт 'secret_key' більше немає.
const getSecret = () => {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) {
        throw new Error('JWT_SECRET не задано або він коротший за 32 символи (див. .env.example)');
    }
    return secret;
};

const signToken = (user) =>
    jwt.sign({ id: user.id, role: user.role, email: user.email }, getSecret(), {
        expiresIn: process.env.JWT_EXPIRES_IN || '7d'
    });

const verifyJwt = (token) => jwt.verify(token, getSecret());

// Публічні дані користувача, які віддаємо фронтенду
const publicUser = (user) => ({
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    role: user.role
});

module.exports = { getSecret, signToken, verifyJwt, publicUser };
