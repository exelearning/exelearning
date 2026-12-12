/**
 * Tests for Redis pub/sub manager module
 */
import { describe, test, expect, beforeEach, afterEach, spyOn } from 'bun:test';
import type Redis from 'ioredis';
import {
    getInstanceId,
    setMessageHandler,
    isPubSubEnabled,
    publish,
    subscribe,
    unsubscribe,
    getPubSubStats,
    unsubscribeAll,
    resetPubSubState,
    getSubscribedChannels,
} from './pubsub-manager';
import { connectRedis, getPublisher, getSubscriber, resetRedisState } from './client';

describe('PubSub Manager', () => {
    const originalEnv = { ...process.env };

    beforeEach(() => {
        resetPubSubState();
        resetRedisState();
        // Clear Redis-related env vars
        delete process.env.REDIS_HOST;
        delete process.env.REDIS_PORT;
        delete process.env.REDIS_PASSWORD;
    });

    afterEach(() => {
        resetPubSubState();
        resetRedisState();
        // Restore original env
        process.env = { ...originalEnv };
    });

    describe('getInstanceId', () => {
        test('returns a UUID string', () => {
            const id = getInstanceId();

            expect(id).toBeDefined();
            expect(typeof id).toBe('string');
            // UUID v4 format
            expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
        });

        test('returns same ID on multiple calls', () => {
            const id1 = getInstanceId();
            const id2 = getInstanceId();

            expect(id1).toBe(id2);
        });
    });

    describe('isPubSubEnabled', () => {
        test('returns false when Redis is not configured', () => {
            delete process.env.REDIS_HOST;
            expect(isPubSubEnabled()).toBe(false);
        });

        test('returns false when Redis is configured but not connected', () => {
            process.env.REDIS_HOST = 'redis';
            // Not connected, so should return false
            expect(isPubSubEnabled()).toBe(false);
        });
    });

    describe('getPubSubStats', () => {
        test('returns disabled stats when Redis not configured', () => {
            delete process.env.REDIS_HOST;
            const stats = getPubSubStats();

            expect(stats.enabled).toBe(false);
            expect(stats.connected).toBe(false);
            expect(stats.subscribedChannels).toBe(0);
            expect(stats.instanceId).toBeDefined();
        });

        test('returns enabled but not connected when configured', () => {
            process.env.REDIS_HOST = 'redis';
            const stats = getPubSubStats();

            expect(stats.enabled).toBe(true);
            expect(stats.connected).toBe(false);
            expect(stats.subscribedChannels).toBe(0);
        });
    });

    describe('setMessageHandler', () => {
        test('accepts a handler function', () => {
            const handler = (docName: string, message: Buffer, meta: { isAsset: boolean }) => {
                // Handler implementation
            };

            // Should not throw
            expect(() => setMessageHandler(handler)).not.toThrow();
        });
    });

    describe('publish', () => {
        test('returns without error when Redis not enabled', async () => {
            delete process.env.REDIS_HOST;

            // Should not throw
            await expect(publish('test-doc', Buffer.from('test'))).resolves.toBeUndefined();
        });

        test('returns without error when Redis configured but not connected', async () => {
            process.env.REDIS_HOST = 'redis';

            // Should not throw (just returns early)
            await expect(publish('test-doc', Buffer.from('test'))).resolves.toBeUndefined();
        });
    });

    describe('subscribe', () => {
        test('returns without error when Redis not enabled', async () => {
            delete process.env.REDIS_HOST;

            await expect(subscribe('test-doc')).resolves.toBeUndefined();
        });

        test('returns without error when Redis configured but not connected', async () => {
            process.env.REDIS_HOST = 'redis';

            await expect(subscribe('test-doc')).resolves.toBeUndefined();
        });
    });

    describe('unsubscribe', () => {
        test('returns without error when Redis not enabled', async () => {
            delete process.env.REDIS_HOST;

            await expect(unsubscribe('test-doc')).resolves.toBeUndefined();
        });
    });

    describe('unsubscribeAll', () => {
        test('clears all subscriptions', async () => {
            // Even without Redis connected, this should work
            await expect(unsubscribeAll()).resolves.toBeUndefined();

            const channels = getSubscribedChannels();
            expect(channels).toHaveLength(0);
        });
    });

    describe('getSubscribedChannels', () => {
        test('returns empty array initially', () => {
            const channels = getSubscribedChannels();
            expect(channels).toEqual([]);
        });
    });

    describe('resetPubSubState', () => {
        test('clears subscribed channels', () => {
            // Internal state, but we can verify through getSubscribedChannels
            resetPubSubState();
            expect(getSubscribedChannels()).toEqual([]);
        });
    });

    describe('publish with message types', () => {
        test('handles Buffer message', async () => {
            delete process.env.REDIS_HOST;
            const buffer = Buffer.from([0x01, 0x02, 0x03]);
            await expect(publish('test-doc', buffer)).resolves.toBeUndefined();
        });

        test('handles string message', async () => {
            delete process.env.REDIS_HOST;
            await expect(publish('test-doc', 'string message')).resolves.toBeUndefined();
        });

        test('handles message with asset metadata', async () => {
            delete process.env.REDIS_HOST;
            await expect(
                publish('test-doc', Buffer.from('test'), {
                    isAsset: true,
                    clientId: 'client-123',
                    projectUuid: 'project-456',
                }),
            ).resolves.toBeUndefined();
        });

        test('handles message with yjs metadata', async () => {
            delete process.env.REDIS_HOST;
            await expect(
                publish('test-doc', Buffer.from('test'), {
                    isAsset: false,
                }),
            ).resolves.toBeUndefined();
        });
    });

    describe('subscribe edge cases', () => {
        test('handles multiple subscribe calls for same doc', async () => {
            delete process.env.REDIS_HOST;
            await subscribe('test-doc');
            await subscribe('test-doc'); // Should not error
            await expect(subscribe('test-doc')).resolves.toBeUndefined();
        });
    });

    describe('unsubscribe edge cases', () => {
        test('handles unsubscribe for non-subscribed doc', async () => {
            delete process.env.REDIS_HOST;
            await expect(unsubscribe('never-subscribed-doc')).resolves.toBeUndefined();
        });
    });

    describe('setMessageHandler edge cases', () => {
        test('can be called multiple times', () => {
            const handler1 = () => {};
            const handler2 = () => {};

            expect(() => {
                setMessageHandler(handler1);
                setMessageHandler(handler2);
            }).not.toThrow();
        });
    });

    describe('getInstanceId consistency', () => {
        test('returns consistent ID within same process', () => {
            const ids = [getInstanceId(), getInstanceId(), getInstanceId()];
            expect(new Set(ids).size).toBe(1);
        });
    });

    describe('with connected Redis clients', () => {
        // The real ioredis clients are created with lazyConnect, so no socket is opened:
        // connect() is stubbed and the status is forced to 'ready' to emulate a live server.
        let publisher: Redis;
        let subscriber: Redis;
        let logSpy: ReturnType<typeof spyOn>;
        let errorSpy: ReturnType<typeof spyOn>;

        const setStatus = (client: Redis, status: string) => {
            (client as unknown as { status: string }).status = status;
        };

        const remoteMessage = (overrides: Record<string, unknown> = {}) =>
            JSON.stringify({
                instanceId: 'other-instance',
                timestamp: 1,
                docName: 'project-1',
                messageType: 'yjs',
                payload: Buffer.from([0, 1, 2, 255]).toString('base64'),
                ...overrides,
            });

        beforeEach(async () => {
            logSpy = spyOn(console, 'log').mockImplementation(() => {});
            errorSpy = spyOn(console, 'error').mockImplementation(() => {});
            process.env.REDIS_HOST = 'redis.invalid';
            publisher = getPublisher() as Redis;
            subscriber = getSubscriber() as Redis;
            spyOn(publisher, 'connect').mockResolvedValue(undefined);
            spyOn(subscriber, 'connect').mockResolvedValue(undefined);
            expect(await connectRedis()).toBe(true);
            setStatus(publisher, 'ready');
            setStatus(subscriber, 'ready');
        });

        afterEach(() => {
            publisher.removeAllListeners();
            subscriber.removeAllListeners();
            logSpy.mockRestore();
            errorSpy.mockRestore();
        });

        test('reports pub/sub as enabled and connected', () => {
            expect(isPubSubEnabled()).toBe(true);
            expect(getPubSubStats()).toEqual({
                enabled: true,
                connected: true,
                instanceId: getInstanceId(),
                subscribedChannels: 0,
            });
        });

        test('reports pub/sub as disabled when a client is not ready', () => {
            setStatus(subscriber, 'reconnecting');
            expect(isPubSubEnabled()).toBe(false);
            expect(getPubSubStats().connected).toBe(false);
        });

        describe('publish', () => {
            test('publishes a base64 Yjs envelope on the document channel', async () => {
                const publishSpy = spyOn(publisher, 'publish').mockResolvedValue(1);
                const before = Date.now();

                await publish('project-1', Buffer.from([0, 1, 2, 255]));

                expect(publishSpy).toHaveBeenCalledTimes(1);
                const [channel, raw] = publishSpy.mock.calls[0] as [string, string];
                expect(channel).toBe('exe:yjs:project-1');
                const msg = JSON.parse(raw);
                expect(msg.instanceId).toBe(getInstanceId());
                expect(msg.docName).toBe('project-1');
                expect(msg.messageType).toBe('yjs');
                expect(Buffer.from(msg.payload, 'base64')).toEqual(Buffer.from([0, 1, 2, 255]));
                expect(msg.timestamp).toBeGreaterThanOrEqual(before);
                expect(msg.timestamp).toBeLessThanOrEqual(Date.now());
                expect(msg).not.toHaveProperty('clientId');
                expect(msg).not.toHaveProperty('projectUuid');
            });

            test('encodes string messages as UTF-8 base64', async () => {
                const publishSpy = spyOn(publisher, 'publish').mockResolvedValue(1);

                await publish('doc', 'héllo');

                const msg = JSON.parse((publishSpy.mock.calls[0] as [string, string])[1]);
                expect(Buffer.from(msg.payload, 'base64').toString('utf8')).toBe('héllo');
            });

            test('marks asset messages and forwards client and project ids', async () => {
                const publishSpy = spyOn(publisher, 'publish').mockResolvedValue(1);

                await publish('doc', Buffer.from('a'), {
                    isAsset: true,
                    clientId: 'client-123',
                    projectUuid: 'project-456',
                });

                const msg = JSON.parse((publishSpy.mock.calls[0] as [string, string])[1]);
                expect(msg.messageType).toBe('asset');
                expect(msg.clientId).toBe('client-123');
                expect(msg.projectUuid).toBe('project-456');
            });

            test('logs and swallows publish failures', async () => {
                spyOn(publisher, 'publish').mockRejectedValue(new Error('boom'));

                await expect(publish('doc', Buffer.from('a'))).resolves.toBeUndefined();

                expect(errorSpy).toHaveBeenCalledTimes(1);
                expect(errorSpy.mock.calls[0][0]).toContain('Failed to publish to exe:yjs:doc');
            });

            test('does not publish when the connection is not ready', async () => {
                const publishSpy = spyOn(publisher, 'publish').mockResolvedValue(1);
                setStatus(publisher, 'connecting');

                await publish('doc', Buffer.from('a'));

                expect(publishSpy).not.toHaveBeenCalled();
            });
        });

        describe('subscribe', () => {
            test('subscribes once per document channel', async () => {
                const subscribeSpy = spyOn(subscriber, 'subscribe').mockResolvedValue(1);

                await subscribe('doc-a');
                await subscribe('doc-a');
                await subscribe('doc-b');

                expect(subscribeSpy.mock.calls).toEqual([['exe:yjs:doc-a'], ['exe:yjs:doc-b']]);
                expect(getSubscribedChannels()).toEqual(['exe:yjs:doc-a', 'exe:yjs:doc-b']);
                expect(getPubSubStats().subscribedChannels).toBe(2);
            });

            test('does not record the channel when subscribing fails, so it can be retried', async () => {
                const subscribeSpy = spyOn(subscriber, 'subscribe').mockRejectedValueOnce(new Error('down'));

                await expect(subscribe('doc')).resolves.toBeUndefined();
                expect(getSubscribedChannels()).toEqual([]);
                expect(errorSpy.mock.calls[0][0]).toContain('Failed to subscribe to exe:yjs:doc');

                subscribeSpy.mockResolvedValueOnce(1);
                await subscribe('doc');
                expect(subscribeSpy).toHaveBeenCalledTimes(2);
                expect(getSubscribedChannels()).toEqual(['exe:yjs:doc']);
            });

            test('does not subscribe when the connection is not ready', async () => {
                const subscribeSpy = spyOn(subscriber, 'subscribe').mockResolvedValue(1);
                setStatus(subscriber, 'end');

                await subscribe('doc');

                expect(subscribeSpy).not.toHaveBeenCalled();
                expect(getSubscribedChannels()).toEqual([]);
            });
        });

        describe('unsubscribe', () => {
            test('unsubscribes a subscribed channel and forgets it', async () => {
                spyOn(subscriber, 'subscribe').mockResolvedValue(1);
                const unsubscribeSpy = spyOn(subscriber, 'unsubscribe').mockResolvedValue(0);
                await subscribe('doc-a');
                await subscribe('doc-b');

                await unsubscribe('doc-a');

                expect(unsubscribeSpy.mock.calls).toEqual([['exe:yjs:doc-a']]);
                expect(getSubscribedChannels()).toEqual(['exe:yjs:doc-b']);
            });

            test('skips channels that were never subscribed', async () => {
                const unsubscribeSpy = spyOn(subscriber, 'unsubscribe').mockResolvedValue(0);

                await unsubscribe('unknown');

                expect(unsubscribeSpy).not.toHaveBeenCalled();
            });

            test('still unsubscribes while the connection is down but Redis is enabled', async () => {
                spyOn(subscriber, 'subscribe').mockResolvedValue(1);
                const unsubscribeSpy = spyOn(subscriber, 'unsubscribe').mockResolvedValue(0);
                await subscribe('doc');
                setStatus(subscriber, 'reconnecting');

                await unsubscribe('doc');

                expect(unsubscribeSpy).toHaveBeenCalledWith('exe:yjs:doc');
                expect(getSubscribedChannels()).toEqual([]);
            });

            test('keeps the channel recorded and logs when unsubscribing fails', async () => {
                spyOn(subscriber, 'subscribe').mockResolvedValue(1);
                spyOn(subscriber, 'unsubscribe').mockRejectedValue(new Error('down'));
                await subscribe('doc');

                await expect(unsubscribe('doc')).resolves.toBeUndefined();

                expect(getSubscribedChannels()).toEqual(['exe:yjs:doc']);
                expect(errorSpy.mock.calls[0][0]).toContain('Failed to unsubscribe from exe:yjs:doc');
            });
        });

        describe('unsubscribeAll', () => {
            test('unsubscribes every channel and clears state even when some fail', async () => {
                spyOn(subscriber, 'subscribe').mockResolvedValue(1);
                const unsubscribeSpy = spyOn(subscriber, 'unsubscribe').mockImplementation((async (channel: string) => {
                    if (channel === 'exe:yjs:doc-a') throw new Error('down');
                    return 0;
                }) as unknown as Redis['unsubscribe']);
                await subscribe('doc-a');
                await subscribe('doc-b');

                await expect(unsubscribeAll()).resolves.toBeUndefined();

                expect(unsubscribeSpy.mock.calls).toEqual([['exe:yjs:doc-a'], ['exe:yjs:doc-b']]);
                expect(getSubscribedChannels()).toEqual([]);
                expect(errorSpy).not.toHaveBeenCalled();
            });
        });

        describe('incoming messages', () => {
            type Received = { docName: string; message: Buffer; meta: { isAsset: boolean; clientId?: string } };
            let received: Received[];

            beforeEach(() => {
                received = [];
                setMessageHandler((docName, message, meta) => received.push({ docName, message, meta }));
            });

            test('decodes Yjs messages from other instances and passes them to the handler', () => {
                subscriber.emit('message', 'exe:yjs:project-1', remoteMessage());

                expect(received).toEqual([
                    {
                        docName: 'project-1',
                        message: Buffer.from([0, 1, 2, 255]),
                        meta: { isAsset: false, clientId: undefined },
                    },
                ]);
            });

            test('flags asset messages and forwards the client id', () => {
                subscriber.emit('message', 'exe:yjs:doc', remoteMessage({ messageType: 'asset', clientId: 'c-1' }));

                expect(received).toHaveLength(1);
                expect(received[0].meta).toEqual({ isAsset: true, clientId: 'c-1' });
            });

            test('ignores messages published by this same instance', () => {
                subscriber.emit('message', 'exe:yjs:doc', remoteMessage({ instanceId: getInstanceId() }));

                expect(received).toEqual([]);
            });

            test('round-trips a message published by another instance', async () => {
                const publishSpy = spyOn(publisher, 'publish').mockResolvedValue(1);
                await publish('doc', Buffer.from('update'), { isAsset: true, clientId: 'c-9' });
                const [channel, raw] = publishSpy.mock.calls[0] as [string, string];
                const fromOtherInstance = JSON.stringify({ ...JSON.parse(raw), instanceId: 'other-instance' });

                subscriber.emit('message', channel, fromOtherInstance);

                expect(received).toEqual([
                    { docName: 'doc', message: Buffer.from('update'), meta: { isAsset: true, clientId: 'c-9' } },
                ]);
            });

            test('logs and drops malformed JSON without throwing', () => {
                expect(() => subscriber.emit('message', 'exe:yjs:doc', '{not json')).not.toThrow();

                expect(received).toEqual([]);
                expect(errorSpy).toHaveBeenCalledTimes(1);
                expect(errorSpy.mock.calls[0][0]).toBe('[PubSubManager] Failed to parse message:');
            });

            test('logs and drops messages without a payload', () => {
                subscriber.emit('message', 'exe:yjs:doc', remoteMessage({ payload: undefined }));

                expect(received).toEqual([]);
                expect(errorSpy).toHaveBeenCalledTimes(1);
            });

            test('uses the most recently registered handler without adding a second listener', () => {
                const latest: string[] = [];
                setMessageHandler(docName => latest.push(docName));

                subscriber.emit('message', 'exe:yjs:doc', remoteMessage({ docName: 'doc' }));

                expect(subscriber.listenerCount('message')).toBe(1);
                expect(latest).toEqual(['doc']);
                expect(received).toEqual([]);
            });

            test('drops messages after the handler state is reset', () => {
                resetPubSubState();

                subscriber.emit('message', 'exe:yjs:doc', remoteMessage());

                expect(received).toEqual([]);
                expect(errorSpy).not.toHaveBeenCalled();
            });
        });

        test('does not attach a listener when Redis is disabled', () => {
            resetRedisState();
            delete process.env.REDIS_HOST;

            setMessageHandler(() => {});

            expect(getSubscriber()).toBeNull();
            expect(subscriber.listenerCount('message')).toBe(0);
        });
    });
});
