import { createTransport, type Transporter } from "nodemailer";

/**
 * Mail through Cloudflare Email Sending. Off until its token is in the environment. The plan includes 3,000 a month for
 * all the sites of the account, so each use has its own daily cap (see `takeDaily`).
 */
export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

/** Where people write to us, and the sender of every mail. */
export const supportAddress = (): string => process.env.SUPPORT_EMAIL || "warframe@digitalshopuy.com";

const token = (): string => process.env.CLOUDFLARE_EMAIL_SENDING_TOKEN || "";
export const mailEnabled = (): boolean => !!token();

let transport: Transporter | null = null;

export async function sendMail(mail: Mail): Promise<void> {
  if (!mailEnabled()) throw new Error("mail is off");
  transport ??= createTransport({
    host: "smtp.mx.cloudflare.net",
    port: 465,
    secure: true,
    auth: { user: "api_token", pass: token() },
    connectionTimeout: 15_000,
    socketTimeout: 30_000,
  });
  await transport.sendMail({ from: { name: "Warframe Market Analytics", address: supportAddress() }, ...mail });
}

export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
