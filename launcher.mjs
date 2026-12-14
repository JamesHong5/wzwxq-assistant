/**
 * 王者万象棋小助手 · 一键启动器
 *
 * 启动：node launcher.mjs（或双击同目录下的「启动器.cmd」）
 *  - 自动打开 http://localhost:<port>/ 控制面板
 *  - 点「启动」：在项目目录运行 npm run dev，端口就绪后自动弹出 http://localhost:5173/
 *  - 点「停止」：结束 dev server 进程树，释放 5173 端口
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import net from 'node:net';

const PROJECT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEV_PORT = 5173;
const PANEL_PORT = 8765;

/** 找到一个空闲的启动器端口 */
function findFreePort(start) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.once('listening', () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
    probe.listen(start, '127.0.0.1');
  });
}

/** 检测 5173 端口是否已被监听（vite 默认监听 IPv6 ::1，同时探测 IPv4/IPv6） */
function isDevUp() {
  const check = (host) =>
    new Promise((resolve) => {
      const sock = net.connect({ host, port: DEV_PORT }, () => {
        sock.destroy();
        resolve(true);
      });
      sock.on('error', () => resolve(false));
      sock.setTimeout(800, () => {
        sock.destroy();
        resolve(false);
      });
    });
  return Promise.all([check('127.0.0.1'), check('::1')]).then(([a, b]) => a || b);
}

/** 用系统默认浏览器打开 URL（Windows） */
function openBrowser(url) {
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

const state = { child: null, starting: false };

async function startDev() {
  if (state.child || state.starting) return { ok: false, message: 'dev server 已在运行或正在启动' };
  state.starting = true;
  try {
    // 端口若被僵尸进程占用，先尝试结束
    const up = await isDevUp();
    if (up) {
      state.starting = false;
      openBrowser(`http://localhost:${DEV_PORT}/`);
      return { ok: true, message: `端口 ${DEV_PORT} 已有服务在运行，已直接打开页面` };
    }
    state.child = spawn('npm', ['run', 'dev'], {
      cwd: PROJECT_DIR,
      shell: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    state.child.on('exit', () => {
      state.child = null;
      state.starting = false;
    });
    // 轮询等待端口就绪（最长 45s）
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 500));
      if (await isDevUp()) {
        openBrowser(`http://localhost:${DEV_PORT}/`);
        return { ok: true, message: 'dev server 已启动，浏览器已打开 http://localhost:5173/' };
      }
    }
    // 超时兜底：进程仍在运行则视为启动成功（首启可能较慢）
    if (state.child) {
      openBrowser(`http://localhost:${DEV_PORT}/`);
      return { ok: true, message: 'dev server 已启动（响应较慢），浏览器已打开 http://localhost:5173/' };
    }
    return { ok: false, message: '启动失败：npm run dev 进程已退出，请检查 npm/node 是否可用' };
  } catch (e) {
    return { ok: false, message: `启动失败：${e.message}` };
  } finally {
    state.starting = false;
  }
}

