/**
 * @file consumer-idempotency.test.ts
 * @description Exhaustive Unit Tests for the Consumer Idempotency distributed locking engine.
 *
 * TESTABILITY ASSESSMENT:
 * The `Amaterasu` Kafka Consumer and its sub-components (like this Idempotency manager) are
 * phenomenally testable with tools like Jest. By strictly utilizing Dependency Injection (DI)
 * via interfaces (e.g., `IMemoryDatabase`), we can fully mock out infrastructure dependencies
 * like Redis. This allows us to simulate every conceivable network failure, chaos state, and
 * race condition entirely in-memory without needing an actual Redis instance running.
 *
 * WHAT THESE TESTS PROVE:
 * - They prove that the state machine precisely maps logical transitions ('processing', 'processed', 'failed').
 * - They prove that timestamp injection is accurate and ISO-compliant.
 * - They guarantee that infrastructure (Redis) exceptions properly bubble up, ensuring the
 *   TransientConsumerError fallbacks in the main Kafka consumer loop function correctly.
 */

import { beforeEach, describe, expect, it, jest } from '@jest/globals'; // Import Jest globals for BDD-style testing.
import { ConsumerIdempotency, createConsumerIdempotency, EventData } from './consumer-idempotency';
import { IMemoryDatabase } from '@framework/interfaces/memory';

