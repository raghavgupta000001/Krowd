import { useEffect, useRef, useState } from 'react'
import { Camera, ImageUp, ScanLine } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Direction = 'IN' | 'OUT'
type Submit = (direction: Direction, entry: { qrCodeIdentifier: string }) => Promise<void>
const valid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

async function decode(image: HTMLVideoElement | ImageBitmap, width: number, height: number) {
  const { default: read } = await import('jsqr')
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 900 / Math.max(width, height))
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return read(pixels.data, pixels.width, pixels.height)?.data.trim()
}

function CameraView({ finish }: { finish: (text?: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const done = useRef(finish)
  useEffect(() => {
    done.current = finish
  }, [finish])
  useEffect(() => {
    let active = true
    let stream: MediaStream | undefined
    let timer: number | undefined
    const element = video.current!
    const stop = () => stream?.getTracks().forEach((track) => track.stop())
    const sample = async () => {
      if (!active) return
      try {
        if (element.readyState >= 2) {
          const code = await decode(element, element.videoWidth, element.videoHeight)
          if (!active) return
          if (code) {
            done.current(code)
            return
          }
        }
        timer = window.setTimeout(sample, 220)
      } catch {
        if (active) done.current()
      }
    }
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (!active) {
          stop()
          return
        }
        element.srcObject = stream
        await element.play()
        await sample()
      } catch {
        if (active) done.current()
      }
    }
    void start()
    return () => {
      active = false
      clearTimeout(timer)
      stop()
      element.srcObject = null
    }
  }, [])
  return (
    <video
      className="rounded-xl max-h-72 w-full bg-black"
      autoPlay
      muted
      playsInline
      ref={video}
      aria-label="QR camera"
    />
  )
}

export default function PassReader({ submit, busy }: { submit: Submit; busy: boolean }) {
  const [direction, choose] = useState<Direction>('IN')
  const [camera, open] = useState(false)
  const [reading, setReading] = useState(false)
  const [error, fail] = useState('')
  const [code, set] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const accept = (text?: string) => {
    open(false)
    if (!text || (!valid.test(text) && !/^K1\.[a-f0-9-]{36}\.[a-f0-9-]{36}\.[\w-]{86}$/.test(text)))
      return fail('No valid pass found. Try a clearer QR image or enter the pass code.')
    fail('')
    set('')
    void submit(direction, { qrCodeIdentifier: text })
  }
  const upload = async (image: File) => {
    if (image.size > 8 * 1024 * 1024) return fail('Choose an image smaller than 8 MB.')
    setReading(true)
    try {
      const bitmap = await createImageBitmap(image)
      try {
        accept(await decode(bitmap, bitmap.width, bitmap.height))
      } finally {
        bitmap.close()
      }
    } catch {
      fail('Unable to read that image. Try a PNG or JPEG.')
    } finally {
      setReading(false)
    }
  }
  return (
    <fieldset disabled={busy || reading} className="panel stack min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2">
          <ScanLine />
          Scan a pass
        </h2>
        <div className="flex gap-2">
          {(['IN', 'OUT'] as const).map((d) => (
            <Button
              key={d}
              aria-pressed={direction === d}
              disabled={camera}
              variant={direction === d ? 'default' : 'outline'}
              onClick={() => choose(d)}
            >
              {d === 'IN' ? 'Entry' : 'Exit'}
            </Button>
          ))}
        </div>
      </div>
      <p className="text-sm">
        {direction === 'IN' ? 'Checks one person in.' : 'Checks one person out.'} QR images stay on
        this device.
      </p>
      {camera ? (
        <>
          <CameraView
            finish={(value) => {
              if (value) accept(value)
              else {
                open(false)
                fail('Camera unavailable. Allow camera access or choose a QR image.')
              }
            }}
          />
          <Button onClick={() => open(false)} variant="outline">
            Stop camera
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => {
                fail('')
                open(true)
              }}
            >
              <Camera className="mr-1.5" size={17} />
              Start camera
            </Button>
            <Button onClick={() => file.current?.click()} variant="outline">
              <ImageUp className="mr-1.5" size={17} />
              Choose QR image
            </Button>
            <input
              ref={file}
              type="file"
              style={{ display: 'none' }}
              accept="image/png,image/jpeg,image/webp"
              aria-label="Pass image"
              onChange={(e) => {
                const image = e.target.files?.[0]
                e.target.value = ''
                if (image) void upload(image)
              }}
            />
          </div>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              accept(code.trim())
            }}
          >
            <label className="flex-1 min-w-0">
              Pass code
              <input
                autoComplete="off"
                value={code}
                onChange={(e) => set(e.target.value)}
                required
                maxLength={200}
                placeholder="Paste pass code"
              />
            </label>
            <Button>{direction === 'IN' ? 'Record entry' : 'Record exit'}</Button>
          </form>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {(busy || reading) && <p role="status">Checking pass…</p>}
    </fieldset>
  )
}
