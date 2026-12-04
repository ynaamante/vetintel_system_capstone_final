const nodemailer = require('nodemailer');

function getTransport() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_SECURE } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD) return null;
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: String(SMTP_SECURE || '').toLowerCase() === 'true',
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

function verificationEmailHtml({ code, purpose = 'verification' }) {
  const isPasswordReset = purpose === 'password_reset';
  const title = isPasswordReset ? 'Your Password Reset Code' : 'Your Verification Code';
  const intro = isPasswordReset
    ? 'Here is your VetIntel password reset code. Please enter this code in the app to choose a new password.'
    : 'Here is your VetIntel verification code. Please enter this code to verify your account.';
  const ignoreMessage = isPasswordReset
    ? 'If you did not request a password reset, you can safely ignore this email.'
    : 'If you did not request this code, you can safely ignore this email.';
  const safeCode = String(code).replace(/[^0-9]/g, '');

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>VetIntel Email Verification</title>
</head>
<body style="margin:0; padding:0; background-color:#edf8f5; font-family:Arial, Helvetica, sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#edf8f5; padding:35px 12px;">
  <tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" border="0" style="max-width:600px; width:100%; background-color:#ffffff; border:1px solid #b9e2da; border-radius:16px; overflow:hidden;">
      <tr><td style="background-color:#dff3ee; padding:25px 30px; border-bottom:1px solid #b9e2da;">
        <img src="cid:vetintel-logo" alt="VetIntel Logo" width="250" style="display:block; width:250px; max-width:100%; height:auto; border:0;">
      </td></tr>
      <tr><td style="padding:35px 32px 30px;">
        <h1 style="margin:0 0 18px; color:#075b59; font-size:32px; font-weight:700;">Hello!</h1>
        <p style="margin:0 0 22px; color:#102d42; font-size:17px; line-height:1.6;">${intro}</p>
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#e0f3ee; border-radius:16px;">
          <tr><td align="center" style="padding:22px 15px;">
            <p style="margin:0 0 10px; color:#08766e; font-size:18px; font-weight:600;">${title}</p>
            <p style="margin:0; color:#004e4d; font-size:46px; font-weight:700; letter-spacing:10px;">${safeCode}</p>
          </td></tr>
        </table>
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr><td align="center" style="padding:22px 5px;">
            <p style="margin:0; color:#102d42; font-size:16px; line-height:1.5;">This code will expire in <strong style="color:#075b59;">10 minutes.</strong></p>
          </td></tr>
        </table>
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr><td style="border-top:1px solid #c6e5de; font-size:0; line-height:0;">&nbsp;</td></tr>
        </table>
        <p style="margin:20px 0 5px; color:#263e4c; font-size:15px; line-height:1.6; text-align:center;">${ignoreMessage}</p>
      </td></tr>
      <tr><td style="background-color:#d9f1eb; padding:22px 28px;">
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr><td align="left" valign="middle">
            <p style="margin:0; color:#075b59; font-size:20px; font-weight:700;">VetIntel</p>
            <p style="margin:5px 0 0; color:#164c50; font-size:13px;">The Pet Health Management System</p>
          </td></tr>
          <tr><td style="padding-top:15px;">
            <p style="margin:0; color:#24515a; font-size:13px; font-style:italic; text-align:center;">Together for a healthier, happier pet community.</p>
          </td></tr>
        </table>
      </td></tr>
      <tr><td height="12" style="background-color:#006d68; font-size:0; line-height:0;">&nbsp;</td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

function verificationLogoAttachment() {
  return require('fs').readFileSync(require('path').join(__dirname, '../assets/email/vetintel-logo.png'));
}
async function sendOwnerCredentials({ email, ownerName, clinicName, temporaryPassword, pendingActivation = false }) {
  return sendClinicEmail({
    email,
    senderName: 'VetIntel',
    subject: `Your VetIntel account for ${clinicName}`,
    message: [
      `Hello ${ownerName},`,
      '',
      `Your VetIntel clinic account for ${clinicName} has been approved.`,
      `Email: ${email}`,
      `Temporary password: ${temporaryPassword}`,
      '',
      'Sign in through your clinic portal and change this password immediately.',
      ...(pendingActivation ? ['After you set up your password, your clinic will be ready to use once VetIntel activates it.'] : []),
      'If you did not request this account, contact VetIntel support.',
    ].join('\n'),
  });
}

async function sendMessageNotification({ email, senderName, subject }) {
  const transport = getTransport();
  if (!transport) return { sent: false, reason: 'SMTP is not configured' };
  await transport.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: `VetIntel replied: ${subject}`,
    text: `Hello ${senderName},\n\nThe VetIntel team has replied to your message. Please sign in to view the conversation.`,
  });
  return { sent: true };
}

