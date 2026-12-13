import nodemailer from 'nodemailer';

export function getEmailConfiguration(env = process.env) {
  const host = env.SMTP_HOST?.trim();
  const from = (env.SMTP_FROM || env.SMTP_USER || '').trim();
  const port = Number(env.SMTP_PORT || 587);
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASSWORD;
  const hasCompleteAuthentication = Boolean(user) === Boolean(pass);

  return {
    configured: Boolean(host && from && Number.isInteger(port) && port > 0 && hasCompleteAuthentication),
    host,
    from,
    port,
    secure: env.SMTP_SECURE === 'true',
    auth: user && pass ? { user, pass } : undefined
  };
}

export function createEmailNotifier(env = process.env, logger = console, createTransport = nodemailer.createTransport) {
  const configuration = getEmailConfiguration(env);
  let transporter;

  return {
    configured: configuration.configured,
    async send({ to, subject, text }) {
      if (!configuration.configured || !to) return false;
      try {
        if (!transporter) {
          transporter = createTransport({
            host: configuration.host,
            port: configuration.port,
            secure: configuration.secure,
            auth: configuration.auth,
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 30000
          });
        }
        await transporter.sendMail({
          from: configuration.from,
          to,
          subject,
          text
        });
        return true;
      } catch (error) {
        logger.error(`Email notification failed (${subject}):`, error);
        return false;
      }
    }
  }
}

const emailNotifier = createEmailNotifier();

export const emailNotificationsEnabled = emailNotifier.configured;
export const sendEmailNotification = emailNotifier.send;
