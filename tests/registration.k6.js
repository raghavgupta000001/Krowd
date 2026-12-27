import http from 'k6/http'
import exec from 'k6/execution'
import { check, sleep } from 'k6'

export const options = {
  scenarios: {
    burst: {
      executor: 'shared-iterations',
      vus: 32,
      iterations: fixture.headers.length,
      maxDuration: '2m',
    },
  },
  thresholds: { checks: ['rate==1'] },
}
export default function () {
  const i = exec.scenario.iterationInTest
  const headers = fixture.headers[i]
  let target = i % 2 && i < 64 ? fixture.alternate : fixture.url
  for (let attempt = 0; attempt < 20; attempt++) {
    const response = http.post(target + '/join', null, { headers, timeout: '6s' })
    if (response.status === 201) {
      check(response, {
        'booking outcome returned': (r) => ['CONFIRMED', 'WAITLISTED'].includes(r.json('state')),
      })
      return
    }
    if (![0, 429, 502, 503, 504].includes(response.status)) break
    target = fixture.url
    sleep(Number(response.headers['Retry-After'] || 1) + Math.random() / 4)
  }
  check(false, { 'booking outcome returned': (ok) => ok })
}
