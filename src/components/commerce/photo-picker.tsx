'use client'

// Photo picker - built for market vendors on low-end phones:
//   • "Take photo" opens the camera directly (capture="environment") - for a
//     trader standing in front of their stock, the camera IS the flow.
//   • "Choose photo" opens the gallery for already-taken pictures.
//   • Each selected file uploads immediately; thumbnails show honest progress
//     and failures (never a fake success).
// Used for listing photos (up to 4) and the shop photo (1).

import { useId, useRef, useState } from 'react'
import { Camera, ImagePlus, Loader2, X } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { apiFetch } from '@/lib/client'
import { cn } from '@/lib/utils'

// Normalize photos in the browser before upload. This works on mobile browsers
// without native image libraries in Cloudflare Workers, strips EXIF/GPS metadata,
// and keeps downloads manageable for customers on slow connections.
export type PhotoMetadata = { url: string; width: number; height: number; dominantColor: string }

async function preparePhoto(file: File): Promise<{ file: File; width: number; height: number; dominantColor: string }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Choose an image from your gallery.')
  }

  // Prefer ImageBitmap where available, but retain an HTMLImageElement path
  // for older/mobile Safari browsers that do not implement createImageBitmap.
  let width = 0
  let height = 0
  let drawSource: CanvasImageSource
  let bitmap: ImageBitmap | null = null
  let objectUrl: string | null = null

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file)
        width = bitmap.width
        height = bitmap.height
        drawSource = bitmap
      } catch {
        // Some browser/image combinations reject ImageBitmap but can still
        // decode the same file through a regular image element.
        objectUrl = URL.createObjectURL(file)
        const image = await loadImage(objectUrl)
        width = image.naturalWidth
        height = image.naturalHeight
        drawSource = image
      }
    } else {
      objectUrl = URL.createObjectURL(file)
      const image = await loadImage(objectUrl)
      width = image.naturalWidth
      height = image.naturalHeight
      drawSource = image
    }

    if (!width || !height) {
      throw new Error('This photo could not be opened. Choose a JPG, PNG or WebP image.')
    }

    const scale = Math.min(1, 1200 / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not prepare this photo. Please try again.')

    // JPEG has no alpha channel, so flatten transparent PNGs onto white first
    // (otherwise transparent pixels turn black).
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(drawSource, 0, 0, canvas.width, canvas.height)

    // Always encode JPEG. Telegram only accepts JPEG for inline photo results,
    // so WebP originals could never appear in the bot; every browser can encode
    // JPEG, and at the 1200px cap above a photo stays far below Telegram's 5MB
    // URL limit. The feed thumbnail below stays WebP because the bot never uses it.
    const blob = await canvasToBlob(canvas, 'image/jpeg', 0.86)
    if (blob.type !== 'image/jpeg') throw new Error('Could not prepare this photo. Please try again.')

    const sample = document.createElement('canvas')
    sample.width = 8
    sample.height = 8
    const sampleContext = sample.getContext('2d', { willReadFrequently: true })
    let dominantColor = '#e5e7eb'
    if (sampleContext) {
      sampleContext.drawImage(canvas, 0, 0, 8, 8)
      const pixels = sampleContext.getImageData(0, 0, 8, 8).data
      let red = 0
      let green = 0
      let blue = 0
      let count = 0
      for (let index = 0; index < pixels.length; index += 4) {
        if ((pixels[index + 3] ?? 0) < 24) continue
        red += pixels[index] ?? 0
        green += pixels[index + 1] ?? 0
        blue += pixels[index + 2] ?? 0
        count++
      }
      if (count > 0) {
        dominantColor = '#' + [red, green, blue]
          .map((channel) => Math.round(channel / count).toString(16).padStart(2, '0'))
          .join('')
      }
    }
    const stem = file.name.replace(/\.[^.]+$/, '') || 'photo'
    return {
      file: new File([blob], `${stem}.jpg`, { type: 'image/jpeg', lastModified: Date.now() }),
      width,
      height,
      dominantColor,
    }
  } finally {
    bitmap?.close()
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('This photo could not be opened. Choose a JPG, PNG or WebP image.'))
    image.src = src
  })
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Could not prepare this photo. Please try again.'))
    }, type, quality)
  })
}

 // Generate a tiny feed rendition in the browser. This avoids requiring a native
 // image library inside Cloudflare Workers and keeps full-size photos untouched.
 async function prepareThumbnail(file: File): Promise<File | null> {
   let bitmap: ImageBitmap | null = null
   let objectUrl: string | null = null
   try {
     let source: CanvasImageSource
     let width = 0
     let height = 0
     if (typeof createImageBitmap === 'function') {
       try {
         bitmap = await createImageBitmap(file)
         source = bitmap
         width = bitmap.width
         height = bitmap.height
       } catch {
         objectUrl = URL.createObjectURL(file)
         const image = await loadImage(objectUrl)
         source = image
         width = image.naturalWidth
         height = image.naturalHeight
       }
     } else {
       objectUrl = URL.createObjectURL(file)
       const image = await loadImage(objectUrl)
       source = image
       width = image.naturalWidth
       height = image.naturalHeight
     }
     if (!width || !height) return null
     const scale = Math.min(1, 360 / Math.max(width, height))
     const canvas = document.createElement('canvas')
     canvas.width = Math.max(1, Math.round(width * scale))
     canvas.height = Math.max(1, Math.round(height * scale))
     const context = canvas.getContext('2d')
     if (!context) return null
     context.drawImage(source, 0, 0, canvas.width, canvas.height)
     const blob = await canvasToBlob(canvas, 'image/webp', 0.72).catch(() => null)
     // If this browser cannot encode WebP, keep the upload working; the UI can
     // safely fall back to the original photo instead of saving a bad thumbnail.
     if (!blob || blob.type !== 'image/webp') return null
     const stem = file.name.replace(/\.[^.]+$/, '') || 'photo'
     return new File([blob], `${stem}.thumb.webp`, { type: 'image/webp', lastModified: Date.now() })
   } catch {
     return null
   } finally {
     bitmap?.close()
     if (objectUrl) URL.revokeObjectURL(objectUrl)
   }
 }

