// 通过 Chrome DevTools 协议驱动真实界面做冒烟测试
// 用法：先以 --remote-debugging-port=9222 启动应用，再运行本脚本
const fs = require('fs');
const path = require('path');

const PORT = 9222;
let msgId = 0;
const pending = new Map();
let ws = null;

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

function evaluate(expression) {
  return send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }).then((r) => {
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'eval exception');
    return r.result ? r.result.value : undefined;
  });
}

async function main() {
  // 找到页面 target
  const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json());
  const page = list.find((t) => t.type === 'page' && /index\.html/.test(t.url));
  if (!page) throw new Error('未找到应用页面 target');

  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? reject(new Error(m.error.message)) : resolve(m.result);
    }
  };

  let pass = 0;
  let fail = 0;
  const check = (name, cond) => {
    if (cond) { pass++; console.log(`  ✅ ${name}`); }
    else { fail++; console.log(`  ❌ ${name}`); }
  };

  console.log('[1] 初始界面');
  check('初始时间 25:00', (await evaluate(`document.getElementById('time').textContent`)) === '25:00');
  check('阶段标签为「专注」', (await evaluate(`document.getElementById('phase-label').textContent`)) === '专注');
  check('今日计数为 0', (await evaluate(`document.getElementById('today-count').textContent`)) === '0');
  check('API 已注入', await evaluate(`typeof window.api === 'object' && typeof window.api.recordPomodoro === 'function'`));

  console.log('[2] 开始 / 暂停');
  check('点击开始 → running', await evaluate(`(document.getElementById('btn-start').click(), running === true && document.getElementById('btn-start').textContent === '暂停')`));
  check('再次点击 → 暂停', await evaluate(`(document.getElementById('btn-start').click(), running === false)`));

  console.log('[3] 完成一个专注（模拟倒计时结束）');
  const r3 = await evaluate(`(async () => {
    cycleCount = 0;
    remainingMs = 0;
    await completePhase();
    return { phase, cycleCount, todayCount, time: document.getElementById('time').textContent, todayEl: document.getElementById('today-count').textContent, dotsDone: document.querySelectorAll('#dots .dot.done').length };
  })()`);
  check('进入短休息', r3.phase === 'short');
  check('cycleCount = 1', r3.cycleCount === 1);
  check('今日计数 = 1', r3.todayCount === 1 && r3.todayEl === '1');
  check('显示短休息时长 05:00', r3.time === '05:00');
  check('进度点点亮 1 个', r3.dotsDone === 1);

  console.log('[4] 每第 N 个专注后进入长休息');
  const r4 = await evaluate(`(async () => {
    setPhase('focus'); // 回到专注阶段
    cycleCount = 3;    // 已累计 3 个
    remainingMs = 0;
    await completePhase(); // 第 4 个完成
    return { phase, cycleCount };
  })()`);
  check('进入长休息', r4.phase === 'long');
  check('cycleCount 重置为 0', r4.cycleCount === 0);

  console.log('[5] 跳过不计数');
  const r5 = await evaluate(`(async () => {
    setPhase('focus'); remainingMs = 30000; await window.api.loadData();
    skip();
    return { phase, today: (await window.api.loadData()).todayCount };
  })()`);
  check('跳过专注 → 短休息', r5.phase === 'short');
  check('跳过未增加今日计数', r5.today === 2);

  console.log('[6] 设置保存持久化');
  const r6 = await evaluate(`(async () => {
    document.getElementById('in-focus').value = '30';
    document.getElementById('in-short').value = '10';
    await saveSettingsFromUI();
    return { focus: settings.focus, shortBreak: settings.shortBreak };
  })()`);
  check('设置对象已更新', r6.focus === 30 && r6.shortBreak === 10);
  const userDataPath = path.join(process.env.APPDATA, '番茄钟');
  const saved = JSON.parse(fs.readFileSync(path.join(userDataPath, 'settings.json'), 'utf-8'));
  check('settings.json 已写入 userData', saved.focus === 30 && saved.shortBreak === 10);

  console.log('[7] 迷你模式 / 置顶 IPC');
  const wait = `new Promise(r => setTimeout(r, 900))`;
  check('切换迷你 → body.mini + 窗口缩小', await evaluate(`(async () => { await window.api.toggleMini(); await ${wait}; return document.body.classList.contains('mini') && innerWidth < 350; })()`));
  check('恢复迷你 → 移除类 + 窗口还原', await evaluate(`(async () => { await window.api.toggleMini(); await ${wait}; return !document.body.classList.contains('mini') && innerWidth > 350; })()`));

  console.log(`\n结果：${pass} 通过，${fail} 失败`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('测试失败：', e.message);
  process.exit(1);
});
