const { createClient } = require('redis');

let client = null;
let subscriber = null;

const getClient = async () => {
  if (!client) {
    client = createClient({ url: process.env.REDIS_URL });
    client.on('error', (err) => console.error('Redis client error:', err.message));
    client.on('reconnecting', () => console.warn('Redis reconnecting...'));
    await client.connect();
    console.log('✅ Redis connected');
  }
  return client;
};

const getSubscriber = async () => {
  if (!subscriber) {
    subscriber = createClient({ url: process.env.REDIS_URL });
    subscriber.on('error', (err) => console.error('Redis subscriber error:', err.message));
    await subscriber.connect();
  }
  return subscriber;
};

const disconnect = async () => {
  if (client) await client.quit();
  if (subscriber) await subscriber.quit();
};

module.exports = { getClient, getSubscriber, disconnect };
