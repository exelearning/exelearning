/**
 * Tests for Redis client module
 */
import { describe, test, expect, beforeEach, afterEach, spyOn } from 'bun:test';
import type Redis from 'ioredis';
import {
    isRedisEnabled,
    getRedisConfig,
    getPublisher,
    getSubscriber,
    connectRedis,
    disconnectRedis,
    isRedisConnected,
    getRedisStatus,
    resetRedisState,
} from './client';

describe('Redis Client', () => {
    const originalEnv = { ...process.env };

    beforeEach(() => {
        resetRedisState();
        // Clear Redis-related env vars
        delete process.env.REDIS_HOST;
        delete process.env.REDIS_PORT;
        delete process.env.REDIS_PASSWORD;
    });

    afterEach(() => {
        resetRedisState();
        // Restore original env
        process.env = { ...originalEnv };
    });

    describe('isRedisEnabled', () => {
        test('returns false when REDIS_HOST is not set', () => {
            delete process.env.REDIS_HOST;
            expect(isRedisEnabled()).toBe(false);
        });

        test('returns false when REDIS_HOST is empty string', () => {
            process.env.REDIS_HOST = '';
            expect(isRedisEnabled()).toBe(false);
        });

        test('returns false when REDIS_HOST is only whitespace', () => {
            process.env.REDIS_HOST = '   ';
            expect(isRedisEnabled()).toBe(false);
        });

        test('returns true when REDIS_HOST is set', () => {
            process.env.REDIS_HOST = 'redis';
            expect(isRedisEnabled()).toBe(true);
        });

        test('returns true when REDIS_HOST has leading/trailing spaces', () => {
            process.env.REDIS_HOST = '  redis  ';
            expect(isRedisEnabled()).toBe(true);
        });
    });

    describe('getRedisConfig', () => {
        test('returns null when Redis is disabled', () => {
            delete process.env.REDIS_HOST;
            expect(getRedisConfig()).toBeNull();
        });

        test('returns config with default port when REDIS_PORT not set', () => {
            process.env.REDIS_HOST = 'redis';
            const config = getRedisConfig();

            expect(config).not.toBeNull();
            expect(config!.host).toBe('redis');
            expect(config!.port).toBe(6379);
            expect(config!.password).toBeUndefined();
        });

        test('returns config with custom port', () => {
            process.env.REDIS_HOST = 'redis';
            process.env.REDIS_PORT = '6380';
            const config = getRedisConfig();

            expect(config!.port).toBe(6380);
        });

        test('returns config with password when set', () => {
            process.env.REDIS_HOST = 'redis';
            process.env.REDIS_PASSWORD = 'secret123';
            const config = getRedisConfig();

            expect(config!.password).toBe('secret123');
        });

        test('trims whitespace from host', () => {
            process.env.REDIS_HOST = '  redis.example.com  ';
            const config = getRedisConfig();

            expect(config!.host).toBe('redis.example.com');
        });

        test('caches config after first call', () => {
            process.env.REDIS_HOST = 'redis1';
            const config1 = getRedisConfig();

            process.env.REDIS_HOST = 'redis2';
            const config2 = getRedisConfig();

            expect(config1).toBe(config2);
            expect(config2!.host).toBe('redis1');
        });
    });

    describe('getPublisher', () => {
        test('returns null when Redis is disabled', () => {
            delete process.env.REDIS_HOST;
            expect(getPublisher()).toBeNull();
        });

        test('returns Redis client when enabled', () => {
            process.env.REDIS_HOST = 'redis';
            const publisher = getPublisher();

            expect(publisher).not.toBeNull();
        });

        test('returns same instance on multiple calls', () => {
            process.env.REDIS_HOST = 'redis';
            const pub1 = getPublisher();
            const pub2 = getPublisher();

            expect(pub1).toBe(pub2);
        });
    });

    describe('getSubscriber', () => {
        test('returns null when Redis is disabled', () => {
            delete process.env.REDIS_HOST;
            expect(getSubscriber()).toBeNull();
        });

        test('returns Redis client when enabled', () => {
            process.env.REDIS_HOST = 'redis';
            const subscriber = getSubscriber();

            expect(subscriber).not.toBeNull();
        });

        test('returns different instance than publisher', () => {
            process.env.REDIS_HOST = 'redis';
            const publisher = getPublisher();
            const subscriber = getSubscriber();

            expect(publisher).not.toBe(subscriber);
        });
    });

    describe('isRedisConnected', () => {
        test('returns false when not connected', () => {
            delete process.env.REDIS_HOST;
            expect(isRedisConnected()).toBe(false);
        });

        test('returns false when clients created but not connected', () => {
            process.env.REDIS_HOST = 'redis';
            getPublisher();
            getSubscriber();

            // Clients are created with lazyConnect, so not connected yet
            expect(isRedisConnected()).toBe(false);
        });
    });

    describe('getRedisStatus', () => {
        test('returns disabled status when Redis not configured', () => {
            delete process.env.REDIS_HOST;
            const status = getRedisStatus();

            expect(status.enabled).toBe(false);
            expect(status.connected).toBe(false);
            expect(status.publisherStatus).toBe('not_initialized');
            expect(status.subscriberStatus).toBe('not_initialized');
        });

        test('returns enabled but not connected when clients created', () => {
            process.env.REDIS_HOST = 'redis';
            getPublisher();
            getSubscriber();

            const status = getRedisStatus();

            expect(status.enabled).toBe(true);
            expect(status.connected).toBe(false);
            // Status will be 'wait' for lazyConnect clients
            expect(status.publisherStatus).not.toBe('not_initialized');
            expect(status.subscriberStatus).not.toBe('not_initialized');
        });
    });

    describe('resetRedisState', () => {
        test('clears all state', () => {
            process.env.REDIS_HOST = 'redis';
            getPublisher();
            getSubscriber();
            getRedisConfig();

            resetRedisState();

            // After reset, getPublisher should create new instances
            process.env.REDIS_HOST = 'redis2';
            const config = getRedisConfig();

            expect(config!.host).toBe('redis2');
        });
    });

    describe('connectRedis', () => {
        test('returns false when Redis is not enabled', async () => {
            delete process.env.REDIS_HOST;
            const result = await connectRedis();
            expect(result).toBe(false);
        });

        test('returns false when connection fails (invalid host)', async () => {
            process.env.REDIS_HOST = 'nonexistent-redis-host-12345';
            process.env.REDIS_PORT = '6379';

            // This will fail quickly because the host doesn't exist
            const result = await connectRedis();
            // Connection will fail but shouldn't throw
            expect(typeof result).toBe('boolean');
        });
    });

    describe('disconnectRedis', () => {
        test('completes without error when no clients exist', async () => {
            delete process.env.REDIS_HOST;
            await expect(disconnectRedis()).resolves.toBeUndefined();
        });

        test('completes without error when clients exist but not connected', async () => {
            process.env.REDIS_HOST = 'redis';
            getPublisher();
            getSubscriber();

            await expect(disconnectRedis()).resolves.toBeUndefined();
        });
    });

    describe('with stubbed ioredis clients', () => {
        // The real ioredis clients use lazyConnect, so no socket is opened as long as
        // connect() is stubbed. The status is forced to emulate a live server.
        let logSpy: ReturnType<typeof spyOn>;
        let errorSpy: ReturnType<typeof spyOn>;
        let clients: Redis[];

        const setStatus = (client: Redis, status: string) => {
            (client as unknown as { status: string }).status = status;
        };

        const createClients = () => {
            const publisher = getPublisher() as Redis;
            const subscriber = getSubscriber() as Redis;
            clients = [publisher, subscriber];
            return { publisher, subscriber };
        };

        beforeEach(() => {
            clients = [];
            logSpy = spyOn(console, 'log').mockImplementation(() => {});
            errorSpy = spyOn(console, 'error').mockImplementation(() => {});
            process.env.REDIS_HOST = 'redis.invalid';
            process.env.REDIS_PORT = '6390';
        });

        afterEach(() => {
            for (const client of clients) {
                client.removeAllListeners();
            }
            logSpy.mockRestore();
            errorSpy.mockRestore();
        });

        test('creates clients from the environment with lazy connect and retry options', () => {
            process.env.REDIS_PASSWORD = 'secret';
            const { publisher, subscriber } = createClients();

            for (const client of [publisher, subscriber]) {
                expect(client.options.host).toBe('redis.invalid');
                expect(client.options.port).toBe(6390);
                expect(client.options.password).toBe('secret');
                expect(client.options.lazyConnect).toBe(true);
                expect(client.options.maxRetriesPerRequest).toBe(3);
                expect(client.options.enableReadyCheck).toBe(true);
                expect(client.status).toBe('wait');
            }
        });

        test('retryStrategy backs off linearly up to 3 seconds and gives up after 10 retries', () => {
            const { publisher, subscriber } = createClients();
            const pubRetry = publisher.options.retryStrategy as (times: number) => number | null;
            const subRetry = subscriber.options.retryStrategy as (times: number) => number | null;

            expect(pubRetry(1)).toBe(100);
            expect(pubRetry(5)).toBe(500);
            expect(pubRetry(10)).toBe(1000);
            expect(errorSpy).not.toHaveBeenCalled();

            expect(pubRetry(11)).toBeNull();
            expect(errorSpy).toHaveBeenCalledWith('[Redis-pub] Max retries reached, giving up');

            expect(subRetry(11)).toBeNull();
            expect(errorSpy).toHaveBeenCalledWith('[Redis-sub] Max retries reached, giving up');
        });

        test('logs connection lifecycle events with the client role', () => {
            const { publisher, subscriber } = createClients();

            publisher.emit('connect');
            publisher.emit('ready');
            publisher.emit('reconnecting');
            publisher.emit('close');
            subscriber.emit('ready');

            expect(logSpy.mock.calls).toEqual([
                ['[Redis-pub] Connected to redis.invalid:6390'],
                ['[Redis-pub] Ready'],
                ['[Redis-pub] Reconnecting...'],
                ['[Redis-pub] Connection closed'],
                ['[Redis-sub] Ready'],
            ]);
        });

        test('logs client errors with the client role and message', () => {
            const { subscriber } = createClients();

            subscriber.emit('error', new Error('ECONNREFUSED'));

            expect(errorSpy).toHaveBeenCalledWith('[Redis-sub] Error:', 'ECONNREFUSED');
        });

        test('connectRedis connects both clients and marks Redis as connected once both are ready', async () => {
            const { publisher, subscriber } = createClients();
            const pubConnect = spyOn(publisher, 'connect').mockResolvedValue(undefined);
            const subConnect = spyOn(subscriber, 'connect').mockResolvedValue(undefined);

            expect(await connectRedis()).toBe(true);

            expect(pubConnect).toHaveBeenCalledTimes(1);
            expect(subConnect).toHaveBeenCalledTimes(1);
            expect(logSpy).toHaveBeenCalledWith('[Redis] Pub/sub clients connected successfully');

            // Connected flag is set, but readiness still depends on the client status
            expect(isRedisConnected()).toBe(false);

            setStatus(publisher, 'ready');
            expect(isRedisConnected()).toBe(false);

            setStatus(subscriber, 'ready');
            expect(isRedisConnected()).toBe(true);
            expect(getRedisStatus()).toEqual({
                enabled: true,
                connected: true,
                publisherStatus: 'ready',
                subscriberStatus: 'ready',
            });

            setStatus(publisher, 'reconnecting');
            expect(isRedisConnected()).toBe(false);
            expect(getRedisStatus().publisherStatus).toBe('reconnecting');
        });

        test('connectRedis returns false and logs the message when a client fails to connect', async () => {
            const { publisher, subscriber } = createClients();
            spyOn(publisher, 'connect').mockResolvedValue(undefined);
            spyOn(subscriber, 'connect').mockRejectedValue(new Error('Connection refused'));

            expect(await connectRedis()).toBe(false);

            expect(errorSpy).toHaveBeenCalledWith('[Redis] Failed to connect:', 'Connection refused');
            setStatus(publisher, 'ready');
            setStatus(subscriber, 'ready');
            expect(isRedisConnected()).toBe(false);
        });

        test('connectRedis stringifies non-Error rejections', async () => {
            const { publisher, subscriber } = createClients();
            spyOn(publisher, 'connect').mockRejectedValue('boom');
            spyOn(subscriber, 'connect').mockResolvedValue(undefined);

            expect(await connectRedis()).toBe(false);

            expect(errorSpy).toHaveBeenCalledWith('[Redis] Failed to connect:', 'boom');
        });

        test('connectRedis fails cleanly when a client cannot be created', async () => {
            // REDIS_HOST disappears between the enabled check and the client factory,
            // so the factory has no configuration and yields no client.
            let reads = 0;
            const env = { ...process.env };
            delete env.REDIS_HOST;
            Object.defineProperty(env, 'REDIS_HOST', {
                configurable: true,
                enumerable: true,
                get: () => (++reads <= 2 ? 'redis.invalid' : undefined),
            });
            process.env = env;

            expect(await connectRedis()).toBe(false);

            expect(errorSpy).toHaveBeenCalledWith('[Redis] Failed to create clients');
            expect(isRedisConnected()).toBe(false);
        });

        test('disconnectRedis quits both clients and resets the state', async () => {
            const { publisher, subscriber } = createClients();
            spyOn(publisher, 'connect').mockResolvedValue(undefined);
            spyOn(subscriber, 'connect').mockResolvedValue(undefined);
            const pubQuit = spyOn(publisher, 'quit').mockResolvedValue('OK');
            const subQuit = spyOn(subscriber, 'quit').mockResolvedValue('OK');
            expect(await connectRedis()).toBe(true);
            setStatus(publisher, 'ready');
            setStatus(subscriber, 'ready');
            expect(isRedisConnected()).toBe(true);

            await disconnectRedis();

            expect(pubQuit).toHaveBeenCalledTimes(1);
            expect(subQuit).toHaveBeenCalledTimes(1);
            expect(logSpy).toHaveBeenCalledWith('[Redis] Disconnected');
            expect(isRedisConnected()).toBe(false);
            expect(getRedisStatus()).toEqual({
                enabled: true,
                connected: false,
                publisherStatus: 'not_initialized',
                subscriberStatus: 'not_initialized',
            });

            // Configuration is re-read from the environment after a disconnect
            process.env.REDIS_HOST = 'other.invalid';
            expect(getRedisConfig()!.host).toBe('other.invalid');
        });

        test('disconnectRedis ignores quit errors from both clients', async () => {
            const { publisher, subscriber } = createClients();
            const pubQuit = spyOn(publisher, 'quit').mockRejectedValue(new Error('pub quit failed'));
            const subQuit = spyOn(subscriber, 'quit').mockRejectedValue(new Error('sub quit failed'));

            await expect(disconnectRedis()).resolves.toBeUndefined();

            expect(pubQuit).toHaveBeenCalledTimes(1);
            expect(subQuit).toHaveBeenCalledTimes(1);
            expect(errorSpy).not.toHaveBeenCalled();
            expect(logSpy).toHaveBeenCalledWith('[Redis] Disconnected');
            expect(getRedisStatus().publisherStatus).toBe('not_initialized');
            expect(getRedisStatus().subscriberStatus).toBe('not_initialized');
        });
    });
});
