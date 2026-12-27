// Supply real traffic for the rollout checks even when nobody has the demo open.
const counts = {}
let active = 0
async function sample() {
  if (active >= 8) return
  active++
  let status = 'connection_error'
  try {
    const response = await fetch('http://127.0.0.1:5380/api/v2/catalog', {
      signal: AbortSignal.timeout(3000),
    })
    await response.arrayBuffer()
    status = response.status
  } catch {
    // Count failed attempts alongside HTTP results.
  } finally {
    active--
    counts[status] = (counts[status] || 0) + 1
  }
}
const timer = setInterval(sample, 65)
function finish() {
  clearInterval(timer)
  console.log('Catalog responses', counts)
  process.exit(0)
}
process.on('SIGTERM', finish)
setTimeout(finish, 300000)
