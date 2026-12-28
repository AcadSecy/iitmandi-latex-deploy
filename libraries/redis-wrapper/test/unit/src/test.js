/*
 * decaffeinate suggestions:
 * DS102: Remove unnecessary code created because of implicit returns
 * DS206: Consider reworking classes to avoid initClass
 * Full docs: https://github.com/decaffeinate/decaffeinate/blob/master/docs/suggestions.md
 */
require('chai').should()
const SandboxedModule = require('sandboxed-module')
const assert = require('node:assert')
const os = require('node:os')
const path = require('node:path')
const sinon = require('sinon')
const modulePath = path.join(__dirname, './../../../index.js')
const redisLockerModulePath = path.join(__dirname, './../../../RedisLocker.js')
const { expect } = require('chai')

describe('index', function () {
  beforeEach(function () {
    let Cluster, IoRedis, ioredisConstructor
    const loggerMock = {
      error() {},
      warn() {},
      info() {},
      debug() {},
    }
    this.settings = {}
    this.ioredisConstructor = ioredisConstructor = sinon.stub()

    this.ioredis = IoRedis = (function () {
      let createIoRedis
      IoRedis = class IoRedis {
        static initClass() {
          this.prototype.on = sinon.stub()
          createIoRedis = ioredisConstructor
        }

        constructor() {
          return createIoRedis.apply(this, arguments)
        }
      }
      IoRedis.initClass()
      return IoRedis
    })()
    this.ioredis.Cluster = Cluster = (function () {
      Cluster = class Cluster {
        static initClass() {
          this.prototype.on = sinon.stub()
        }

        constructor(config, options) {
          this.config = config
          this.options = options
        }
      }
      Cluster.initClass()
      return Cluster
    })()
    this.redis = SandboxedModule.require(modulePath, {
      requires: {
        ioredis: this.ioredis,
        '@overleaf/logger': loggerMock,
      },
      globals: {
        process,
        Buffer,
      },
    })
    this.auth_pass = '1234 pass'

    this.RedisLocker = SandboxedModule.require(redisLockerModulePath, {
      requires: {
        '@overleaf/metrics': {
          inc() {},
        },
        '@overleaf/logger': loggerMock,
      },
      globals: {
        process,
        Math,
        Buffer,
      },
    })
  })

  describe('a process that stops', function () {
    beforeEach(function () {
      this.stored = null
      this.rclient = {
        set: sinon.spy((key, value, ex, ttl, nx, cb) => {
          if (this.stored == null) this.stored = value
          setImmediate(cb, null, this.stored === value ? 'OK' : null)
        }),
        get: (key, cb) => setImmediate(cb, null, this.stored),
        eval: (script, keys, key, value, cb) => {
          const mine = this.stored === value
          if (mine) this.stored = null
          setImmediate(cb, null, mine ? 1 : 0)
        },
      }
      this.locker = new this.RedisLocker({
        rclient: this.rclient,
        getKey: id => id,
        wrapTimeoutError: err => err,
        metricsPrefix: 'test',
      })
      this.holder = (host, pid, random = 'abcdef01') =>
        `locked:host=${host}:pid=${pid}:random=${random}:time=1:count=0`
    })

    it('knows its locks from the question to redis until the release', async function () {
      const lock = this.locker.promises.getLock('doc')
      expect(this.locker.held.size).to.equal(1)
      const value = await lock
      expect(this.locker.held.size).to.equal(1)
      await this.locker.promises.releaseLock('doc', value)
      expect(this.locker.held.size).to.equal(0)
    })

    it('does not count a lock that it did not get', async function () {
      this.stored = this.holder('elsewhere', 1)
      expect(await this.locker.promises.tryLock('doc')).to.equal(null)
      expect(this.locker.held.size).to.equal(0)
    })

    it('takes over the lock of a dead process on this machine at once', async function () {
      this.stored = this.holder(os.hostname(), 2 ** 22 + 1)
      const start = Date.now()
      const value = await this.locker.promises.getLock('doc')
      expect(this.stored).to.equal(value)
      expect(Date.now() - start).to.be.below(1000)
    })

    it('takes over the lock of an earlier process that had the same number', async function () {
      this.stored = this.holder(os.hostname(), process.pid)
      const value = await this.locker.promises.getLock('doc')
      expect(this.stored).to.equal(value)
    })

    it('waits for a process that runs, and for one on another machine', async function () {
      this.locker.MAX_LOCK_WAIT_TIME = 200
      for (const holder of [
        this.holder(os.hostname(), process.ppid),
        this.holder('elsewhere', 2 ** 22 + 1),
      ]) {
        this.stored = holder
        const error = await this.locker.promises
          .getLock('doc')
          .catch(err => err)
        expect(error.message).to.equal('Timeout')
        expect(this.stored).to.equal(holder)
      }
    })
  })

  describe('a project lock of a process that was killed', function () {
    beforeEach(function () {
      this.rclient = {
        set: (key, value, ex, ttl, nx, cb) => {
          const free = this.stored == null
          if (free) this.stored = value
          setImmediate(cb, null, free ? 'OK' : null)
        },
        get: (key, cb) => setImmediate(cb, null, this.stored),
        eval: (script, keys, key, value, cb) => {
          const mine = this.stored === value
          if (mine) this.stored = null
          setImmediate(cb, null, mine ? 1 : 0)
        },
      }
      const RedisWebLocker = SandboxedModule.require(
        path.join(__dirname, '../../../RedisWebLocker.js'),
        {
          requires: {
            '@overleaf/metrics': {
              inc() {},
              gauge() {},
              Timer: class {
                done() {}
              },
            },
            '@overleaf/logger': { warn() {}, debug() {} },
          },
          globals: { process, Math, Buffer },
        }
      )
      this.locker = new RedisWebLocker({
        rclient: this.rclient,
        getKey: (namespace, id) => `${namespace}:${id}`,
        options: { lockTestInterval: 5, maxLockWaitTime: 100 },
      })
      this.holder = (host, pid) =>
        `locked:host=${host}:pid=${pid}:random=abcdef01:time=1:count=0`
    })

    it('is free at once when the process was on this machine', async function () {
      this.stored = this.holder(os.hostname(), 2 ** 22 + 1)
      const done = await this.locker.promises.runWithLock(
        'name',
        'id',
        async () => 'done'
      )
      expect(done).to.equal('done')
      expect(this.stored).to.equal(null)
    })

    it('stays with a process that runs, or that is on another machine', async function () {
      for (const holder of [
        this.holder(os.hostname(), process.ppid),
        this.holder('elsewhere', 2 ** 22 + 1),
      ]) {
        this.stored = holder
        const error = await this.locker.promises
          .runWithLock('name', 'id', async () => 'done')
          .catch(err => err)
        expect(error.message).to.equal('Timeout')
        expect(this.stored).to.equal(holder)
      }
    })
  })

  describe('lock TTL', function () {
    it('should throw an error when creating a client with wrong type', function () {
      const createNewRedisLock = () => {
        return new this.RedisLocker({
          lockTTLSeconds: '60',
        })
      }
      expect(createNewRedisLock).to.throw(
        'redis lock TTL must be at least 30s and below 1000s'
      )
    })

    it('should throw an error when creating a client with small TTL', function () {
      const createNewRedisLock = () => {
        return new this.RedisLocker({
          lockTTLSeconds: 1,
        })
      }
      expect(createNewRedisLock).to.throw(
        'redis lock TTL must be at least 30s and below 1000s'
      )
    })

    it('should throw an error when creating a client with huge TTL', function () {
      const createNewRedisLock = () => {
        return new this.RedisLocker({
          lockTTLSeconds: 30_000,
        })
      }
      expect(createNewRedisLock).to.throw(
        'redis lock TTL must be at least 30s and below 1000s'
      )
    })
  })

  describe('extendLock', function () {
    beforeEach(function () {
      this.rclient = { eval: sinon.stub() }
      this.locker = new this.RedisLocker({
        rclient: this.rclient,
        getKey: id => `lock:${id}`,
        wrapTimeoutError: (err, id) => err,
        metricsPrefix: 'test',
        lockTTLSeconds: 30,
      })
    })

    it('should extend the lock TTL when we still own it', function (done) {
      this.rclient.eval.yields(null, 1)
      this.locker.extendLock('id-1', 'lock-value', err => {
        expect(err).to.not.exist
        this.rclient.eval
          .calledWith(sinon.match.string, 1, 'lock:id-1', 'lock-value', 30)
          .should.equal(true)
        done()
      })
    })

    it('should error when we no longer hold the lock', function (done) {
      this.rclient.eval.yields(null, 0)
      this.locker.extendLock('id-1', 'lock-value', err => {
        expect(err).to.exist
        done()
      })
    })
  })

  describe('getLock', function () {
    beforeEach(function () {
      // a small in-memory redis that knows just what the locker asks of it
      const store = (this.store = new Map())
      this.rclient = {
        set: sinon.spy((key, value, ex, ttl, nx, callback) => {
          setImmediate(() => {
            if (store.has(key)) return callback(null, null)
            store.set(key, value)
            callback(null, 'OK')
          })
        }),
        get: (key, callback) => setImmediate(callback, null, store.get(key)),
        eval: sinon.spy((script, numKeys, key, value, callback) => {
          setImmediate(() => {
            if (store.get(key) !== value) return callback(null, 0)
            store.delete(key)
            callback(null, 1)
          })
        }),
      }
      this.createLocker = () => {
        const locker = new this.RedisLocker({
          rclient: this.rclient,
          getKey: id => `lock:${id}`,
          wrapTimeoutError: (err, id) => {
            err.id = id
            return err
          },
          metricsPrefix: 'test',
          lockTTLSeconds: 30,
        })
        locker.LOCK_TEST_INTERVAL = 10
        locker.MAX_TEST_INTERVAL = 200
        locker.MAX_LOCK_WAIT_TIME = 1000
        return locker
      }
      this.locker = this.createLocker()
      this.work = async (id, ms, onStart = () => {}) => {
        const lockValue = await this.locker.promises.getLock(id)
        onStart()
        await new Promise(resolve => setTimeout(resolve, ms))
        await this.locker.promises.releaseLock(id, lockValue)
      }
    })

    it('should give the lock to everyone when many ask at the same moment', async function () {
      const results = await Promise.allSettled(
        Array.from({ length: 100 }, () => this.work('id-1', 2))
      )
      const errors = results.filter(result => result.status === 'rejected')
      expect(errors).to.have.length(0)
    })

    it('should give the lock in the order it was asked for', async function () {
      const order = []
      await Promise.all(
        Array.from({ length: 10 }, (_, index) =>
          this.work('id-1', 5, () => order.push(index))
        )
      )
      expect(order).to.deep.equal([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    })

    it('should not let one id wait for another', async function () {
      const lockValue = await this.locker.promises.getLock('id-1')
      const waiting = this.work('id-1', 0)
      await this.work('id-2', 0)
      expect(this.store.get('lock:id-1')).to.equal(lockValue)
      await this.locker.promises.releaseLock('id-1', lockValue)
      await waiting
    })

    it('should wait for a lock held by another process', async function () {
      const other = this.createLocker()
      const lockValue = await other.promises.getLock('id-1')
      const waiting = this.work('id-1', 0)
      await new Promise(resolve => setTimeout(resolve, 50))
      await other.promises.releaseLock('id-1', lockValue)
      await waiting
      expect(this.store.size).to.equal(0)
    })

    it('should stop waiting after the maximum time, for everyone in the queue', async function () {
      this.locker.MAX_LOCK_WAIT_TIME = 100
      this.store.set('lock:id-1', 'held by another process')
      const results = await Promise.allSettled([
        this.locker.promises.getLock('id-1'),
        this.locker.promises.getLock('id-1'),
        this.locker.promises.getLock('id-1'),
      ])
      for (const result of results) {
        expect(result.status).to.equal('rejected')
        expect(result.reason.message).to.equal('Timeout')
        expect(result.reason.id).to.equal('id-1')
      }

      // and the next one can have the lock as soon as it is free
      this.store.delete('lock:id-1')
      await this.work('id-1', 0)
    })

    it('should ask redis for one waiter only, not for the whole queue', async function () {
      const lockValue = await this.locker.promises.getLock('id-1')
      const waiting = Array.from({ length: 50 }, () => this.work('id-1', 0))
      await new Promise(resolve => setTimeout(resolve, 25))
      expect(this.rclient.set.callCount).to.be.below(10)
      await this.locker.promises.releaseLock('id-1', lockValue)
      await Promise.all(waiting)
    })

    it('should pass on a redis error and carry on with the next one', async function () {
      const working = this.rclient.set
      this.rclient.set = (...args) => {
        this.rclient.set = working
        args.at(-1)(new Error('redis is away'))
      }
      const results = await Promise.allSettled([
        this.locker.promises.getLock('id-1'),
        this.work('id-1', 0),
      ])
      expect(results[0].reason.message).to.equal('redis is away')
      expect(results[1].status).to.equal('fulfilled')
    })

    it('should not wake queued waiters immediately when releaseLock fails', async function () {
      this.locker.LOCK_TEST_INTERVAL = 80
      const lockValue = await this.locker.promises.getLock('id-1')
      const waiters = Promise.allSettled([
        this.work('id-1', 0),
        this.work('id-1', 0),
      ])
      await new Promise(resolve => setTimeout(resolve, 15))
      const setsBefore = this.rclient.set.callCount
      const workingEval = this.rclient.eval
      this.rclient.eval = (...args) => {
        this.rclient.eval = workingEval
        setImmediate(() => args.at(-1)(new Error('eval failed')))
      }
      await assert.rejects(
        () => this.locker.promises.releaseLock('id-1', lockValue),
        { message: 'eval failed' }
      )
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(this.rclient.set.callCount).to.equal(setsBefore)
      this.store.delete('lock:id-1')
      const results = await waiters
      expect(results[0].status).to.equal('fulfilled')
      expect(results[1].status).to.equal('fulfilled')
    })

    it('should not deadlock the queue when rclient.set throws synchronously', async function () {
      const working = this.rclient.set
      this.rclient.set = () => {
        this.rclient.set = working
        throw new Error('sync set error')
      }
      await assert.rejects(() => this.locker.promises.getLock('id-1'), {
        message: 'sync set error',
      })
      expect(this.locker.queues.size).to.equal(0)
      await this.work('id-1', 0)
    })
  })

  describe('redis-sentinel', function () {
    it('should throw an error when creating a client', function () {
      const redisSentinelOptions = {
        endpoints: ['127.0.0.1:1234', '127.0.0.1:2345', '127.0.0.1:3456'],
      }
      const createNewClient = () => {
        this.redis.createClient(redisSentinelOptions)
      }
      expect(createNewClient).to.throw(
        '@overleaf/redis-wrapper: redis-sentinel is no longer supported'
      )
    })
  })

  describe('single node redis', function () {
    beforeEach(function () {
      return (this.standardOpts = {
        auth_pass: this.auth_pass,
        port: 1234,
        host: 'redis.mysite.env',
      })
    })

    it('should work without opts', function () {
      this.redis.createClient()
    })

    it('should use the ioredis driver in single-instance mode if a non array is passed', function () {
      const client = this.redis.createClient(this.standardOpts)
      return assert.equal(client.constructor, this.ioredis)
    })

    return it('should call createClient for the ioredis driver in single-instance mode if a non array is passed', function () {
      this.redis.createClient(this.standardOpts)
      return this.ioredisConstructor
        .calledWith(sinon.match(this.standardOpts))
        .should.equal(true)
    })
  })

  describe('cluster', function () {
    beforeEach(function () {
      this.cluster = [{ mock: 'cluster' }, { mock: 'cluster2' }]
      this.extraOptions = { keepAlive: 100 }
      return (this.settings = {
        cluster: this.cluster,
        redisOptions: this.extraOptions,
        key_schema: {
          foo(x) {
            return `${x}`
          },
        },
      })
    })

    it('should pass the options correctly though with no options', function () {
      const client = this.redis.createClient({ cluster: this.cluster })
      assert(client instanceof this.ioredis.Cluster)
      return client.config.should.deep.equal(this.cluster)
    })

    it('should not pass the key_schema through to the driver', function () {
      const client = this.redis.createClient({
        cluster: this.cluster,
        key_schema: 'foobar',
      })
      assert(client instanceof this.ioredis.Cluster)
      client.config.should.deep.equal(this.cluster)
      return expect(client.options).to.deep.equal({ retry_max_delay: 5000 })
    })

    return it('should pass the options correctly though with additional options', function () {
      const client = this.redis.createClient(this.settings)
      assert(client instanceof this.ioredis.Cluster)
      client.config.should.deep.equal(this.cluster)
      // need to use expect here because of _.clone in sandbox
      return expect(client.options).to.deep.equal({
        redisOptions: this.extraOptions,
        retry_max_delay: 5000,
      })
    })
  })

  return describe('monkey patch ioredis exec', function () {
    beforeEach(function () {
      this.callback = sinon.stub()
      this.results = []
      this.multiOrig = { exec: sinon.stub().yields(null, this.results) }
      this.client = { multi: sinon.stub().returns(this.multiOrig) }
      this.ioredisConstructor.returns(this.client)
      this.redis.createClient(this.client)
      return (this.multi = this.client.multi())
    })

    it('should return the old redis format for an array', function () {
      this.results[0] = [null, 42]
      this.results[1] = [null, 'foo']
      this.multi.exec(this.callback)
      return this.callback.calledWith(null, [42, 'foo']).should.equal(true)
    })

    return it('should return the old redis format when there is an error', function () {
      this.results[0] = [null, 42]
      this.results[1] = ['error', 'foo']
      this.multi.exec(this.callback)
      return this.callback.calledWith('error').should.equal(true)
    })
  })
})