async function sendTwoFactorCode({ email, code }) {
  const subject = 'Your VetIntel verification code';
  const text = `Your VetIntel verification code is ${code}. It expires in 10 minutes. If you did not request this code, you can ignore this email.`;
  const html = verificationEmailHtml({ code });
  const logo = verificationLogoAttachment();

  if (process.env.BREVO_API_KEY) {
    const senderEmail = process.env.BREVO_SENDER_EMAIL || process.env.SENDER_EMAIL;
    if (!senderEmail) throw new Error('Email verification is unavailable because the sender email is not configured.');
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY, accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ sender: { email: senderEmail, name: process.env.BREVO_SENDER_NAME || 'VetIntel' }, to: [{ email }], subject, textContent: text, htmlContent: html, attachment: [{ name: 'vetintel-logo.png', content: logo.toString('base64'), contentId: 'vetintel-logo' }] }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error('VetIntel could not send the verification email. Check the email service configuration.');
    return;
  }

  const transport = getTransport();
  if (!transport) throw new Error('Email verification is unavailable because SMTP is not configured.');
  await transport.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to: email, subject, text, html, attachments: [{ filename: 'vetintel-logo.png', content: logo, cid: 'vetintel-logo' }] });
}

async function sendTwoFactorSms({ phone, code }) {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER } = process.env;
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM_NUMBER) {
    throw new Error('Phone verification is unavailable because SMS is not configured.');
  }
  const body = new URLSearchParams({ To: phone, From: TWILIO_FROM_NUMBER, Body: `Your VetIntel verification code is ${code}. It expires in 10 minutes.` });
  const credentials = Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString('base64');
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: `Basic ${credentials}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('VetIntel could not send the verification text. Check the SMS service configuration.');
}

async function sendPurchaseOrder({ email, supplier, purchaseOrderId, requestedBy, expectedDeliveryDate, notes }) {
  const transport = getTransport();
  if (!transport) return { sent: false, reason: 'SMTP is not configured' };
  await transport.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: `VetIntel purchase order ${purchaseOrderId}`,
    text: [
      `Hello ${supplier},`,
      '',
      `VetIntel has created purchase order ${purchaseOrderId}.`,
      `Requested by: ${requestedBy}`,
      `Expected delivery date: ${expectedDeliveryDate || 'To be confirmed'}`,
      `Notes: ${notes || 'None'}`,
      '',
      'Please review this purchase order and confirm receipt with the clinic.',
    ].join('\n'),
  });
  return { sent: true };
}

function reminderEmailConfigured() {
  if (process.env.BREVO_API_KEY) return Boolean(process.env.BREVO_SENDER_EMAIL || process.env.SENDER_EMAIL);
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD);
}
async function sendClinicReminder({ email, clinicName, message, html }) {
  return sendClinicEmail({ email, senderName: clinicName, subject: `${clinicName}: pet care reminder`, message, html });
}

const demoDateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
});
const demoTimeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit', hour12: true,
});

function escapeEmailHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/g, character => entities[character]);
}

function demoConfirmationHtml({ greeting, intro, details, joinUrl, joinLabel, walkthrough, reply }) {
  const rows = details.map(([icon, label, value], index) => {
    const divider = index < details.length - 1 ? 'border-bottom:1px solid #d9e1e0;' : '';
    return `<tr>
      <td width="46" align="center" valign="middle" style="padding:10px 8px;color:#006e64;font-size:24px;${divider}"><span aria-hidden="true">${icon}</span></td>
      <td valign="middle" style="padding:9px 10px;color:#242929;${divider}">
        <span style="font-size:12px;color:#505b5b;">${label}</span><br>
        <strong style="font-size:15px;">${escapeEmailHtml(value)}</strong>
      </td>
    </tr>`;
  }).join('');
  const join = joinUrl ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:16px;">
    <tr><td bgcolor="#005c56" align="center" style="border-radius:9px;">
      <a href="${escapeEmailHtml(joinUrl)}" style="display:block;border:11px solid #005c56;border-radius:9px;color:#ffffff;font-size:17px;font-weight:bold;text-decoration:none;">${joinLabel}</a>
    </td></tr>
    <tr><td align="center" style="padding-top:7px;color:#4e5858;font-size:12px;">Please join at the scheduled time.</td></tr>
  </table>` : '';

  const content = `
          <p style="margin:0 0 5px;"><strong>${escapeEmailHtml(greeting)}</strong></p>
          <p style="margin:0 0 16px;">${intro}</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
            <tr><td colspan="2" bgcolor="#c7eee5" style="padding:7px 13px;border-radius:9px;color:#0b4645;">
              <h2 style="margin:0;font-size:17px;">Your Demo Details</h2>
            </td></tr>
            ${rows}
          </table>
          ${join}
          <p style="margin:16px 0 10px;">${walkthrough}</p>
          <p style="margin:0 0 10px;">${reply}</p>
          <p style="margin:0 0 10px;">We look forward to meeting you!</p>`;
  return brandedClinicEmailHtml({
    title: 'Your Demo Is Confirmed', content,
    footer: 'This email was sent regarding a VetIntel demonstration you requested.',
  });
}