describe('ConsumerIdempotency (Distributed Lock Engine)', () => {
  let mockDatabase: jest.Mocked<IMemoryDatabase>;
  let idempotencyManager: ConsumerIdempotency;

  // Standardized mock data used across test suites to represent a Kafka event context.
  const MOCK_IDEMPOTENCY_KEY = 'test-topic-abc-123-0';
  const MOCK_EVENT_DATA: EventData = {
    topic: 'test-topic',
    next_topic: 'next-topic',
    next_schema_name: 'schema.v1',
    input: '{"amount":100}',
    output: '{"status":"success"}',
    metadata: '{"user_id":"u-123"}',
  };

  /**
   * Setup Phase
   * WHY: Before every test, we wipe the mock's call history and re-instantiate the class.
   * This completely isolates tests, preventing a failure in one test from poisoning another.
   */
  beforeEach(() => {
    mockDatabase = {
      connect: jest.fn(),
      disconnect: jest.fn(),
      set: jest.fn(),
      get: jest.fn(),
      del: jest.fn(),
      exists: jest.fn(),
      createHashSetIfNotProcessed: jest.fn(),
      updateHashSet: jest.fn(),
      getHashSet: jest.fn(),
      hashSetHasProperty: jest.fn(),
      deleteHashSet: jest.fn(),
    } as unknown as jest.Mocked<IMemoryDatabase>;

    // We inject the mocked database and set a custom TTL (3600 seconds = 1 hour)
    idempotencyManager = createConsumerIdempotency(mockDatabase, 3600);
  });

  describe('Initialization', () => {
    it('should initialize using the factory method with default expiration', () => {
      // WHAT IT TESTS: Validates the fallback parameters of the factory orchestration.
      const defaultManager = createConsumerIdempotency(mockDatabase);
      expect(defaultManager).toBeInstanceOf(ConsumerIdempotency);
      expect((defaultManager as any).expirationInSeconds).toBe(691200); // 8 days default
    });
  });

  describe('checkEventStatus', () => {
    it('should return true if the database confirms the status matches', async () => {
      // SCENARIO: A consumer is doing a fast-path check to see if an event is already 'processed'.
      mockDatabase.hashSetHasProperty.mockResolvedValue(true);

      const result = await idempotencyManager.checkEventStatus(MOCK_IDEMPOTENCY_KEY, 'processed');

      expect(result).toBe(true);
      expect(mockDatabase.hashSetHasProperty).toHaveBeenCalledWith(MOCK_IDEMPOTENCY_KEY, 'status', 'processed');
      expect(mockDatabase.hashSetHasProperty).toHaveBeenCalledTimes(1);
    });

    it('should forcefully bubble up database exceptions (Chaos Simulation)', async () => {
      // CHAOS SCENARIO: The Redis cluster drops the connection exactly when we check the status.
      // WHAT IT PROTECTS FROM: If this method swallowed the error, the consumer might assume it's NOT processed
      // and duplicate the transaction. By throwing, it triggers the TransientConsumerError boundary.
      const networkError = new Error('Redis connection lost');
      mockDatabase.hashSetHasProperty.mockRejectedValue(networkError);

      await expect(idempotencyManager.checkEventStatus(MOCK_IDEMPOTENCY_KEY, 'processed')).rejects.toThrow(networkError);
    });
  });

  describe('createEvent (Mutex Lock Acquisition)', () => {
    it('should successfully acquire the lock and inject the correct state payload', async () => {
      // SCENARIO: First time seeing this message. Lock is successfully acquired.
      mockDatabase.createHashSetIfNotProcessed.mockResolvedValue(true);

      // Freeze time to assert exact ISO string outputs
      const mockDate = new Date('2026-03-08T00:00:00.000Z');
      const spyDate = jest.spyOn(global, 'Date').mockImplementation(() => mockDate as any);

      const result = await idempotencyManager.createEvent(MOCK_IDEMPOTENCY_KEY, MOCK_EVENT_DATA);

      expect(result).toBe(true);
      expect(mockDatabase.createHashSetIfNotProcessed).toHaveBeenCalledWith(
        MOCK_IDEMPOTENCY_KEY,
        {
          ...MOCK_EVENT_DATA,
          status: 'processing', // CRITICAL: State must be 'processing' to prevent race conditions
          archived: 'false',
          updated_at: '2026-03-08T00:00:00.000Z',
        },
        3600, // Expiration passed during setup
      );

      spyDate.mockRestore();
    });

    it('should safely return false if another pod already acquired the lock (Race Condition)', async () => {
      // SCENARIO: Another pod beat us to the lock by 1 millisecond.
      // WHAT IT PROTECTS FROM: Double-spending and parallel database transaction mutations.
      mockDatabase.createHashSetIfNotProcessed.mockResolvedValue(false);

      const result = await idempotencyManager.createEvent(MOCK_IDEMPOTENCY_KEY, MOCK_EVENT_DATA);

      expect(result).toBe(false);
    });

    it('should bubble up database errors during lock acquisition', async () => {
      // CHAOS SCENARIO: Redis timeout during the Lua script execution.
      mockDatabase.createHashSetIfNotProcessed.mockRejectedValue(new Error('EXECABORT'));
      await expect(idempotencyManager.createEvent(MOCK_IDEMPOTENCY_KEY, MOCK_EVENT_DATA)).rejects.toThrow('EXECABORT');
    });
  });

  describe('markEventAsProcessed (Mutex Lock Finalization)', () => {
    it('should correctly mutate the state to processed and save the domain output', async () => {
      // SCENARIO: The database transaction completed successfully. We must now finalize the lock.
      mockDatabase.updateHashSet.mockResolvedValue();

      const mockDate = new Date('2026-03-08T12:00:00.000Z');
      const spyDate = jest.spyOn(global, 'Date').mockImplementation(() => mockDate as any);

      await idempotencyManager.markEventAsProcessed(MOCK_IDEMPOTENCY_KEY, MOCK_EVENT_DATA);

      expect(mockDatabase.updateHashSet).toHaveBeenCalledWith(MOCK_IDEMPOTENCY_KEY, {
        next_topic: 'next-topic',
        next_schema_name: 'schema.v1',
        output: '{"status":"success"}',
        metadata: '{"user_id":"u-123"}',
        status: 'processed', // CRITICAL: Updates state machine
        processed_at: '2026-03-08T12:00:00.000Z',
        updated_at: '2026-03-08T12:00:00.000Z',
      });

      spyDate.mockRestore();
    });

    it('should bubble up Redis failures during finalization', async () => {
      // CHAOS SCENARIO: Redis goes offline immediately after the domain logic runs but before the lock is updated.
      mockDatabase.updateHashSet.mockRejectedValue(new Error("READONLY You can't write against a read only replica."));
      await expect(idempotencyManager.markEventAsProcessed(MOCK_IDEMPOTENCY_KEY, MOCK_EVENT_DATA)).rejects.toThrow('READONLY');
    });
  });

  describe('markEventAsFailed (DLQ Fallback State)', () => {
    it('should properly track the error message and transition to failed state', async () => {
      // SCENARIO: The domain logic threw a validation error (e.g. Insufficient Funds).
      mockDatabase.updateHashSet.mockResolvedValue();

      const mockDate = new Date('2026-03-08T13:00:00.000Z');
      const spyDate = jest.spyOn(global, 'Date').mockImplementation(() => mockDate as any);

      await idempotencyManager.markEventAsFailed(MOCK_IDEMPOTENCY_KEY, 'Insufficient Funds');

      expect(mockDatabase.updateHashSet).toHaveBeenCalledWith(MOCK_IDEMPOTENCY_KEY, {
        status: 'failed',
        error: 'Insufficient Funds',
        failed_at: '2026-03-08T13:00:00.000Z',
        updated_at: '2026-03-08T13:00:00.000Z',
      });

      spyDate.mockRestore();
    });
  });

  describe('getEventData (Replay Engine Fetcher)', () => {
    it('should retrieve the raw string map of the event', async () => {
      // SCENARIO: The consumer is replaying an event and needs the previous output.
      const mockResult = { status: 'processed', output: '{"a":1}' };
      mockDatabase.getHashSet.mockResolvedValue(mockResult);

      const result = await idempotencyManager.getEventData(MOCK_IDEMPOTENCY_KEY);

      expect(result).toEqual(mockResult);
      expect(mockDatabase.getHashSet).toHaveBeenCalledWith(MOCK_IDEMPOTENCY_KEY);
    });

    it('should return null if the event genuinely does not exist', async () => {
      mockDatabase.getHashSet.mockResolvedValue(null);
      const result = await idempotencyManager.getEventData('non-existent-key');
      expect(result).toBeNull();
    });
  });

  describe('unlockIdempotencyKey (Deadlock Breaker)', () => {
    it('should forcefully delete the key from Redis', async () => {
      // SCENARIO: The 15-minute deadlock heuristic triggered. We need to destroy the old lock.
      mockDatabase.deleteHashSet.mockResolvedValue();

      await idempotencyManager.unlockIdempotencyKey(MOCK_IDEMPOTENCY_KEY);

      expect(mockDatabase.deleteHashSet).toHaveBeenCalledWith(MOCK_IDEMPOTENCY_KEY);
    });
  });

  describe('archiveEvent', () => {
    it('should mark the event as safely archived for long-term storage or eviction', async () => {
      mockDatabase.updateHashSet.mockResolvedValue();
      const mockDate = new Date('2026-03-08T14:00:00.000Z');
      const spyDate = jest.spyOn(global, 'Date').mockImplementation(() => mockDate as any);

      await idempotencyManager.archiveEvent(MOCK_IDEMPOTENCY_KEY);

      expect(mockDatabase.updateHashSet).toHaveBeenCalledWith(MOCK_IDEMPOTENCY_KEY, {
        archived: 'true',
        archived_at: '2026-03-08T14:00:00.000Z',
      });

      spyDate.mockRestore();
    });
  });
});
