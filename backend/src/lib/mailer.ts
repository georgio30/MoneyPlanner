import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

let transporter: Transporter | null | undefined;

// Built on first use so tests and dev setups without SMTP never open a connection.
function getTransporter(): Transporter | null {
  if (transporter !== undefined) return transporter;
  const host = process.env.SMTP_HOST;
  if (!host) return (transporter = null);
  const port = Number(process.env.SMTP_PORT ?? 587);
  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
  });
  return transporter;
}

/**
 * Sends an email through the configured SMTP server. Without SMTP_HOST the
 * message is printed to the console instead, so flows like password reset
 * still work in local development.
 */
export async function sendMail(mail: Mail): Promise<void> {
  const t = getTransporter();
  if (!t) {
    if (process.env.MAIL_LOG !== 'off') {
      console.log(`[mail] SMTP not configured; would send to ${mail.to}\nSubject: ${mail.subject}\n${mail.text}`);
    }
    return;
  }
  await t.sendMail({ from: process.env.MAIL_FROM ?? 'Money Planner <no-reply@localhost>', ...mail });
}
