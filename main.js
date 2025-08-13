// Heart Particles — Filled + Splash 360° + Shake + Parallax + Trails + Canvas Text
const canvas = document.getElementById('scene');
const ctx = canvas.getContext('2d', { alpha: false });

// dpi ограничение для скорости
let dpr = Math.min(1.25, Math.max(1, window.devicePixelRatio || 1));
let W, H, CX, CY;

function resize() {
  W = canvas.clientWidth;
  H = canvas.clientHeight;
  canvas.width  = Math.floor(W * dpr);
  canvas.height = Math.floor(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  CX = W / 2; CY = H / 2;
  rebuildTargets(true);
}
window.addEventListener('resize', resize);

// ---------------- ПАРАМЕТРЫ ----------------
const params = {
  // фон/шлейф (меньше — следы длиннее)
  bgFade: 0.12,          // 0.08..0.18

  // частицы
  particleSize: 1.8,
  color: '#ff1a3d',

  // пружина возврата
  spring: 0.020,
  damping: 0.90,

  // базовая сила от близости к комете
  scatterImpulse: 3.2,

  // сердце
  targetScale: 0.50,     // размер сердца (меньше — компактнее)
  density: 0.10,         // 0.07..0.15
  maxParticlesCap: 9000,

  // кометы
  cometsEveryMs: 1500,   // частота появления (мс) — меньше => чаще
  cometInfluenceR: 0.095,// радиус взаимодействия (доля от min(W,H))
  cometTailSegments: 14, // длина хвоста
  cometBaseWidth: 3.2,   // толщина хвоста

  // дрожь при возврате
  shakeDecay: 0.92,
  shakeVelocityFactor: 0.075,

  // --- БРЫЗГИ/ВЫСТРЕЛ во все стороны ---
  splashPower: 3.0,      // мощность импульса
  splashFreeMs: 520,     // время "свободного полёта" (мс)
  splashFriction: 0.985, // трение в свободном полёте
  speedClamp: 1400,      // ограничение скорости

  // разложение импульса на компоненты
  splashRadial: 1.0,     // от кометы к частице
  splashForward: 0.5,    // вдоль движения кометы
  splashRandom: 2.4,     // хаотичная составляющая
  backBias: 1.3,         // усиление "за кометой"

  // --- Параллакс и следы ---
  parallaxStrength: 0.06, // 0..0.12
  trailAlpha: 0.35,       // прозрачность линий следа
  trailWidth: 1.4,        // толщина линии следа
  trailMinSpeed: 30,       // минимальная скорость для рисования следа

  // --- Текст на канвасе ---
  textColor: '#ffe5ee',
  textGlow: 14,                         // тень/свечение текста (px)
  promptFont: '700 clamp(14px,2.4vw,22px) / 1.25 system-ui, Segoe UI, Roboto, sans-serif',
  poemFont:   '500 clamp(13px,2.1vw,20px) / 1.35 system-ui, Segoe UI, Roboto, sans-serif',
  poemMaxWidthFrac: 0.78,               // ширина блока текста от ширины экрана
  poemLineGap: 6,                       // доп. расстояние между строками (px)
  revealDelay: 160,                     // задержка между строками (мс)
  revealDur: 700                        // длительность появления строки (мс)
};

let particles = [];
let running = true;
let lastComet = 0;

// курсор для параллакса и локальной реакции
let mouse = { x: 0, y: 0 };

// ---------------- СПРАЙТ ЧАСТИЦЫ ----------------
let particleSprite;
function buildParticleSprite() {
  const r = params.particleSize * 2.0 * dpr;
  const s = Math.ceil(r * 2 + 2);
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const pctx = c.getContext('2d');
  const gx = s / 2, gy = s / 2;
  const { r: rr, g, b } = hexToRgb(params.color);
  const grad = pctx.createRadialGradient(gx, gy, 0, gx, gy, r);
  grad.addColorStop(0, `rgba(${rr},${g},${b},0.85)`);
  grad.addColorStop(0.6, `rgba(${rr},${g},${b},0.25)`);
  grad.addColorStop(1, `rgba(${rr},${g},${b},0)`);
  pctx.fillStyle = grad;
  pctx.beginPath(); pctx.arc(gx, gy, r, 0, Math.PI*2); pctx.fill();
  particleSprite = c;
}

// ---------------- OFFSCREEN МАСКА СЕРДЦА ----------------
const mapSize = 460;
const map = document.createElement('canvas');
map.width = map.height = mapSize;
const mctx = map.getContext('2d');

function drawHeartPath(ctx2, cx, cy, s){
  ctx2.beginPath();
  let first = true;
  for (let t=0; t<=Math.PI*2+0.01; t+=0.01){
    let x = 16 * Math.pow(Math.sin(t), 3);
    let y = 13 * Math.cos(t) - 5 * Math.cos(2*t) - 2 * Math.cos(3*t) - Math.cos(4*t);
    x = cx + x * s; y = cy - y * s;
    if (first){ ctx2.moveTo(x,y); first=false; } else ctx2.lineTo(x,y);
  }
  ctx2.closePath();
}

function rebuildTargets(full=false){
  const sMap = (mapSize * 0.042) * params.targetScale;

  mctx.clearRect(0,0,mapSize,mapSize);
  drawHeartPath(mctx, mapSize/2, mapSize/2, sMap);
  mctx.fillStyle = '#fff'; mctx.fill();
  mctx.lineWidth = 2; mctx.strokeStyle = '#fff'; mctx.stroke();

  const { data, width, height } = mctx.getImageData(0,0,mapSize,mapSize);

  let want = Math.floor((Math.min(W, H) * params.density) ** 2 / 3);
  want = Math.min(want, params.maxParticlesCap);
  want = Math.max(1400, want);

  const targets = new Array(want);
  for (let tries=0, got=0; got<want && tries<want*18; tries++){
    const x = (Math.random()*width) | 0;
    const y = (Math.random()*height) | 0;
    if (data[(y*width + x)*4 + 3] > 10){
      const tx = CX + (x - mapSize/2) * (Math.min(W,H) / mapSize);
      const ty = CY + (y - mapSize/2) * (Math.min(W,H) / mapSize);
      targets[got++] = {tx, ty};
    }
  }

  const newParticles = new Array(targets.length);
  for (let i=0; i<targets.length; i++){
    const t = targets[i];
    const p = particles[i] && !full ? particles[i] : {
      x: CX + (Math.random()-0.5)*W*0.5,
      y: CY + (Math.random()-0.5)*H*0.5,
      vx: 0, vy: 0,
      // следы + глубина
      px: 0, py: 0,
      z: 0.7 + Math.random()*0.6, // 0.7..1.3 (ближе/дальше)
      // вибрация/сплэш
      shakeAmp: 0, shakePhase: 0, shakeFreq: 0,
      splashUntil: 0
    };
    p.tx = t.tx; p.ty = t.ty;
    if (!particles[i] || full){ p.px = p.x; p.py = p.y; }
    newParticles[i] = p;
  }
  particles = newParticles;

  const countEl = document.getElementById('count');
  if (countEl) countEl.textContent = particles.length.toLocaleString('ru-RU');

  buildParticleSprite();
}

// ---------------- КОМЕТЫ ----------------
const comets = [];
function spawnComet(){
  const angle = Math.random()*Math.PI*2;
  const r = Math.max(W,H);
  const sx = CX + Math.cos(angle+Math.PI) * (r*0.75);
  const sy = CY + Math.sin(angle+Math.PI) * (r*0.75);
  const ex = CX + Math.cos(angle) * (r*0.75);
  const ey = CY + Math.sin(angle) * (r*0.75);
  comets.push({ x: sx, y: sy, vx: (ex-sx), vy: (ey-sy), t: 0, life: 1.15 });
}

function updateComets(dt, now){
  for (let i=comets.length-1; i>=0; i--){
    const c = comets[i];
    c.t += dt;
    c.x += (c.vx / c.life) * dt;
    c.y += (c.vy / c.life) * dt;

    const influenceR = Math.min(W,H) * params.cometInfluenceR;
    const r2 = influenceR * influenceR;

    for (let j=0; j<particles.length; j++){
      const p = particles[j];
      const dx = p.x - c.x, dy = p.y - c.y;
      const d2 = dx*dx + dy*dy;
      if (d2 < r2){
        const k = 1 - d2/r2;                // 0..1 близость
        const speedBase = k * params.splashPower;

        // радиальный
        const dSafe = Math.sqrt(d2) + 1e-4;
        let rx = dx / dSafe;
        let ry = dy / dSafe;

        // вдоль траектории кометы
        const vlen = Math.hypot(c.vx, c.vy) || 1;
        const fx = c.vx / vlen;
        const fy = c.vy / vlen;

        // случайный 360°
        const rndA = Math.random() * Math.PI * 2;
        const qx = Math.cos(rndA);
        const qy = Math.sin(rndA);

        // усиление "за кометой"
        const ahead = (rx*fx + ry*fy);
        const bias = ahead < 0 ? params.backBias : 1.0;

        const vxKick =
          rx * params.splashRadial  * speedBase * bias +
          fx * params.splashForward * speedBase +
          qx * params.splashRandom  * (0.4 * speedBase + Math.random() * 0.6 * speedBase);

        const vyKick =
          ry * params.splashRadial  * speedBase * bias +
          fy * params.splashForward * speedBase +
          qy * params.splashRandom  * (0.4 * speedBase + Math.random() * 0.6 * speedBase);

        p.vx += vxKick; p.vy += vyKick;

        // ограничение скорости
        const v2 = p.vx*p.vx + p.vy*p.vy;
        const vmax2 = params.speedClamp*params.speedClamp;
        if (v2 > vmax2){
          const s = params.speedClamp / Math.sqrt(v2);
          p.vx *= s; p.vy *= s;
        }

        // свободный полёт на время
        p.splashUntil = now + params.splashFreeMs;

        // вибрация
        const amp = k * 2.4;
        if (!p.shakeAmp || amp > p.shakeAmp){
          p.shakeAmp  = amp;
          p.shakePhase= Math.random()*Math.PI*2;
          p.shakeFreq = 22 + Math.random()*14;
        }
      }
    }

    if (c.t >= c.life) comets.splice(i,1);
  }
}

function drawComets(){
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const c of comets){
    const vx = c.vx / c.life, vy = c.vy / c.life;
    let px = c.x, py = c.y;
    const seg = params.cometTailSegments;
    for (let i=1; i<=seg; i++){
      const nx = c.x - vx * (i*0.014);
      const ny = c.y - vy * (i*0.014);
      ctx.globalAlpha = (1 - i/seg) * 0.95;
      ctx.lineWidth = params.cometBaseWidth + (seg-i)*0.24;
      ctx.strokeStyle = '#ff7a96';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      px = nx; py = ny;
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ---------------- ЧАСТИЦЫ ----------------
function updateParticles(dt, timeSec){
  const s = params.spring, d = params.damping;
  const nowMs = performance.now();

  for (let i=0; i<particles.length; i++){
    const p = particles[i];

    // запоминаем прошлую позицию для следов
    p.px = p.x; p.py = p.y;

    // свободный полёт?
    const free = (nowMs < (p.splashUntil || 0));
    const springK = free ? s * 0.08 : s * 1.12; // 1.12 даёт небольшой "перелёт"

    // параллакс: ближние слои сильнее смещаются от курсора
    const offX = (mouse.x - CX) * params.parallaxStrength;
    const offY = (mouse.y - CY) * params.parallaxStrength;
    const depthK = (1.4 - p.z); // ближе (z=0.7) -> ~0.7; дальше (z=1.3) -> ~0.1
    const txEff = p.tx + offX * depthK;
    const tyEff = p.ty + offY * depthK;

    // возврат к (смещённой) цели
    p.vx += (txEff - p.x) * springK;
    p.vy += (tyEff - p.y) * springK;

    // вибрация (затухающая)
    if (p.shakeAmp > 0.001){
      const sh = Math.sin(timeSec * p.shakeFreq + p.shakePhase) * p.shakeAmp * params.shakeVelocityFactor;
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy/len, ny = dx/len; // перпендикуляр
      p.vx += nx * sh;
      p.vy += ny * sh;
      p.shakeAmp *= params.shakeDecay;
    }

    // трение
    if (free){
      p.vx *= params.splashFriction;
      p.vy *= params.splashFriction;
    } else {
      p.vx *= d; p.vy *= d;
    }

    p.x += p.vx; p.y += p.vy;
  }
}

function drawTrails(){
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = params.trailAlpha;
  ctx.lineCap = 'round';

  for (let i=0; i<particles.length; i++){
    const p = particles[i];
    const vx = p.vx, vy = p.vy;
    const speed = Math.hypot(vx, vy);

    if (speed > params.trailMinSpeed){
      const k = Math.min(1, (speed - params.trailMinSpeed) / (params.trailMinSpeed*3));
      ctx.lineWidth = (params.trailWidth * (1.2 - (p.z-0.7)*0.5)) * (0.6 + 0.4*k);
      ctx.strokeStyle = '#ff516d';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - vx * 0.02, p.y - vy * 0.02);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawParticles(){
  const spr = particleSprite;
  for (let i=0; i<particles.length; i++){
    const p = particles[i];
    // ближние частицы чуть крупнее (глубина)
    const scale = 1.0 + (1.1 - p.z) * 0.25;
    const w = (spr.width/dpr) * scale;
    const h = (spr.height/dpr) * scale;
    ctx.drawImage(spr, p.x - w/2, p.y - h/2, w, h);
  }
}

// ---------------- КАНВАС-ТЕКСТ (поверх сердечка) ----------------
const ui = {
  mode: 'prompt', // 'prompt' -> 'poem' -> (остаётся)
  promptText: 'тебе когда-нибудь посвящали стих?',
  poemLines: [
    'Ты в жизнь вошла, как тихая весна',
    'Светла, нежна, в дыханье аромата.',
    'И даже ночью, как звёздная струна,',
    'Поёт о нас — так чисто, без возврата.',
    '',
    'Твои глаза — как звёзды для меня,',
    'В которых я теряюсь без остатка.',
    'В них вся моя дорога пролегла,',
    'В них счастье вечное с достатком.',
    '',
    'И если вдруг погаснет весь рассвет,',
    'И тьма укроет мир своим покровом —',
    'Я всё равно найду твой нежный свет,',
    'Ведь он горит во мне одним лишь словом. ❤️'
  ],
  startTime: 0,
  promptBox: {x:0,y:0,w:0,h:0}
};

function setCanvasFont(fontSpec){
  // поддержка clamp() в canvas отсутствует; подставим численный размер из вьюпорта
  // распарсим "weight size/line font"
  // упростим: заменим clamp(...) на пиксели
  const px = Math.max(14, Math.min(22, Math.floor(W * 0.024)));
  const line = Math.max(18, Math.min(28, Math.floor(W * 0.03)));
  const f = fontSpec
    .replace(/clamp\([^)]+\)/g, px + 'px')
    .replace(/\/\s*1\.25|\/\s*1\.35|\/\s*1\.3/g, '/' + line + 'px');
  ctx.font = f;
}

function drawPrompt(){
  setCanvasFont(params.promptFont);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = params.textColor;

  ctx.save();
  ctx.shadowColor = '#ff6388';
  ctx.shadowBlur = params.textGlow;

  const maxW = Math.min(W*0.82, 720);
  // разбиваем по словам (на всякий случай)
  const text = ui.promptText;
  // рисуем одной строкой по центру
  const x = CX;
  const y = CY; // центр сердца
  ctx.fillText(text, x, y, maxW);

  // расчёт хитбокса (приблизительно)
  const metrics = ctx.measureText(text);
  const w = Math.min(metrics.width, maxW) + 24;
  const h = Math.max(metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent, 22) + 16;
  ui.promptBox = { x: x - w/2, y: y - h/2, w, h };

  ctx.restore();
}

function easeOutCubic(t){ return 1 - Math.pow(1-t, 3); }

function drawPoem(now){
  setCanvasFont(params.poemFont);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = params.textColor;

  ctx.save();
  ctx.shadowColor = '#ff4f77';
  ctx.shadowBlur = params.textGlow;

  const maxW = Math.min(W * params.poemMaxWidthFrac, 760);
  const lineBase = Math.max(18, Math.min(28, Math.floor(W * 0.028)));
  const gap = params.poemLineGap;

  // вычислим высоту блока
  const lines = ui.poemLines;
  const lineHeights = [];
  let totalH = 0;
  for (let i=0;i<lines.length;i++){
    const m = ctx.measureText(lines[i]);
    const h = Math.max(lineBase, (m.actualBoundingBoxAscent||lineBase*0.8) + (m.actualBoundingBoxDescent||lineBase*0.2));
    lineHeights.push(h);
    totalH += h + gap;
  }
  totalH -= gap;

  // верхний левый угол
  const x = CX;
  const startY = CY - totalH/2;

  // рисуем с построчным появлением
  const t0 = ui.startTime || now;
  for (let i=0, y=startY; i<lines.length; i++){
    const delay = i * params.revealDelay;
    const tt = (now - t0 - delay) / params.revealDur;
    let alpha = 0;
    let ty = y + 8; // старт чуть ниже
    if (tt >= 1){
      alpha = 1; ty = y;
    } else if (tt > 0){
      alpha = easeOutCubic(Math.min(tt,1));
      ty = y + (1 - alpha) * 8; // лёгкий подъём
    }
    if (alpha > 0){
      ctx.globalAlpha = alpha;
      ctx.fillText(lines[i], x, ty, maxW);
    }
    y += lineHeights[i] + gap;
  }

  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawUI(now){
  if (ui.mode === 'prompt'){
    drawPrompt();
  } else if (ui.mode === 'poem'){
    drawPoem(now);
  }
}

// ---------------- УТИЛИТЫ ----------------
function hexToRgb(h){
  const v = h.replace('#','');
  let r,g,b;
  if (v.length===3){ r=parseInt(v[0]+v[0],16); g=parseInt(v[1]+v[1],16); b=parseInt(v[2]+v[2],16); }
  else { r=parseInt(v.slice(0,2),16); g=parseInt(v.slice(2,4),16); b=parseInt(v.slice(4,6),16); }
  return {r,g,b};
}

// ---------------- ЦИКЛ ----------------
let prev = performance.now();
let fpsAvg = 60;
resize();
requestAnimationFrame(tick);

function tick(now){
  const dt = Math.min(0.05, (now - prev)/1000);
  prev = now;

  // авто-скалирование по FPS
  const fps = 1/dt;
  fpsAvg = fpsAvg*0.9 + fps*0.1;
  if (fpsAvg < 50 && particles.length > 2200){
    params.density *= 0.90;
    params.cometsEveryMs += 150;
    rebuildTargets();
  } else if (fpsAvg > 58 && particles.length < params.maxParticlesCap*0.8){
    params.density *= 1.05;
    rebuildTargets();
  }

  if (running){
    // фон — лёгкое затухание, чтобы оставить шлейф
    ctx.fillStyle = `rgba(0,0,0,${params.bgFade})`;
    ctx.fillRect(0,0,W,H);

    if (now - lastComet > params.cometsEveryMs){ spawnComet(); lastComet = now; }

    updateComets(dt, now);
    updateParticles(dt, now/1000);
    drawComets();
    drawTrails();
    drawParticles();

    // поверх всего — текст (не участвует в физике, НЕ разлетается)
    drawUI(now);
  }
  requestAnimationFrame(tick);
}

// ---------------- UI / ВЗАИМОДЕЙСТВИЕ ----------------
const burstBtn = document.getElementById('burst');
if (burstBtn) burstBtn.onclick = () => spawnComet();

const toggleBtn = document.getElementById('toggle');
if (toggleBtn) toggleBtn.onclick = (e)=>{
  running = !running;
  e.target.textContent = running ? 'Пауза ⏯' : 'Старт ▶';
};

// клик по надписи на канвасе -> показать стих
canvas.addEventListener('pointerdown', (e)=>{
  if (ui.mode !== 'prompt') return;
  const r = canvas.getBoundingClientRect();
  const mx = e.clientX - r.left;
  const my = e.clientY - r.top;
  const b = ui.promptBox;
  if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h){
    ui.mode = 'poem';
    ui.startTime = performance.now();
  }
});

// курсор: и параллакс, и лёгкие локальные "волны"
let lastPointerKick = 0;
canvas.addEventListener('pointermove', (e)=>{
  const r = canvas.getBoundingClientRect();
  mouse.x = e.clientX - r.left;
  mouse.y = e.clientY - r.top;

  const now = performance.now();
  if (now - lastPointerKick < 40) return;
  lastPointerKick = now;

  for (let i=0; i<particles.length; i++){
    const p = particles[i];
    const dx = p.x - mouse.x, dy = p.y - mouse.y;
    const d2 = dx*dx + dy*dy;
    if (d2 < 7000){
      const d = Math.sqrt(d2) + 1e-4;
      const k = (1 - d/84) * 2.2;
      p.vx += (dx/d) * k;
      p.vy += (dy/d) * k;

      // локальная вибрация от курсора
      p.shakeAmp   = Math.max(p.shakeAmp||0, k*1.4);
      p.shakePhase = Math.random()*Math.PI*2;
      p.shakeFreq  = 24 + Math.random()*10;
    }
  }
}, {passive:true});
