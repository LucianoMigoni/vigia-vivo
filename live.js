// Decodes and shows the live packets. Shared by the PC window and the page on GitHub.
const LIVE_CONFIG = 5, LIVE_VIDEO = 6, LIVE_AUDIO = 7

/** "avc1.PPCCLL" comes from the three bytes after the SPS header. */
function avcCodec (data) {
  for (let i = 0; i + 7 < data.length; i++) {
    if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1 && (data[i + 3] & 31) === 7) {
      return 'avc1.' + [...data.subarray(i + 4, i + 7)].map((b) => b.toString(16).padStart(2, '0')).join('')
    }
  }
}

class LiveView {
  #canvas; #pen; #note; #soundBox
  #rotation = 0; #video = null; #audio = null; #sound = null; #playAt = 0

  constructor (canvas, note, soundBox) {
    this.#canvas = canvas
    this.#pen = canvas.getContext('2d')
    this.#note = note
    this.#soundBox = soundBox
  }

  #draw (frame) {
    const canvas = this.#canvas, pen = this.#pen
    const sideways = this.#rotation % 180 !== 0
    const w = frame.displayWidth, h = frame.displayHeight
    canvas.width = sideways ? h : w
    canvas.height = sideways ? w : h
    pen.translate(canvas.width / 2, canvas.height / 2)
    pen.rotate(this.#rotation * Math.PI / 180)
    pen.drawImage(frame, -w / 2, -h / 2)
    frame.close()
    this.#note.textContent = ''
  }

  #play (data) {
    const sound = this.#sound
    if (!sound) return data.close()
    const buffer = sound.createBuffer(data.numberOfChannels, data.numberOfFrames, data.sampleRate)
    data.copyTo(buffer.getChannelData(0), { planeIndex: 0, format: 'f32-planar' })
    data.close()
    if (!this.#soundBox.checked) return
    // Too late or too far ahead: start over close to the present.
    if (this.#playAt < sound.currentTime || this.#playAt > sound.currentTime + 1) this.#playAt = sound.currentTime + 0.15
    const source = new AudioBufferSourceNode(sound, { buffer })
    source.connect(sound.destination)
    source.start(this.#playAt)
    this.#playAt += buffer.duration
  }

  /** Stops decoding, clears the picture and shows the reason. */
  close (reason) {
    if (this.#video?.state === 'configured') this.#video.close()
    if (this.#audio?.state === 'configured') this.#audio.close()
    this.#sound?.close()
    this.#video = this.#audio = this.#sound = null
    this.#clear(reason)
  }

  #clear (reason) {
    this.#pen.clearRect(0, 0, this.#canvas.width, this.#canvas.height)
    this.#note.textContent = reason
  }

  packet (type, payload) {
    if (type === LIVE_CONFIG) return this.#configure(JSON.parse(new TextDecoder().decode(payload)))
    const key = payload[0] === 1
    const timestamp = Number(new DataView(payload.buffer, payload.byteOffset).getBigInt64(1))
    const data = payload.subarray(9)
    if (type === LIVE_AUDIO && this.#audio?.state === 'configured') this.#audio.decode(new EncodedAudioChunk({ type: 'key', timestamp, data }))
    if (type === LIVE_VIDEO) {
      if (key) {
        const codec = avcCodec(data)
        if (this.#video?.state !== 'configured' || this.#video.codec !== codec) {
          if (this.#video?.state === 'configured') this.#video.close()
          this.#video = new VideoDecoder({ output: (frame) => this.#draw(frame), error: (e) => console.error(e) })
          this.#video.configure({ codec, optimizeForLatency: true })
          this.#video.codec = codec
        }
      }
      if (this.#video?.state === 'configured') this.#video.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp, data }))
    }
  }

  #configure (config) {
    this.#rotation = config.rotation
    if (this.#audio?.state === 'configured') this.#audio.close()
    this.#audio = null
    if (config.audio && globalThis.AudioDecoder) { // older iPhones can show the picture but not decode the sound
      this.#sound ??= new AudioContext()
      this.#audio = new AudioDecoder({ output: (data) => this.#play(data), error: (e) => console.error(e) })
      this.#audio.configure({ codec: 'mp4a.40.2', sampleRate: 16000, numberOfChannels: 1, description: Uint8Array.from(config.audio.match(/../g), (h) => parseInt(h, 16)) })
    }
    if (!config.video) this.#clear('Solo audio: la cámara está en pausa')
  }
}
