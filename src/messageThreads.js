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
