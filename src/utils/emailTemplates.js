// Шаблони листів PromoHUB. Лише вбудовані стилі й таблиці — так лист однаково виглядає в Gmail, Outlook і на телефоні.

const escapeHtml = (value = '') =>
    String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const layout = ({ preheader, title, body, button, footnote }) => `<!DOCTYPE html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 12px;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;">
      <tr><td style="background:#6366f1;padding:22px 32px;">
        <span style="font-size:22px;font-weight:bold;color:#ffffff;">Promo<span style="color:#c7d2fe;">HUB</span></span>
      </td></tr>
      <tr><td style="padding:32px;">
        <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#0f172a;">${escapeHtml(title)}</h1>
        ${body}
        ${button ? `
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0;">
          <tr><td style="border-radius:10px;background:#6366f1;">
            <a href="${escapeHtml(button.url)}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:10px;">${escapeHtml(button.label)}</a>
          </td></tr>
        </table>
        <p style="margin:0 0 6px;font-size:13px;color:#64748b;">Якщо кнопка не працює, скопіюйте посилання в браузер:</p>
        <p style="margin:0;font-size:13px;word-break:break-all;"><a href="${escapeHtml(button.url)}" style="color:#6366f1;">${escapeHtml(button.url)}</a></p>` : ''}
      </td></tr>
      <tr><td style="padding:18px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#94a3b8;">
        ${footnote}
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

const paragraph = (text) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#334155;">${text}</p>`;

// Лист із посиланням на новий пароль
const passwordResetEmail = ({ name, resetUrl, ttlMinutes }) => {
    const hello = name ? `Вітаємо, ${escapeHtml(name)}!` : 'Вітаємо!';
    return {
        subject: 'Відновлення пароля PromoHUB',
        html: layout({
            preheader: `Посилання дійсне ${ttlMinutes} хвилин`,
            title: 'Відновлення пароля',
            body:
                paragraph(hello) +
                paragraph('Ми отримали запит на зміну пароля до вашого акаунту PromoHUB. Натисніть кнопку нижче, щоб задати новий пароль.') +
                paragraph(`Посилання дійсне <strong>${ttlMinutes} хвилин</strong> і спрацює лише один раз.`),
            button: { url: resetUrl, label: 'Задати новий пароль' },
            footnote: 'Якщо ви не просили змінити пароль, просто проігноруйте цей лист — ваш пароль залишиться без змін.'
        }),
        text:
            `${name ? `Вітаємо, ${name}!` : 'Вітаємо!'}\n\n` +
            'Ми отримали запит на зміну пароля до вашого акаунту PromoHUB.\n' +
            `Відкрийте посилання, щоб задати новий пароль (дійсне ${ttlMinutes} хвилин):\n${resetUrl}\n\n` +
            'Якщо ви не просили змінити пароль, просто проігноруйте цей лист.'
    };
};

// Сповіщення після зміни пароля — щоб власник помітив, якщо це зробив не він
const passwordChangedEmail = ({ name, loginUrl, forgotUrl }) => ({
    subject: 'Пароль PromoHUB змінено',
    html: layout({
        preheader: 'Пароль до вашого акаунту щойно змінено',
        title: 'Пароль змінено',
        body:
            paragraph(name ? `Вітаємо, ${escapeHtml(name)}!` : 'Вітаємо!') +
            paragraph('Пароль до вашого акаунту PromoHUB щойно змінено. Тепер можна увійти з новим паролем.') +
            paragraph(`Якщо це були не ви, негайно <a href="${escapeHtml(forgotUrl)}" style="color:#6366f1;">відновіть пароль</a> ще раз.`),
        button: { url: loginUrl, label: 'Увійти' },
        footnote: 'Цей лист надіслано автоматично, відповідати на нього не потрібно.'
    }),
    text:
        `${name ? `Вітаємо, ${name}!` : 'Вітаємо!'}\n\n` +
        'Пароль до вашого акаунту PromoHUB щойно змінено.\n' +
        `Увійти: ${loginUrl}\n` +
        `Якщо це були не ви, відновіть пароль ще раз: ${forgotUrl}`
});

module.exports = { passwordResetEmail, passwordChangedEmail, escapeHtml };