function brandedClinicEmailHtml({ title, content, footer }) {
  const heading = escapeEmailHtml(title);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${heading}</title></head>
<body style="margin:0;padding:0;background-color:#edf8f5;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#edf8f5">
<tr><td align="center" style="padding:12px 8px;">
  <table role="presentation" width="600" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="width:100%;max-width:600px;border:2px solid #d9f2ed;border-radius:16px;">
    <tr><td style="padding:8px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        <tr><td bgcolor="#c7eee5" style="padding:14px 20px;border-radius:10px;background-image:linear-gradient(110deg,#d2f2eb,#bbeae0);color:#0b4645;">
          <strong style="color:#006e64;font-size:14px;">VETINTEL</strong>
          <h1 style="margin:4px 0 1px;font-size:25px;line-height:1.16;">${heading}</h1>
          <p style="margin:0;color:#3b5555;font-size:14px;">Better Care. Healthier Pets.</p>
        </td></tr>
        <tr><td style="padding:12px 16px 14px;color:#252b2b;font-size:14px;line-height:1.45;">
          ${content}
          <p style="margin:0;color:#005c56;"><strong>The VetIntel Team</strong></p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:24px;">
            <tr><td align="center" style="border-top:1px solid #d9e1e0;padding-top:10px;color:#4e5858;font-size:11px;">
              ${escapeEmailHtml(footer)}<br>
              <strong style="display:inline-block;padding-top:7px;color:#006e64;">VetIntel | Better Care. Healthier Pets.</strong>
            </td></tr>
          </table>
        </td></tr>
      </table>
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
}

async function sendDemoSchedule({ email, contactName, date, time, representative, mode, meetingLink, address }) {
  const scheduledAt = new Date(`${date}T${time}:00+08:00`);
  let joinUrl;
  if (mode === 'online') {
    try {
      joinUrl = new URL(meetingLink);
    } catch {
      return { sent: false, reason: 'The demo meeting link is invalid.' };
    }
    if (joinUrl.protocol !== 'https:' || joinUrl.username || joinUrl.password) {
      return { sent: false, reason: 'The demo meeting link is invalid.' };
    }
  }
  const googleMeet = joinUrl?.hostname === 'meet.google.com';
  const joinLabel = googleMeet ? 'Join Google Meet' : 'Join the Video Call';
  const greeting = contactName?.trim() ? `Hello, ${contactName.trim()},` : 'Hello,';
  const intro = 'Thank you for your interest in VetIntel. Your demonstration has been scheduled, and we look forward to showing you how our platform can support your veterinary clinic.';
  const walkthrough = "During the demonstration, we'll walk you through VetIntel's clinic management features and answer questions about how the system can support your clinic.";
  const reply = 'If you need to reschedule or have questions before the demonstration, please reply to this email.';
  const details = [
    ['&#x1F4C5;', 'Date', demoDateFormat.format(scheduledAt)],
    ['&#x25F7;', 'Time', `${demoTimeFormat.format(scheduledAt)} (Philippine Time)`],
    [joinUrl ? '&#x1F4F9;&#xFE0E;' : '&#x2302;', 'Demo Mode', googleMeet ? 'Online via Google Meet' : joinUrl ? 'Online via video call' : 'On-site at your clinic'],
    ['&#x1F464;&#xFE0E;', 'VetIntel Representative', representative],
  ];
  if (!joinUrl && address?.trim()) details.push(['&#x2302;', 'Location', address.trim()]);
  const message = [
    'Your Demo Is Confirmed', '', greeting, '', intro, '', 'Your Demo Details',
    ...details.map(([, label, value]) => `${label}: ${value}`),
    ...(joinUrl ? ['', `${joinLabel}: ${joinUrl.href}`, 'Please join at the scheduled time.'] : []),
    '', walkthrough, '', reply, '', 'We look forward to meeting you!', 'The VetIntel Team',
    '', 'This email was sent regarding a VetIntel demonstration you requested.', 'VetIntel | Better Care. Healthier Pets.',
  ].join('\n');
  const html = demoConfirmationHtml({ greeting, intro, details, joinUrl: joinUrl?.href, joinLabel, walkthrough, reply });
  return sendClinicEmail({ email, senderName: 'VetIntel', subject: 'Your VetIntel Demo Is Confirmed', message, html });
}

