export function groupMessageThreads(messages, currentRole) {
  const threadsById = new Map();
  for (const message of messages) {
    const threadId = message.threadId || message.id;
    const thread = threadsById.get(threadId) || {
      threadId,
      messages: [],
      unreadCount: 0
    };
    thread.messages.push(message);
    if (message.senderRole !== currentRole && !message.readAt) thread.unreadCount += 1;
    threadsById.set(threadId, thread);
  }

  return [...threadsById.values()]
    .map((thread) => {
      thread.messages.sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt));
      thread.lastMessage = thread.messages[thread.messages.length - 1];
      return thread;
    })
    .sort((left, right) => Date.parse(right.lastMessage.createdAt) - Date.parse(left.lastMessage.createdAt));
}

export function groupSupportAccounts(messages) {
  const accountsById = new Map();
  for (const thread of groupMessageThreads(messages, 'admin')) {
    const requesterMessage = thread.messages.find((message) => ['customer', 'seller'].includes(message.senderRole));
    if (!requesterMessage) continue;

    const accountId = requesterMessage.senderUserId
      ? `user:${requesterMessage.senderUserId}`
      : `guest:${requesterMessage.senderEmail?.trim().toLowerCase() || thread.threadId}`;
    const account = accountsById.get(accountId) || {
      accountId,
      senderUserId: requesterMessage.senderUserId || null,
      senderName: requesterMessage.senderName,
      senderEmail: requesterMessage.senderEmail,
      senderRole: requesterMessage.senderRole,
      threads: [],
      unreadCount: 0,
      lastMessage: null
    };

    account.threads.push(thread);
    account.unreadCount += thread.unreadCount;
    if (!account.lastMessage || Date.parse(thread.lastMessage.createdAt) > Date.parse(account.lastMessage.createdAt)) {
      account.lastMessage = thread.lastMessage;
    }
    accountsById.set(accountId, account);
  }

  return [...accountsById.values()]
    .map((account) => ({
      ...account,
      threads: account.threads.sort((left, right) =>
        Date.parse(right.lastMessage.createdAt) - Date.parse(left.lastMessage.createdAt)
      )
    }))
    .sort((left, right) =>
      Date.parse(right.lastMessage.createdAt) - Date.parse(left.lastMessage.createdAt)
    );
}

export function groupSellerCustomerAccounts(messages) {
  const accountsById = new Map();
  for (const thread of groupMessageThreads(messages, 'seller')) {
    const customerMessage = thread.messages.find((message) => message.senderRole === 'customer');
    if (!customerMessage) continue;

    const customerUserId = thread.messages.find((message) => message.customerUserId)?.customerUserId;
    const accountId = customerUserId
      ? `user:${customerUserId}`
      : `guest:${customerMessage.senderEmail?.trim().toLowerCase() || thread.threadId}`;
    const account = accountsById.get(accountId) || {
      accountId,
      senderUserId: customerUserId || null,
      senderName: customerMessage.senderName,
      senderEmail: customerMessage.senderEmail,
      threads: [],
      unreadCount: 0,
      lastMessage: null
    };

    account.threads.push(thread);
    account.unreadCount += thread.unreadCount;
    if (!account.lastMessage || Date.parse(thread.lastMessage.createdAt) > Date.parse(account.lastMessage.createdAt)) {
      account.lastMessage = thread.lastMessage;
    }
    accountsById.set(accountId, account);
  }

  return [...accountsById.values()]
    .map((account) => ({
      ...account,
      threads: account.threads.sort((left, right) =>
        Date.parse(right.lastMessage.createdAt) - Date.parse(left.lastMessage.createdAt)
      )
    }))
    .sort((left, right) =>
      Date.parse(right.lastMessage.createdAt) - Date.parse(left.lastMessage.createdAt)
    );
}