interface PhotoPickerProps {
  value: string[]
  onChange: (photos: string[]) => void
  max?: number
  /** Single-photo mode (shop avatar or cover) stores one URL. */
  single?: boolean
  /** Wide preview and replace controls for a shop cover image. */
  cover?: boolean
  label?: string
  photoMetadata?: PhotoMetadata[]
  onPhotoMetadataChange?: (metadata: PhotoMetadata[]) => void
}

export function PhotoPicker({ value, onChange, max = 4, single = false, cover = false, label, photoMetadata = [], onPhotoMetadataChange }: PhotoPickerProps) {
  const { toast } = useToast()
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [failedPhoto, setFailedPhoto] = useState<File | null>(null)
  const [uploadError, setUploadError] = useState('')
  const inputId = useId().replace(/:/g, '')
  const cameraId = `${inputId}-camera`
  const galleryId = `${inputId}-gallery`

  const full = value.length >= max

  async function prepareAndUpload(file: File): Promise<{ url: string; retryFile: File; metadata: PhotoMetadata }> {
    const prepared = await preparePhoto(file)
    const thumbnail = await prepareThumbnail(prepared.file)
    // Send photo bytes to our authenticated Worker. This avoids a
    // cross-origin browser PUT to Supabase, which can fail at CORS/preflight.
    const form = new FormData()
    form.append('file', prepared.file, prepared.file.name)
    if (thumbnail) form.append('thumbnail', thumbnail, thumbnail.name)
    const uploaded = await apiFetch<{ url: string }>('/api/upload/local', {
      method: 'POST',
      body: form,
    })
    return {
      url: uploaded.url,
      retryFile: prepared.file,
      metadata: { url: uploaded.url, width: prepared.width, height: prepared.height, dominantColor: prepared.dominantColor },
    }
  }

  async function uploadFile(file: File) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setFailedPhoto(null)
    setUploadError('')
    let retryFile = file
    try {
      const result = await prepareAndUpload(file)
      retryFile = result.retryFile
      onChange(single ? [result.url] : [...value, result.url].slice(0, max))
      onPhotoMetadataChange?.(single
        ? [result.metadata]
        : [...photoMetadata.filter((item) => item.url !== result.url), result.metadata].slice(-max))
      setFailedPhoto(null)
      setUploadError('')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Choose a JPG, PNG or WebP photo under 8 MB.'
      setFailedPhoto(retryFile)
      setUploadError(message)
      toast({
        title: 'Photo could not be uploaded',
        description: message,
        variant: 'destructive',
      })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  async function upload(files: FileList | null) {
    if (!files || busyRef.current) return
    const selected = Array.from(files)
    const remaining = single ? 1 : Math.max(0, max - value.length)
    const queue = selected.slice(0, remaining)
    if (selected.length > queue.length) {
      toast({
        title: 'Photo limit reached',
        description: 'You can add ' + remaining + ' more photo' + (remaining === 1 ? '' : 's') + '.',
        variant: 'default',
      })
    }
    if (queue.length === 0) return

    busyRef.current = true
    setBusy(true)
    setFailedPhoto(null)
    setUploadError('')
    try {
      let nextPhotos = [...value]
      let nextMetadata = [...photoMetadata]
      for (const file of queue) {
        let retryFile = file
        try {
          const result = await prepareAndUpload(file)
          retryFile = result.retryFile
          nextPhotos = single ? [result.url] : [...nextPhotos, result.url].slice(0, max)
          nextMetadata = single
            ? [result.metadata]
            : [...nextMetadata.filter((item) => item.url !== result.url), result.metadata].slice(-max)
          onChange(nextPhotos)
          onPhotoMetadataChange?.(nextMetadata)
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Choose a JPG, PNG or WebP photo under 8 MB.'
          setFailedPhoto(retryFile)
          setUploadError(message)
          toast({
            title: 'Photo could not be uploaded',
            description: message + ' Any photos already uploaded are kept.',
            variant: 'destructive',
          })
          break
        }
      }
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  function remove(url: string) {
    onChange(value.filter((v) => v !== url))
    onPhotoMetadataChange?.(photoMetadata.filter((item) => item.url !== url))
  }

  return (
    <div>
      <input
        id={cameraId}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => {
          upload(e.target.files)
          e.currentTarget.value = ''
        }}
      />
      <input
        id={galleryId}
        type="file"
        accept="image/*"
        multiple={!single}
        className="sr-only"
        onChange={(e) => {
          upload(e.target.files)
          // Allow the same gallery photo to be selected again after a failed
          // upload or after replacing the current image.
          e.currentTarget.value = ''
        }}
      />

      {single && cover ? (
        <div className="space-y-2">
          {value[0] ? (
            <div className="relative overflow-hidden rounded-md border bg-secondary/30">
              <img src={value[0]} alt="Shop cover preview" className="h-28 w-full object-cover sm:h-36" />
              <button
                type="button"
                onClick={() => onChange([])}
                className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full border bg-card/95 text-muted-foreground hover:text-destructive"
                aria-label="Remove shop cover photo"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          ) : (
            <div className="flex h-28 items-center justify-center rounded-md border border-dashed bg-secondary/30 px-3 text-center text-xs text-muted-foreground sm:h-36">
              No cover photo yet
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <label htmlFor={cameraId} className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium hover:bg-accent', busy && 'pointer-events-none opacity-60')}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Camera className="size-4" aria-hidden />}
              {busy ? 'Uploading…' : 'Take photo'}
            </label>
            <label htmlFor={galleryId} className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium hover:bg-accent', busy && 'pointer-events-none opacity-60')}>
              <ImagePlus className="size-4" aria-hidden /> Choose photo
            </label>
          </div>
          <p className="text-xs text-muted-foreground">Use a wide landscape photo. JPG, PNG or WebP; up to 8 MB.</p>
        </div>
      ) : single ? (
        <div className="flex items-center gap-3">
          {value[0] ? (
            <div className="relative shrink-0">
              <img
                src={value[0]}
                alt="Shop photo"
                className="size-16 rounded-full border object-cover"
              />
              <button
                type="button"
                onClick={() => onChange([])}
                className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full border bg-card text-muted-foreground hover:text-destructive"
                aria-label="Remove shop photo"
              >
                <X className="size-3" aria-hidden />
              </button>
            </div>
          ) : (
            <div className="flex size-16 shrink-0 items-center justify-center rounded-full border border-dashed bg-secondary/40 text-muted-foreground">
              {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <ImagePlus className="size-5" aria-hidden />}
            </div>
          )}
          <div className="min-w-0 space-y-2">
            <p className="text-sm text-muted-foreground">
              {value[0] ? 'Looking good. Buyers see this next to your name.' : 'Add a real photo of your shop to build trust.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <label
                htmlFor={cameraId}
                className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium hover:bg-accent', busy && 'pointer-events-none opacity-60')}
              >
                <Camera className="size-4" aria-hidden /> Take photo
              </label>
              <label
                htmlFor={galleryId}
                className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium hover:bg-accent', busy && 'pointer-events-none opacity-60')}
              >
                <ImagePlus className="size-4" aria-hidden /> {value[0] ? 'Change photo' : 'Choose from gallery'}
              </label>
            </div>
            <p className="text-xs text-muted-foreground">JPG, PNG or WebP; up to 8 MB.</p>
          </div>
        </div>
      ) : (
        <div>
          <div className="flex flex-wrap gap-2">
            {value.map((url) => (
              <div key={url} className="group relative size-20 overflow-hidden rounded-md border bg-secondary/30">
                <img src={url} alt="Listing photo" className="size-full object-cover" />
                <button
                  type="button"
                  onClick={() => remove(url)}
                  className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full border bg-card/95 text-muted-foreground hover:text-destructive"
                  aria-label="Remove photo"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </div>
            ))}

            {!full || value.length === 0 ? (
              <label
                htmlFor={cameraId}
                className={cn(
                  'flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-md border border-dashed bg-secondary/30 text-muted-foreground transition-colors hover:bg-accent',
                  busy && 'pointer-events-none opacity-60',
                )}
                aria-label="Take a photo"
              >
                {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Camera className="size-5" aria-hidden />}
                <span className="text-[11px] font-medium">{busy ? 'Uploading…' : 'Take photo'}</span>
              </label>
            ) : null}

            {!full ? (
              <label
                htmlFor={galleryId}
                className={cn(
                  'flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-md border border-dashed bg-secondary/30 text-muted-foreground transition-colors hover:bg-accent',
                  busy && 'pointer-events-none opacity-60',
                )}
                aria-label="Choose from gallery"
              >
                <ImagePlus className="size-5" aria-hidden />
                <span className="text-[11px] font-medium">Gallery</span>
              </label>
            ) : null}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {label ?? `Up to ${max} photos. Real photos get more calls.`}
            {value.length > 0 ? ` (${value.length}/${max})` : ''}
          </p>
          <div className="mt-3 rounded-md border bg-accent/30 p-3" role="note" aria-label="Tips for better listing photos">
            <p className="text-sm font-semibold text-foreground">Tips for better photos</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-muted-foreground">
              <li>Use daylight or bright, even lighting.</li>
              <li>Show the whole item and keep it in focus.</li>
              <li>Choose a simple background and keep other things out of the way.</li>
              <li>Add different angles or close-ups of important details.</li>
              <li>For food, show the actual portion. For used items, show any wear honestly.</li>
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">Take the photo straight from your phone. Mudaala keeps the seller's real photo; it does not add a fake background.</p>
          </div>
        </div>
      )}
      {uploadError && failedPhoto ? (
        <div className="mt-3 rounded-lg border border-destructive/25 bg-destructive/5 p-3" role="group" aria-label="Photo upload help">
          <p className="text-sm font-medium text-foreground" role="alert">{uploadError}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Your photo is kept here. Retry the upload before leaving this form. If it keeps failing, <a href="mailto:support@mudaala.store?subject=Mudaala%20photo%20upload%20problem" className="font-semibold text-primary underline underline-offset-4">contact Mudaala support</a>.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void uploadFile(failedPhoto)}
              disabled={busy}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-60"
            >
              {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
              {busy ? 'Retrying…' : 'Retry upload'}
            </button>
            <button type="button" onClick={() => { setFailedPhoto(null); setUploadError('') }} disabled={busy} className="min-h-9 rounded-md border px-3 py-2 text-xs font-medium disabled:opacity-60">
              Dismiss
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