async function stopDev() {
  if (state.child) {
    try {
      // Windows 下用 taskkill 结束整棵进程树
      if (process.platform === 'win32') {
        spawn('taskkill', ['/PID', String(state.child.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        state.child.kill('SIGTERM');
      }
    } catch { /* ignore */ }
    state.child = null;
  }
  // 兜底：等待端口释放
  for (let i = 0; i < 10 && (await isDevUp()); i++) {
    await new Promise((r) => setTimeout(r, 500));
  }
  const stillUp = await isDevUp();
  return {
    ok: !stillUp,
    message: stillUp ? '端口 5173 仍被占用，请手动关闭占用进程' : 'dev server 已停止，端口已释放',
  };
}

const PAGE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>王者万象棋小助手 · 启动器</title>
<style>
  :root { --bg:#0b0e14; --card:#141a24; --gold:#e8b64c; --red:#e5484d; --green:#3ddc84; --text:#e8e6df; --muted:#8a93a6; }
  * { margin:0; padding:0; box-sizing:border-box; }
  body { background:var(--bg); color:var(--text); font-family:"Noto Sans SC",system-ui,sans-serif; min-height:100vh; display:flex; align-items:center; justify-content:center; }
  .panel { background:var(--card); border:1px solid #2a3345; border-radius:16px; padding:40px 48px; width:420px; text-align:center; box-shadow:0 20px 60px rgba(0,0,0,.5); }
  h1 { font-size:22px; color:var(--gold); margin-bottom:6px; letter-spacing:1px; }
  .sub { color:var(--muted); font-size:13px; margin-bottom:28px; }
  .status { display:flex; align-items:center; justify-content:center; gap:8px; font-size:14px; margin-bottom:24px; min-height:22px; }
  .dot { width:10px; height:10px; border-radius:50%; background:var(--muted); }
  .dot.on { background:var(--green); box-shadow:0 0 10px var(--green); }
  .dot.starting { background:var(--gold); animation:pulse 1s infinite; }
  @keyframes pulse { 50% { opacity:.35; } }
  .btn { display:block; width:100%; padding:14px 0; font-size:16px; border:none; border-radius:10px; cursor:pointer; font-weight:600; transition:all .2s; }
  .btn-start { background:linear-gradient(135deg,#e8b64c,#c98f2b); color:#1a1206; margin-bottom:12px; }
  .btn-start:hover { filter:brightness(1.1); transform:translateY(-1px); }
  .btn-stop { background:transparent; color:var(--red); border:1px solid rgba(229,72,77,.4); }
  .btn-stop:hover { background:rgba(229,72,77,.12); }
  .btn:disabled { opacity:.35; cursor:not-allowed; transform:none; }
  .msg { margin-top:18px; font-size:12px; color:var(--muted); min-height:16px; word-break:break-all; }
  .link { color:var(--gold); text-decoration:none; }
</style>
</head>
<body>
<div class="panel">
  <h1>王者万象棋小助手</h1>
  <div class="sub">一键启动器 · 三步搞定本局阵容选择</div>
  <div class="status"><span class="dot" id="dot"></span><span id="statusText">已停止</span></div>
  <button class="btn btn-start" id="startBtn">▶ 启动服务器</button>
  <button class="btn btn-stop" id="stopBtn">■ 停止服务器</button>
  <div class="msg" id="msg"></div>
</div>
<script>
  const $ = (id) => document.getElementById(id);
  async function api(action) {
    try {
      const res = await fetch('/api/' + action, { method: 'POST' });
      return await res.json();
    } catch { return { ok:false, message:'启动器服务无响应' }; }
  }
  async function refresh() {
    try {
      const res = await fetch('/api/status');
      const s = await res.json();
      const running = s.running;
      $('dot').className = 'dot' + (s.starting ? ' starting' : running ? ' on' : '');
      $('statusText').textContent = s.starting ? '启动中…' : running ? '运行中 · http://localhost:5173/' : '已停止';
      $('startBtn').disabled = running || s.starting;
      $('stopBtn').disabled = !running && !s.starting;
    } catch {}
  }
  $('startBtn').onclick = async () => {
    $('startBtn').disabled = true;
    $('msg').textContent = '正在启动 npm run dev…';
    const r = await api('start');
    $('msg').textContent = r.message;
    refresh();
  };
  $('stopBtn').onclick = async () => {
    $('stopBtn').disabled = true;
    $('msg').textContent = '正在停止…';
    const r = await api('stop');
    $('msg').textContent = r.message;
    refresh();
  };
  refresh();
  setInterval(refresh, 1500);
</script>
</body>
</html>`;

const server = createServer(async (req, res) => {
  const send = (code, data) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(PAGE);
  }
  if (req.method === 'GET' && req.url === '/api/status') {
    const running = !!(state.child || (await isDevUp()));
    return send(200, { running, starting: state.starting });
  }
  if (req.method === 'POST' && req.url === '/api/start') {
    return send(200, await startDev());
  }
  if (req.method === 'POST' && req.url === '/api/stop') {
    return send(200, await stopDev());
  }
  send(404, { ok: false, message: 'not found' });
});

const port = await findFreePort(PANEL_PORT);
server.listen(port, '127.0.0.1', () => {
  const url = `http://localhost:${port}/`;
  console.log(`启动器已就绪：${url}`);
  console.log('控制面板已自动打开。关闭此窗口不影响已启动的 dev server。');
  openBrowser(url);
});
