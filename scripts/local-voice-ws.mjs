import fs from 'node:fs';
import http from 'node:http';
import { registerHooks } from 'node:module';
import { WebSocketServer } from 'ws';

// Allow standalone Node runner to resolve Next.js `import 'server-only'` markers cleanly
if (typeof registerHooks === 'function') {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'server-only') {
        return { shortCircuit: true, url: 'data:text/javascript,export default {};' };
      }
      return nextResolve(specifier, context);
    },
  });
}

const { verifyVoiceSessionToken } = await import('../src/lib/aiVoiceHelpers.js');
const { handleVoiceStreamConnection } = await import('../src/lib/aiVoiceRealtimeStream.js');

// Load .env.local so local WebSocket server shares the exact workspace keys as `next dev`
try {
  for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (match) {
      const k = match[1].trim();
      const v = match[2].trim().replace(/^['"]|['"]$/g, '');
      if (!process.env[k]) process.env[k] = v;
    }
  }
} catch (_) {}

const PORT = Number(process.env.VOICE_WS_PORT || 3002);

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ready: true, service: 'AI Voice Local Realtime WebSocket Server', port: PORT }));
});

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || `localhost:${PORT}`}`);
    if (!url.pathname.startsWith('/api/ai/voice/stream')) {
      socket.destroy();
      return;
    }
    const token = url.searchParams.get('token') || '';
    const session = verifyVoiceSessionToken(token);
    if (!session) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    const urlOrigin = String(process.env.NEXT_PUBLIC_APP_URL || `http://localhost:3000`).replace(/\/+$/, '');
    wss.handleUpgrade(req, socket, head, (ws) => {
      handleVoiceStreamConnection(ws, { session, token, urlOrigin });
    });
  } catch {
    socket.destroy();
  }
});

server.listen(PORT, () => {
  console.log(`AI Voice Local WebSocket server listening on ws://localhost:${PORT}/api/ai/voice/stream`);
});
