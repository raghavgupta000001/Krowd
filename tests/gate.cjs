const net = require('node:net')
const { once } = require('node:events')

module.exports = async function gate(port, online = true) {
  const sockets = new Set()
  const server = net.createServer((socket) => {
    if (!online) return socket.destroy()
    const peer = net.connect(port, '127.0.0.1')
    for (const connection of [socket, peer]) {
      sockets.add(connection)
      connection.on('error', () => connection.destroy())
      connection.on('close', () => {
        sockets.delete(connection)
        peer.destroy()
        socket.destroy()
      })
    }
    socket.pipe(peer).pipe(socket)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  function disconnect() {
    online = false
    for (const socket of sockets) socket.destroy()
  }
  return {
    port: server.address().port,
    disconnect,
    reconnect() {
      online = true
    },
    close() {
      disconnect()
      server.close()
    },
  }
}
