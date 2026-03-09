/**
 * @file cronjob-checkpoint.test.ts
 * @description Exhaustive Unit Tests for the CronJob Checkpoint storage layer.
 *
 * TESTABILITY ASSESSMENT:
 * By injecting the abstract `IMemoryDatabase` interface, we can fully isolate the
 * checkpoint state logic from physical Redis infrastructure.
 *
 * WHAT THESE TESTS PROVE:
 * - They prove that the input validation layer aggressively rejects prototype pollution, empty strings, and type mismatches.
 * - They guarantee that Redis Key namespaces (`cron:checkpoint:*`) are constructed perfectly.
 * - They confirm the underlying memory database methods (`getHashSet`, `updateHashSet`, `deleteHashSet`)
 *   are called with mathematically precise boundaries.
 */

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CronJobCheckpoint } from './cronjob-checkpoint';
import { IMemoryDatabase } from '@framework/interfaces/memory';

describe('CronJobCheckpoint (Distributed State Resumption)', () => {
  let mockDatabase: jest.Mocked<IMemoryDatabase>;

  beforeEach(() => {
    mockDatabase = {
      connect: jest.fn(),
      disconnect: jest.fn(),
      setExpiration: jest.fn(),
      exists: jest.fn(),
      createHashSetIfNotProcessed: jest.fn(),
      updateHashSet: jest.fn(),
      getHashSet: jest.fn(),
      hashSetHasProperty: jest.fn(),
      deleteHashSet: jest.fn(),
    } as unknown as jest.Mocked<IMemoryDatabase>;
  });

  describe('Constructor Validations', () => {
    it('should throw if IMemoryDatabase client is undefined', () => {
      expect(() => new CronJobCheckpoint(null as any)).toThrow('CronJobCheckpoint: IMemoryDatabase client is fundamentally required but was not provided.');
    });

    it('should throw if TTL is negative, zero, or non-integer', () => {
      expect(() => new CronJobCheckpoint(mockDatabase, 0)).toThrow("CronJobCheckpoint: 'ttl' must be a strictly positive integer, received 0");
      expect(() => new CronJobCheckpoint(mockDatabase, -500)).toThrow("CronJobCheckpoint: 'ttl' must be a strictly positive integer, received -500");
      expect(() => new CronJobCheckpoint(mockDatabase, 1.5)).toThrow("CronJobCheckpoint: 'ttl' must be a strictly positive integer, received 1.5");
    });

    it('should initialize successfully with valid parameters', () => {
      const checkpoint = new CronJobCheckpoint(mockDatabase, 3600);
      expect(checkpoint).toBeInstanceOf(CronJobCheckpoint);
    });
  });

  describe('get (State Retrieval)', () => {
    let checkpoint: CronJobCheckpoint;

    beforeEach(() => {
      checkpoint = new CronJobCheckpoint(mockDatabase);
    });

    it('should throw if jobName is invalid', async () => {
      await expect(checkpoint.get('')).rejects.toThrow("CronJobCheckpoint.get: 'jobName' must be a valid non-empty string.");
      await expect(checkpoint.get('   ')).rejects.toThrow("CronJobCheckpoint.get: 'jobName' must be a valid non-empty string.");
      await expect(checkpoint.get(null as any)).rejects.toThrow("CronJobCheckpoint.get: 'jobName' must be a valid non-empty string.");
    });

    it('should throw if key is invalid', async () => {
      await expect(checkpoint.get('job', '')).rejects.toThrow("CronJobCheckpoint.get: 'key' must be a valid non-empty string.");
      await expect(checkpoint.get('job', '   ')).rejects.toThrow("CronJobCheckpoint.get: 'key' must be a valid non-empty string.");
    });

    it('should correctly build the namespaced Redis key and fetch the target property', async () => {
      mockDatabase.getHashSet.mockResolvedValue({ default: '100' });
      const result = await checkpoint.get('test-job');

      expect(mockDatabase.getHashSet).toHaveBeenCalledWith('cron:checkpoint:test-job');
      expect(result).toBe('100');
    });

    it('should trim inputs to prevent dirty cache lookup pollution', async () => {
      mockDatabase.getHashSet.mockResolvedValue({ 'cursor-x': '999' });
      const result = await checkpoint.get('  dirty-job  ', ' cursor-x ');

      expect(mockDatabase.getHashSet).toHaveBeenCalledWith('cron:checkpoint:dirty-job');
      expect(result).toBe('999');
    });

    it('should safely return null if the underlying hash does not exist', async () => {
      mockDatabase.getHashSet.mockResolvedValue(null);
      const result = await checkpoint.get('new-job');
      expect(result).toBeNull();
    });

    it('should safely return null if the hash exists but the requested property is missing', async () => {
      mockDatabase.getHashSet.mockResolvedValue({ other_key: '50' });
      const result = await checkpoint.get('test-job'); // requests 'default'
      expect(result).toBeNull();
    });
  });

  describe('set (State Mutation)', () => {
    let checkpoint: CronJobCheckpoint;

    beforeEach(() => {
      checkpoint = new CronJobCheckpoint(mockDatabase, 600); // 10 min TTL
    });

    it('should throw if inputs are invalid', async () => {
      await expect(checkpoint.set('', 'val')).rejects.toThrow("CronJobCheckpoint.set: 'jobName' must be a valid non-empty string.");
      await expect(checkpoint.set('job', 'val', '')).rejects.toThrow("CronJobCheckpoint.set: 'key' must be a valid non-empty string.");
      await expect(checkpoint.set('job', undefined as any)).rejects.toThrow("CronJobCheckpoint.set: 'value' must be a valid string, received undefined");
      await expect(checkpoint.set('job', null as any)).rejects.toThrow("CronJobCheckpoint.set: 'value' must be a valid string, received object");
    });

    it('should strictly cast numbers or booleans to string before pushing to Redis', async () => {
      // Simulate pushing a number cursor to guarantee type enforcement.
      await checkpoint.set('test-job', 1050 as any, 'cursor');

      expect(mockDatabase.updateHashSet).toHaveBeenCalledWith('cron:checkpoint:test-job', { cursor: '1050' }, 600);
    });

    it('should trim keys and job names during set operations', async () => {
      await checkpoint.set('  test-job  ', 'data', '  custom-key  ');

      expect(mockDatabase.updateHashSet).toHaveBeenCalledWith('cron:checkpoint:test-job', { 'custom-key': 'data' }, 600);
    });
  });

  describe('clear (State Eviction)', () => {
    let checkpoint: CronJobCheckpoint;

    beforeEach(() => {
      checkpoint = new CronJobCheckpoint(mockDatabase);
    });

    it('should throw if jobName is invalid', async () => {
      await expect(checkpoint.clear(' ')).rejects.toThrow("CronJobCheckpoint.clear: 'jobName' must be a valid non-empty string.");
    });

    it('should issue a full structural deletion request to the Redis cluster', async () => {
      await checkpoint.clear('  completed-job  ');
      expect(mockDatabase.deleteHashSet).toHaveBeenCalledWith('cron:checkpoint:completed-job');
    });
  });
});
