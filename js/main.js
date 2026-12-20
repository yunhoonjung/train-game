/* 첫 화면: 기차가 달리는 짧은 그림. 가려지면 그리기를 멈춘다. */
(function () {
  var canvas = document.getElementById('stage');
  var ctx = canvas.getContext('2d');
  var MAX_SCALE = 1.5;
  var W = 0, H = 0;            // 논리 크기(CSS 픽셀)
  var scale = 1;
  var bg = document.createElement('canvas');
  var bgCtx = bg.getContext('2d');
  var x = 0;                   // 기차 위치(논리 단위)
  var last = 0;
  var rafId = 0;
  var wheelAngle = 0;
  var puffs = [];
  var PUFF_N = 5;
  var i;

  for (i = 0; i < PUFF_N; i++) { puffs.push({ t: i / PUFF_N }); }

  function resize() {
    var dpr = window.devicePixelRatio || 1;
    scale = Math.min(dpr, MAX_SCALE);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    bg.width = canvas.width;
    bg.height = canvas.height;
    drawBackground();
    draw();
  }

  function groundY() { return H * 0.72; }
  function unit() { return Math.min(W / 8, H / 3.2); }

  function drawBackground() {
    var g = groundY();
    bgCtx.setTransform(scale, 0, 0, scale, 0, 0);
    bgCtx.fillStyle = '#7ec8f0';
    bgCtx.fillRect(0, 0, W, H);
    bgCtx.fillStyle = '#fff8e1';
    bgCtx.beginPath();
    bgCtx.arc(W * 0.85, H * 0.18, Math.min(W, H) * 0.07, 0, Math.PI * 2);
    bgCtx.fill();
    bgCtx.fillStyle = '#7bc86f';
    bgCtx.fillRect(0, g, W, H - g);
    // 선로
    var u = unit();
    bgCtx.fillStyle = '#8d6e4a';
    var s;
    for (s = 0; s < W; s += u * 0.35) {
      bgCtx.fillRect(s, g - u * 0.02, u * 0.14, u * 0.12);
    }
    bgCtx.fillStyle = '#5a5f66';
    bgCtx.fillRect(0, g - u * 0.03, W, u * 0.05);
  }

  function wheel(cx, cy, r) {
    ctx.fillStyle = '#323744';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd740';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.45, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#323744';
    ctx.lineWidth = r * 0.12;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(wheelAngle) * r * 0.45, cy + Math.sin(wheelAngle) * r * 0.45);
    ctx.stroke();
  }

  function drawTrain(px, py, u) {
    // px,py: 기차 왼쪽 아래(바퀴 아래) 기준
    var r = u * 0.2;
    var base = py - r * 2;
    ctx.fillStyle = '#323744';
    ctx.fillRect(px, base - u * 0.06, u * 1.9, u * 0.1);
    ctx.fillStyle = '#e53935';
    ctx.fillRect(px + u * 0.1, base - u * 0.62, u * 1.1, u * 0.56);
    ctx.fillStyle = '#c62828';
    ctx.fillRect(px + u * 1.2, base - u * 0.95, u * 0.6, u * 0.89);
    ctx.fillStyle = '#9e1f1f';
    ctx.fillRect(px + u * 1.15, base - u * 1.02, u * 0.7, u * 0.08);
    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(px + u * 1.3, base - u * 0.85, u * 0.35, u * 0.3);
    ctx.fillStyle = '#323744';
    ctx.fillRect(px + u * 0.25, base - u * 0.9, u * 0.22, u * 0.3);
    ctx.fillStyle = '#ffd740';
    ctx.beginPath(); ctx.arc(px + u * 0.1, base - u * 0.4, u * 0.07, 0, Math.PI * 2); ctx.fill();
    wheel(px + u * 0.45, py - r, r);
    wheel(px + u * 0.95, py - r, r);
    wheel(px + u * 1.5, py - r, r);
    // 연기
    ctx.fillStyle = '#ffffff';
    var k, p, a;
    for (k = 0; k < PUFF_N; k++) {
      p = puffs[k].t;
      a = 1 - p;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(px + u * 0.36 - p * u * 0.9, base - u * 0.95 - p * u * 0.9, u * (0.07 + p * 0.12), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function draw() {
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.drawImage(bg, 0, 0, W, H);
    var u = unit();
    drawTrain(x, groundY(), u);
  }

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    var dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) { dt = 0.1; }
    var u = unit();
    var speed = u * 1.6;
    x += speed * dt;
    if (x > W) { x = -u * 2; }
    wheelAngle += (speed / (u * 0.2)) * dt;
    var k;
    for (k = 0; k < PUFF_N; k++) {
      puffs[k].t += dt * 0.6;
      if (puffs[k].t >= 1) { puffs[k].t -= 1; }
    }
    draw();
  }

  function start() {
    if (rafId || document.hidden || document.body.className === 'play') { return; }
    last = performance.now();
    rafId = requestAnimationFrame(frame);
  }

  function stop() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { stop(); } else { start(); }   // 놀이 화면이면 start()가 무시한다
  });
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);

  // 첫 화면과 놀이 화면 전환
  window.TrainApp = {
    goHome: function () {
      window.TrainPlay.close();
      document.body.className = 'home';
      resize();
      start();
    }
  };
  document.getElementById('start').addEventListener('click', function () {
    stop();
    document.body.className = 'play';
    window.TrainPlay.open();
  });

  x = -unit() * 2;
  resize();
  start();
})();
