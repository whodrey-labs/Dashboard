import { ObjectId } from "mongodb";
import { isDeepStrictEqual } from "node:util";
import { getMongoCollection } from "./mongoClient.js";

const SCHEMA_VERSION = 1;

function createHttpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function getJournalIdentity(journal) {
  const { year, weekNumber } = journal ?? {};

  if (
    !Number.isInteger(year) ||
    year < 1900 ||
    year > 3000 ||
    !Number.isInteger(weekNumber) ||
    weekNumber < 1 ||
    weekNumber > 53
  ) {
    throw createHttpError(
      400,
      "A journal must include a valid ISO week year and week number.",
    );
  }

  return { year, weekNumber };
}

function sanitizeJournal(journal) {
  if (!journal || typeof journal !== "object" || Array.isArray(journal)) {
    throw createHttpError(400, "A journal must be an object.");
  }

  getJournalIdentity(journal);

  if (
    typeof journal.name !== "string" ||
    !journal.name.trim() ||
    !journal.content ||
    typeof journal.content !== "object" ||
    Array.isArray(journal.content)
  ) {
    throw createHttpError(400, "A journal must include a name and content.");
  }

  const { _id, id, updatedAt, schemaVersion, ...data } = journal;

  return data;
}

function withoutServerMetadata(journal) {
  const { _id, id, updatedAt, schemaVersion, ...data } = journal;
  return data;
}

function serializeJournal(journal) {
  const { _id, ...data } = journal;

  return {
    ...data,
    id: _id.toString(),
  };
}

export class JournalRepository {
  constructor({ uri, databaseName, journalsCollection }) {
    this.mongo = { uri, databaseName };
    this.collectionName = journalsCollection;
    this.indexPromise = null;
  }

  async collection() {
    return getMongoCollection(this.mongo, this.collectionName);
  }

  async ensureIndexes() {
    if (!this.indexPromise) {
      this.indexPromise = this.collection().then(function (collection) {
        return collection.createIndex(
          { year: 1, weekNumber: 1 },
          { name: "journal_iso_week", unique: true },
        );
      });
    }

    return this.indexPromise;
  }

  async list() {
    await this.ensureIndexes();
    const collection = await this.collection();
    const journals = await collection
      .find({})
      .sort({ year: -1, weekNumber: -1 })
      .toArray();

    return journals.map(serializeJournal);
  }

  async findById(id) {
    if (!ObjectId.isValid(id)) {
      return null;
    }

    const collection = await this.collection();
    const journal = await collection.findOne({ _id: new ObjectId(id) });
    return journal ? serializeJournal(journal) : null;
  }

  async create(journal) {
    await this.ensureIndexes();
    const collection = await this.collection();
    const data = sanitizeJournal(journal);
    const { createdAt, ...journalData } = data;
    const now = new Date().toISOString();
    const identity = getJournalIdentity(data);
    const result = await collection.findOneAndUpdate(
      identity,
      {
        $set: {
          ...journalData,
          updatedAt: now,
          schemaVersion: SCHEMA_VERSION,
        },
        $setOnInsert: {
          createdAt: createdAt ?? now,
        },
      },
      { upsert: true, returnDocument: "after" },
    );

    return serializeJournal(result);
  }

  async update(id, journal) {
    if (!ObjectId.isValid(id)) {
      throw createHttpError(400, "Invalid journal id.");
    }

    await this.ensureIndexes();
    const collection = await this.collection();
    const data = sanitizeJournal(journal);
    const { createdAt, ...journalData } = data;
    const result = await collection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      {
        $set: {
          ...journalData,
          updatedAt: new Date().toISOString(),
          schemaVersion: SCHEMA_VERSION,
        },
      },
      { returnDocument: "after" },
    );

    return result ? serializeJournal(result) : null;
  }

  async delete(id) {
    if (!ObjectId.isValid(id)) {
      throw createHttpError(400, "Invalid journal id.");
    }

    const collection = await this.collection();
    const result = await collection.deleteOne({ _id: new ObjectId(id) });
    return result.deletedCount > 0;
  }

  async import(journals) {
    if (!Array.isArray(journals)) {
      throw createHttpError(400, "The journals field must be an array.");
    }

    await this.ensureIndexes();
    const collection = await this.collection();
    const counts = { imported: 0, updated: 0, skipped: 0, failed: 0 };

    for (const journal of journals) {
      try {
        const data = sanitizeJournal(journal);
        const identity = getJournalIdentity(data);
        const existing = await collection.findOne(identity);

        if (!existing) {
          const now = new Date().toISOString();
          await collection.insertOne({
            ...data,
            createdAt: data.createdAt ?? now,
            updatedAt: now,
            schemaVersion: SCHEMA_VERSION,
          });
          counts.imported += 1;
          continue;
        }

        if (isDeepStrictEqual(withoutServerMetadata(existing), data)) {
          counts.skipped += 1;
          continue;
        }

        const { createdAt, ...journalData } = data;
        await collection.updateOne(
          { _id: existing._id },
          {
            $set: {
              ...journalData,
              updatedAt: new Date().toISOString(),
              schemaVersion: SCHEMA_VERSION,
            },
          },
        );
        counts.updated += 1;
      } catch (error) {
        counts.failed += 1;
      }
    }

    return counts;
  }
}
