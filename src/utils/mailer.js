// Надсилання листів через HTTP API поштового сервісу.
// SMTP (nodemailer + Gmail) не підходить: безкоштовний Render блокує порти 25/465/587.
//
// Провайдер обирається автоматично за ключем у .env:
//   BREVO_API_KEY  → Brevo  (300 листів/день безкоштовно, відправник — підтверджена адреса, навіть Gmail)
//   RESEND_API_KEY → Resend (100 листів/день безкоштовно, але чужим адресам — лише з власного домену)
//   жодного ключа  → лист не надсилається, а виводиться в консоль (зручно для локальної розробки)
// Примусово обрати можна через MAIL_PROVIDER=brevo | resend | console.

const TIMEOUT_MS = 10000;

const getProvider = () => {
    const forced = (process.env.MAIL_PROVIDER || '').toLowerCase();
    if (['brevo', 'resend', 'console'].includes(forced)) return forced;
    if (process.env.BREVO_API_KEY) return 'brevo';
    if (process.env.RESEND_API_KEY) return 'resend';
    return 'console';
};

const sender = () => ({
    email: process.env.MAIL_FROM || '',
    name: process.env.MAIL_FROM_NAME || 'PromoHUB'
});

const readError = async (res) => {
    try {
        const body = await res.json();
        return body.message || body.error || JSON.stringify(body);
    } catch {
        return res.statusText;
    }
};

const sendViaBrevo = async ({ to, subject, html, text }) => {
    const from = sender();
    if (!from.email) throw new Error('Не задано MAIL_FROM (підтверджена адреса відправника в Brevo)');

    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
            'api-key': process.env.BREVO_API_KEY,
            'Content-Type': 'application/json',
            Accept: 'application/json'
        },
        body: JSON.stringify({
            sender: from,
            to: [{ email: to }],
            subject,
            htmlContent: html,
            textContent: text
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!res.ok) throw new Error(`Brevo ${res.status}: ${await readError(res)}`);
    return res.json();
};

const sendViaResend = async ({ to, subject, html, text }) => {
    const from = sender();
    const fromHeader = `${from.name} <${from.email || 'onboarding@resend.dev'}>`;

    const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ from: fromHeader, to: [to], subject, html, text }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${await readError(res)}`);
    return res.json();
};

// Повертає { provider, id } або кидає помилку
const sendMail = async (message) => {
    const provider = getProvider();

    if (provider === 'console') {
        console.log(`\n📧 [лист не надіслано — поштовий сервіс не налаштовано]\nКому: ${message.to}\nТема: ${message.subject}\n${message.text}\n`);
        return { provider, id: null };
    }

    const result = provider === 'brevo' ? await sendViaBrevo(message) : await sendViaResend(message);
    return { provider, id: result.messageId || result.id || null };
};

const describeMailer = () => {
    const provider = getProvider();
    if (provider === 'console') return 'листи виводяться в консоль (BREVO_API_KEY / RESEND_API_KEY не задано)';
    return `листи надсилаються через ${provider === 'brevo' ? 'Brevo' : 'Resend'} від ${sender().email || 'onboarding@resend.dev'}`;
};

module.exports = { sendMail, getProvider, describeMailer };
