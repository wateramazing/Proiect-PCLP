const nodemailer = require('nodemailer');

// Adresa site-ului vine din configurare, niciodata din antetul Host: altfel un atacator ar putea
// face ca linkul de resetare sa duca la site-ul lui.
function getAppUrl() {
  // RENDER_EXTERNAL_URL este setata de Render
  return (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${Number(process.env.PORT) || 3000}`).replace(/\/+$/, '');
}

function assertMailConfig() {
  if (process.env.NODE_ENV !== 'production') return;
  const required = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'];
  if (!process.env.RENDER_EXTERNAL_URL) required.unshift('APP_URL');
  const missing = required.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`Lipsesc variabile de mediu pentru email: ${missing.join(', ')}. Vezi .env.example.`);
  }
}

// text si link sunt scrise doar de noi; nu pune aici date introduse de utilizatori fara escape
async function sendMail(to, { subject, text, link, linkText }) {
  const plain = link ? `${text}\n\n${link}` : text;
  if (!process.env.SMTP_HOST) {
    if (process.env.NODE_ENV === 'production') throw new Error('SMTP_HOST lipseste.');
    console.log(`[email netrimis, SMTP_HOST lipseste] Catre: ${to}\n${subject}\n${plain}\n`);
    return;
  }

  const port = Number(process.env.SMTP_PORT) || 587;
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465, // parola SMTP si linkurile nu pleaca niciodata necriptate
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
  await transport.sendMail({
    from: { name: 'MiniMall Reduceri', address: process.env.MAIL_FROM || process.env.SMTP_USER },
    to: { name: '', address: to }, // obiect, nu text: adresa nu e interpretata ca lista
    subject,
    text: plain,
    html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#111a33;max-width:480px">
      <p style="font-size:20px;font-weight:bold;color:#172554">MiniMall Reduceri</p>
      <p>${text.replaceAll('\n', '<br>')}</p>
      ${link ? `<p><a href="${link}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#172554;color:#ffffff;font-weight:bold;text-decoration:none">${linkText}</a></p>
      <p style="font-size:13px;color:#4a5473">Dacă butonul nu merge, copiază linkul în browser:<br>${link}</p>` : ''}
    </div>`,
  });
}

module.exports = { getAppUrl, assertMailConfig, sendMail };
