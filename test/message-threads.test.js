import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupSellerCustomerAccounts, groupSupportAccounts } from '../src/messageThreads.js';

test('support history is grouped into one inbox entry per user account', () => {
  const supportAccounts = groupSupportAccounts([
    {
      id: 'ticket-a',
      threadId: 'ticket-a',
      senderUserId: 'customer-1',
      senderRole: 'customer',
      senderName: 'Customer One',
      senderEmail: 'customer-one@example.test',
      subject: 'Order question',
      message: 'Where is my order?',
      readAt: null,
      createdAt: '2026-01-01T10:00:00.000Z'
    },
    {
      id: 'reply-a',
      threadId: 'ticket-a',
      senderUserId: 'admin-1',
      senderRole: 'admin',
      senderName: 'Admin',
      senderEmail: 'admin@example.test',
      subject: 'Order question',
      message: 'We are checking.',
      readAt: null,
      createdAt: '2026-01-01T10:05:00.000Z'
    },
    {
      id: 'ticket-b',
      threadId: 'ticket-b',
      senderUserId: 'customer-1',
      senderRole: 'customer',
      senderName: 'Customer One',
      senderEmail: 'customer-one@example.test',
      subject: 'Address update',
      message: 'Please update my address.',
      readAt: null,
      createdAt: '2026-01-02T10:00:00.000Z'
    },
    {
      id: 'ticket-c',
      threadId: 'ticket-c',
      senderUserId: 'customer-2',
      senderRole: 'customer',
      senderName: 'Customer Two',
      senderEmail: 'customer-two@example.test',
      subject: 'Product question',
      message: 'Is this available?',
      readAt: null,
      createdAt: '2026-01-03T10:00:00.000Z'
    }
  ]);

  assert.equal(supportAccounts.length, 2);
  assert.equal(supportAccounts[1].accountId, 'user:customer-1');
  assert.equal(supportAccounts[1].threads.length, 2);
  assert.deepEqual(supportAccounts[1].threads.map((thread) => thread.threadId), ['ticket-b', 'ticket-a']);
  assert.equal(supportAccounts[1].unreadCount, 2);
});

test('seller conversations are grouped under each customer and sorted by recent activity', () => {
  const accounts = groupSellerCustomerAccounts([
    {
      id: 'thread-a-message',
      threadId: 'thread-a',
      customerUserId: 'customer-1',
      senderRole: 'customer',
      senderName: 'Customer One',
      senderEmail: 'customer-one@example.test',
      productName: 'Mango Tart',
      message: 'Is this available?',
      readAt: null,
      createdAt: '2026-01-01T10:00:00.000Z'
    },
    {
      id: 'thread-a-reply',
      threadId: 'thread-a',
      customerUserId: 'customer-1',
      senderRole: 'seller',
      senderName: 'Seller',
      senderEmail: 'seller@example.test',
      productName: 'Mango Tart',
      message: 'Yes, it is.',
      readAt: null,
      createdAt: '2026-01-01T10:05:00.000Z'
    },
    {
      id: 'thread-b-message',
      threadId: 'thread-b',
      customerUserId: 'customer-1',
      senderRole: 'customer',
      senderName: 'Customer One',
      senderEmail: 'customer-one@example.test',
      productName: 'Ube Polvoron',
      message: 'Do you ship this?',
      readAt: null,
      createdAt: '2026-01-02T10:00:00.000Z'
    },
    {
      id: 'thread-c-message',
      threadId: 'thread-c',
      customerUserId: 'customer-2',
      senderRole: 'customer',
      senderName: 'Customer Two',
      senderEmail: 'customer-two@example.test',
      productName: 'Pili Nuts',
      message: 'Is this available?',
      readAt: null,
      createdAt: '2026-01-03T10:00:00.000Z'
    }
  ]);

  assert.equal(accounts.length, 2);
  assert.equal(accounts[0].accountId, 'user:customer-2');
  assert.equal(accounts[1].accountId, 'user:customer-1');
  assert.deepEqual(accounts[1].threads.map((thread) => thread.threadId), ['thread-b', 'thread-a']);
  assert.equal(accounts[1].unreadCount, 2);
});
