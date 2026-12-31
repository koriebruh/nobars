// Nobar's: appended to Firefox's own start script (firefox.mjs), so this runs with the rights of the browser
// itself, out of reach of the pages. It refuses every recording a page asks for, and films the tab for the room.
try {
  const { WebRTCParent } = ChromeUtils.importESModule('resource:///actors/WebRTCParent.sys.mjs')
  WebRTCParent.prototype.receiveMessage = function ({ name, data }) {
    if (name !== 'webrtc:Request') return
    const { callID, windowID } = data,
      [sound] = data.audioInputDevices
    // the sound a tab makes itself, which worker.mjs records from inside the page
    const own =
      sound?.mediaSource === 'audioCapture' && !data.videoInputDevices.length && this.browsingContext.top === this.browsingContext
    if (own) this.sendAsyncMessage('webrtc:Allow', { callID, windowID, devices: [sound.deviceIndex] })
    else this.sendAsyncMessage('webrtc:Deny', { callID, windowID })
  }
  const [port, token] = Services.env.get('NOBAR_CAPTURE').split(':')
  Services.env.set('NOBAR_CAPTURE', '')
  let filming = false
  const film = (win) => {
    filming = true
    const width = 1280,
      height = 720
    const socket = Cc['@mozilla.org/network/socket-transport-service;1']
      .getService(Ci.nsISocketTransportService)
      .createTransport([], '127.0.0.1', +port, null, null)
    // a pipe without a limit never blocks the browser; the worker reads as fast as it can
    const output = Cc['@mozilla.org/binaryoutputstream;1'].createInstance(Ci.nsIBinaryOutputStream)
    output.setOutputStream(socket.openOutputStream(0, 65536, 0xffffffff))
    output.writeBytes(token, token.length)
    const send = (type, data) => {
      output.write32(data.length + 1)
      output.write8(type)
      output.writeByteArray(data)
    }
    let encoders = [],
      wanted = '',
      video,
      source,
      waiting = 0,
      turn = Promise.resolve(),
      spares = [], // a picture is over a megabyte, so its memory is used again
      failures = 0,
      seen,
      seenAt = 0,
      keyAt = 0
    const quit = () => Services.startup.quit(Services.startup.eForceQuit) // the worker notices
    // Pages may not take all the memory of this computer.
    win.setInterval(async () => {
      const { memory, children } = await ChromeUtils.requestProcInfo()
      if (children.reduce((sum, child) => sum + child.memory, memory) > 3e9) quit()
    }, 3000)
    // from the worker, a line for each change: bitrate and formats
    const apply = (line) => {
      wanted = line
      const { bitrate, codecs } = JSON.parse(line)
      for (const encoder of encoders) if (encoder.state !== 'closed') encoder.close()
      encoders = codecs.map((codec) => {
        const [delta, key] = codec === 'vp8' ? [0, 1] : [3, 4]
        const encoder = new win.VideoEncoder({
          error() {
            if (++failures > 5) return quit()
            win.setTimeout(() => wanted === line && encoders.includes(encoder) && apply(line), 500)
          },
          output(chunk) {
            if (wanted !== line) return
            const data = new win.Uint8Array(chunk.byteLength)
            chunk.copyTo(data)
            send(chunk.type === 'key' ? key : delta, data)
          },
        })
        encoder.configure({
          codec: codec === 'vp8' ? 'vp8' : 'avc1.640020',
          width,
          height,
          bitrate: bitrate * 1000,
          framerate: 60,
          latencyMode: 'realtime',
          ...(codec === 'vp8' ? {} : { avc: { format: 'annexb' } }),
        })
        return encoder
      })
      seen = null
      keyAt = 0
      output.write32(0) // viewers reset their decoders
    }
    // Only changed pictures are encoded (at least two a second): a still page or a 24 fps film must not
    // make every viewer decode 60 frames a second. A key frame still comes every second.
    const frame = () => {
      video.requestVideoFrameCallback(frame)
      if (waiting > 2 || !encoders.length || video.videoWidth !== width) return
      if (encoders.some((e) => e.state !== 'configured' || e.encodeQueueSize > 4)) return
      waiting++
      const now = win.performance.now(),
        picture = new win.VideoFrame(video, { timestamp: Math.round(now * 1000) }),
        size = Math.ceil(picture.allocationSize() / 4),
        spare = spares.pop(),
        pixels = spare?.length === size ? spare : new win.Uint32Array(size),
        copied = picture.copyTo(pixels)
      turn = turn.then(async () => {
        try {
          await copied
          let same = seen?.length === pixels.length && now - seenAt < 500
          for (let i = 0; same && i < pixels.length; i++) same = seen[i] === pixels[i]
          if (same) return spares.push(pixels)
          if (seen) spares.push(seen)
          seen = pixels
          seenAt = now
          const keyFrame = now - keyAt >= 1000
          if (keyFrame) keyAt = now
          for (const encoder of encoders) encoder.encode(picture, { keyFrame })
        } catch {
          // the encoders were just replaced, or the tab went away: the next picture counts
        } finally {
          picture.close()
          waiting--
        }
      })
    }
    // The tab gets another window when Firefox moves it to another process.
    let current,
      following = false
    const follow = async () => {
      const tab = win.gBrowser.selectedBrowser,
        id = tab.outerWindowID
      if (following || !id || id === current || !tab.currentURI.spec.startsWith('http')) return
      current = id
      following = true
      try {
        const stream = await win.navigator.mediaDevices.getUserMedia({
          video: { mediaSource: 'browser', browserWindow: id, scrollWithPage: true, frameRate: 60, width, height },
        })
        for (const track of source?.getTracks() || []) track.stop()
        source = stream
        if (!video) {
          video = win.document.createElement('video')
          video.muted = true
          video.requestVideoFrameCallback(frame)
        }
        video.srcObject = stream
        await video.play()
      } catch {
        current = null // tried again below
      } finally {
        following = false
      }
    }
    win.setInterval(follow, 100)
    const input = Cc['@mozilla.org/scriptableinputstream;1'].createInstance(Ci.nsIScriptableInputStream)
    let pending = ''
    const listen = (stream) =>
      stream.asyncWait(
        {
          onInputStreamReady() {
            input.init(stream)
            try {
              const lines = (pending + input.read(input.available())).split('\n')
              pending = lines.pop()
              for (const line of lines) apply(line)
            } catch {
              return // the worker is gone, and takes Firefox with it
            }
            listen(stream)
          },
        },
        0,
        0,
        Services.tm.mainThread,
      )
    listen(socket.openInputStream(0, 0, 0).QueryInterface(Ci.nsIAsyncInputStream))
  }
  Services.obs.addObserver((opened) => {
    opened.addEventListener(
      'load',
      () => {
        if (!filming && opened.location.href === 'chrome://browser/content/browser.xhtml') film(opened)
      },
      { once: true },
    )
  }, 'domwindowopened')
} catch (error) {
  dump("Nobar's capture: " + error + '\n')
}
