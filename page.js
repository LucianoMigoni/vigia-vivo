const $ = (id) => document.getElementById(id)
const CONNECT_MS = 30_000
const QUIET_MS = 6000, LOST_MS = 20_000
const NO_ANSWER = 'No hubo respuesta. Revisá la contraseña y que Vigía esté abierto en la PC.'
const view = new LiveView($('video'), $('note'), $('sound'))
let leave = () => {}

/** Connects to the program on the PC. Resolves when both ends proved they have the password. */
async function enter (password, site) {
  const secret = await deriveSecret(password, site)
  const peer = new Peer(crypto.randomUUID())
  let conn, timer, opened = false, ended = false, online = false, lastData = 0

  await new Promise((resolve, reject) => {
    const end = (message) => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      clearInterval(watch)
      leave = () => {}
      peer.destroy()
      if (opened) show(false, message)
      else reject(new Error(message))
    }
    leave = () => end('')
    // A cut takes the browser half a minute to notice, and meanwhile the last picture would look live.
    const watch = setInterval(() => {
      const quiet = Date.now() - lastData
      if (!opened || !online || quiet < QUIET_MS) return
      if (quiet > LOST_MS) return end('Se cortó la señal.')
      $('status').textContent = $('note').textContent = 'Sin señal'
    }, 1000)
    timer = setTimeout(() => end('No se pudo conectar desde esta red. Probá con otro Wi-Fi o con datos móviles.'), CONNECT_MS)

    const receive = async (data) => {
      if (ended) return
      lastData = Date.now()
      if (!opened) {
        if (!await checkProof(secret, 'pc', ...sdps(), data)) return end('La PC no pudo demostrar que es la tuya. No se mostró nada.')
        clearTimeout(timer)
        opened = true
        return resolve()
      }
      if (typeof data !== 'string') {
        if ($('status').textContent === 'Sin señal') $('status').textContent = 'En vivo'
        return view.packet(new Uint8Array(data, 0, 1)[0], new Uint8Array(data, 1))
      }
      online = JSON.parse(data).online
      $('status').textContent = online ? 'En vivo' : 'Celular desconectado'
      view.close(online ? 'Esperando la imagen…' : 'La PC no tiene conexión con el celular')
    }
    const sdps = () => [conn.peerConnection.localDescription.sdp, conn.peerConnection.remoteDescription.sdp]

    peer.on('error', (e) => { if (!opened) end(e.type === 'peer-unavailable' ? NO_ANSWER : `No se pudo conectar: ${e.message}`) })
    peer.on('open', () => {
      conn = peer.connect(splitSecret(secret).id, PEER_OPTIONS)
      let queue = Promise.resolve()
      conn.on('data', (data) => { queue = queue.then(() => receive(data)).catch((e) => end(e.message)) })
      conn.on('open', async () => conn.send(await prove(secret, 'page', ...sdps())))
      conn.on('close', () => end('Se cortó la conexión.'))
      conn.on('error', () => end('Se cortó la conexión.'))
    })
  })
}

function show (watching, status) {
  $('enter').hidden = watching
  $('viewer').hidden = !watching
  $('status').textContent = status
  if (!watching) view.close('')
}

$('enter').onsubmit = async (e) => {
  e.preventDefault()
  $('submit').disabled = true
  $('status').textContent = 'Conectando…'
  try {
    await enter($('password').value, location.host + location.pathname.replace(/[^/]*$/, ''))
    $('enter').hidden = true
    $('viewer').hidden = false
  } catch (error) { show(false, error.message) }
  $('submit').disabled = false
}
$('leave').onclick = () => leave()
addEventListener('pagehide', () => leave())
