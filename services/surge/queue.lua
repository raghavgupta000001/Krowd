-- One transaction per poll. All keys share an event hash tag.
local queue, expiry, active, seq, bucket = unpack(KEYS)
local user, lease, slots = ARGV[1], ARGV[2], tonumber(ARGV[3])
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
redis.call('ZREMRANGEBYSCORE', active, '-inf', now)
for _, stale in ipairs(redis.call('ZRANGEBYSCORE', expiry, '-inf', now, 'LIMIT', 0, 256)) do
  redis.call('ZREM', queue, stale)
  redis.call('ZREM', expiry, stale)
end
if redis.call('ZSCORE', active, lease) then return 0 end
local rank = redis.call('ZRANK', queue, user)
if not rank then
  if redis.call('ZCARD', queue) >= 10000 then return -1 end
  -- Twenty tokens per account, two refilled per second. Polling an existing place is free.
  local b = redis.call('HMGET', bucket, 'tokens', 'at')
  local tokens = math.min(20, (tonumber(b[1]) or 20) + math.max(0, now - (tonumber(b[2]) or now)) / 500)
  if tokens < 1 then return -2 end
  redis.call('HSET', bucket, 'tokens', tokens - 1, 'at', now)
  redis.call('PEXPIRE', bucket, 10000)
  redis.call('ZADD', queue, redis.call('INCR', seq), user)
  rank = redis.call('ZCARD', queue) - 1
end
redis.call('ZADD', expiry, now + 30000, user)
for _, k in ipairs({queue, expiry, seq}) do redis.call('PEXPIRE', k, 60000) end
if rank + redis.call('ZCARD', active) >= slots then return rank + 1 end
redis.call('ZREM', queue, user)
redis.call('ZREM', expiry, user)
redis.call('ZADD', active, now + 30000, lease)
redis.call('PEXPIRE', active, 31000)
return 0
