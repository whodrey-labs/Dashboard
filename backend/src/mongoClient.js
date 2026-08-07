import { MongoClient } from "mongodb";

const clients = new Map();

export async function getMongoClient(uri) {
  if (!clients.has(uri)) {
    clients.set(
      uri,
      MongoClient.connect(uri, {
        ignoreUndefined: true,
      }),
    );
  }

  try {
    return await clients.get(uri);
  } catch (error) {
    clients.delete(uri);
    throw error;
  }
}

export async function getMongoCollection({ uri, databaseName }, collectionName) {
  const client = await getMongoClient(uri);
  return client.db(databaseName).collection(collectionName);
}
