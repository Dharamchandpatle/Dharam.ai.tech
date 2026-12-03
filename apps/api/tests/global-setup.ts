import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    mongoUri: string;
  }
}

let mongo: MongoMemoryReplSet | undefined;

/** One ephemeral MongoDB for the whole run; each test file uses its own database. */
export async function setup(project: TestProject) {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  project.provide('mongoUri', mongo.getUri());
}

export async function teardown() {
  await mongo?.stop();
}