async function sendClinicEmail({ email, senderName, subject, message, html, replyTo }) {
  if (process.env.BREVO_API_KEY) {
    const senderEmail = process.env.BREVO_SENDER_EMAIL || process.env.SENDER_EMAIL;
    if (!senderEmail) return { sent: false, reason: 'Brevo sender email is not configured.' };
    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': process.env.BREVO_API_KEY, accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ sender: { email: senderEmail, name: process.env.BREVO_SENDER_NAME || senderName },
          to: [{ email }], subject, textContent: message, htmlContent: html,
          ...(replyTo ? { replyTo: { email: replyTo } } : {}) }),
        signal: AbortSignal.timeout(15000),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) return { sent: false, reason: response.status === 403
        ? 'Brevo denied access. Check that this API key has permission to send transactional emails and that Brevo permits this server IP.'
        : response.status === 401 ? 'Brevo rejected the API key. Update BREVO_API_KEY in the backend .env.'
        : response.status === 429 ? 'Brevo is rate limiting requests. Please try again later.'
        : 'Brevo did not accept the email. Check the verified sender and account sending limits.' };
      return { sent: Boolean(payload.messageId), messageId: payload.messageId || null };
    } catch {
      return { sent: false, reason: 'Could not reach Brevo. Please try again.' };
    }
  }
  const transport = getTransport();
  if (!transport) return { sent: false, reason: 'Clinic email is not configured.' };
  const result = await transport.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email, subject, text: message, html, replyTo });
  const accepted = (result.accepted || []).some(value => String(value).toLowerCase() === email.toLowerCase());
  return { sent: accepted, messageId: result.messageId || null };
}
async function sendVerificationCode({ email, code, purpose = 'verification' }) {
  const subject = purpose === 'password_reset' ? 'Reset your VetIntel password' : 'Verify your VetIntel email';
  const text = purpose === 'password_reset'
    ? `Your VetIntel password reset code is ${code}.\n\nIt expires in 10 minutes. Enter it in the app to choose a new password.\nDo not share this code. If you did not request a password reset, ignore this email.`
    : `Your VetIntel verification code is ${code}.\n\nIt expires in 10 minutes. Enter it in the app to verify your email.\nDo not share this code. If you did not request an account, ignore this email.`;
  const html = verificationEmailHtml({ code, purpose });
  const logo = verificationLogoAttachment();
  if (process.env.BREVO_API_KEY) {
    const sender = process.env.BREVO_SENDER_EMAIL || process.env.SENDER_EMAIL;
    if (!sender) return { sent: false, reason: 'Brevo verification sender is not configured.', errorCode: 'email_sender_missing' };
    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: { email: sender, name: process.env.BREVO_SENDER_NAME || 'VetIntel' },
          to: [{ email }], subject, textContent: text, htmlContent: html, attachment: [{ name: 'vetintel-logo.png', content: logo.toString('base64'), contentId: 'vetintel-logo' }] }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.messageId) return { sent: true, messageId: result.messageId };
      const blockedIp = /unrecogni[sz]ed IP|unauthori[sz]ed IP/i.test(result.message || '');
      return { sent: false, status: response.status,
        errorCode: blockedIp ? 'email_ip_not_authorized' : response.status === 401 ? 'email_api_key_invalid'
          : response.status === 403 ? 'email_permission_denied' : response.status === 429 ? 'email_rate_limited' : 'email_provider_rejected',
        reason: blockedIp ? 'Brevo blocked this server IP. Authorize it in Brevo Security > Authorized IPs.'
          : response.status === 401 ? 'Brevo rejected the API key.'
          : response.status === 403 ? 'Brevo denied transactional-email access. Check API key permissions and sending activation.'
          : response.status === 429 ? 'Brevo rate limited the request.'
          : 'Brevo did not accept the email. Check sender verification and account sending limits.' };
    } catch { return { sent: false, reason: 'Could not reach Brevo.', errorCode: 'email_provider_unreachable' }; }
  }
  const transport = getTransport();
  if (!transport) return { sent: false, reason: 'Verification email is not configured.', errorCode: 'email_not_configured' };
  try {
    const result = await transport.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to: email, subject, text, html, attachments: [{ filename: 'vetintel-logo.png', content: logo, cid: 'vetintel-logo' }] });
    const sent = (result.accepted || []).some(value => String(value).toLowerCase() === email.toLowerCase());
    return { sent, messageId: result.messageId, ...(!sent && { reason: 'SMTP did not accept the verification email.', errorCode: 'email_provider_rejected' }) };
  } catch { return { sent: false, reason: 'Could not reach the verification email server.', errorCode: 'email_provider_unreachable' }; }
}
const sendPasswordResetCode = data => sendVerificationCode({ ...data, purpose: 'password_reset' });
async function sendApplicationInformationRequest({ email, applicantName, clinicName, reason, revisionUrl }) {
  const greeting = applicantName?.trim() ? `Hello, ${applicantName.trim()},` : 'Hello,';
  const intro = `We’re reviewing the VetIntel application for ${clinicName} and need the following information.`;
  const instructions = 'Open your application to make the requested changes and submit them to Super Admin for review. This link expires in seven days.';
  const message = [
    greeting, '', intro, '', 'What We Need From You', reason, '', instructions, revisionUrl,
    '', 'Thank you,', 'The VetIntel Team',
  ].join('\n');
  const html = brandedClinicEmailHtml({
    title: 'More Information Needed',
    footer: 'This email was sent regarding your VetIntel clinic application.',
    content: `
      <p style="margin:0 0 5px;"><strong>${escapeEmailHtml(greeting)}</strong></p>
      <p style="margin:0 0 16px;">${escapeEmailHtml(intro)}</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        <tr><td bgcolor="#c7eee5" style="padding:7px 13px;border-radius:9px;color:#0b4645;">
          <h2 style="margin:0;font-size:17px;">What We Need From You</h2>
        </td></tr>
        <tr><td bgcolor="#f0f8f6" style="padding:12px 13px;color:#252b2b;overflow-wrap:anywhere;">
          ${escapeEmailHtml(reason).replace(/\r\n|\r|\n/g, '<br>')}
        </td></tr>
      </table>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:16px;">
        <tr><td bgcolor="#005c56" align="center" style="border-radius:9px;">
          <a href="${escapeEmailHtml(revisionUrl)}" style="display:block;border:11px solid #005c56;border-radius:9px;color:#ffffff;font-size:17px;font-weight:bold;text-decoration:none;">Edit Your Application</a>
        </td></tr>
      </table>
      <p style="margin:10px 0;">${instructions}</p>
      <p style="margin:0 0 10px;">Thank you,</p>`,
  });
  return sendClinicEmail({
    email, senderName: 'VetIntel', subject: 'More information is needed for your VetIntel clinic application',
    message, html, replyTo: process.env.CLINIC_APPLICATION_REPLY_TO?.trim(),
  });
}

module.exports = {
  sendApplicationInformationRequest,
  sendOwnerCredentials,
  sendMessageNotification,
  sendPurchaseOrder,
  reminderEmailConfigured,
  sendClinicReminder,
  sendDemoSchedule,
  sendTwoFactorCode,
  sendTwoFactorSms,
  sendVerificationCode,
  sendPasswordResetCode,
};
