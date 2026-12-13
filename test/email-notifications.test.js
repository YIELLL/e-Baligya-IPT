import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEmailNotifier, getEmailConfiguration } from '../server/email-notifications.js';

const smtpEnvironment = {
  SMTP_HOST: 'smtp.example.test',
  SMTP_PORT: '587',
  SMTP_FROM: 'store@example.test',
  SMTP_USER: 'smtp-user',
  SMTP_PASSWORD: 'smtp-password'
};

test('email configuration requires a host, sender, valid port, and complete credentials', () => {
  assert.equal(getEmailConfiguration(smtpEnvironment).configured, true);
  assert.equal(getEmailConfiguration({ ...smtpEnvironment, SMTP_PASSWORD: '' }).configured, false);
  assert.equal(getEmailConfiguration({ ...smtpEnvironment, SMTP_PORT: 'invalid' }).configured, false);
  assert.equal(getEmailConfiguration({
    ...smtpEnvironment,
    SMTP_FROM: '',
    SMTP_USER: '',
    SMTP_PASSWORD: ''
  }).configured, false);
});

test('email notifier sends configured plain-text email through SMTP', async () => {
  const sentMessages = [];
  let transportOptions;
  const notifier = createEmailNotifier(smtpEnvironment, console, (options) => {
    transportOptions = options;
    return { sendMail: async (message) => sentMessages.push(message) };
  });

  assert.equal(await notifier.send({
    to: 'customer@example.test',
    subject: 'Order update',
    text: 'Your order has shipped.'
  }), true);
  assert.deepEqual(transportOptions, {
    host: 'smtp.example.test',
    port: 587,
    secure: false,
    auth: { user: 'smtp-user', pass: 'smtp-password' },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 30000
  });
  assert.deepEqual(sentMessages, [{
    from: 'store@example.test',
    to: 'customer@example.test',
    subject: 'Order update',
    text: 'Your order has shipped.'
  }]);
});

test('email notifier skips unconfigured delivery and reports SMTP failures', async () => {
  const errors = [];
  const disabled = createEmailNotifier({}, console, () => {
    throw new Error('A disabled notifier must not create a transport.');
  });
  assert.equal(await disabled.send({ to: 'customer@example.test', subject: 'x', text: 'y' }), false);

  const failing = createEmailNotifier(smtpEnvironment, {
    error: (...args) => errors.push(args)
  }, () => ({
    sendMail: async () => {
      throw new Error('SMTP unavailable');
    }
  }));
  assert.equal(await failing.send({ to: 'customer@example.test', subject: 'Order update', text: 'Try again.' }), false);
  assert.equal(errors.length, 1);
  assert.match(errors[0][0], /Email notification failed/);
});
