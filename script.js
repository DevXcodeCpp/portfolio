/* ═══════════════════════════════════════════════
   ВНЕ СЕТКИ® — живой холст + экспериментальный UX
   ═══════════════════════════════════════════════ */
'use strict';
const $ = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => [...c.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch = matchMedia('(hover: none), (pointer: coarse)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ══════════ 1. ЖИВОЙ HOLCT (WebGL-шейдер) ══════════ */
(() => {
  const cv = $('#gl');
  const gl = cv.getContext('webgl', { antialias: false, alpha: false });
  if (!gl) { document.body.classList.add('no-gl'); return; }

  const VS = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;
  const FS = `
precision highp float;
uniform vec2 uRes;uniform float uTime;uniform vec2 uMouse;uniform vec3 uRip[5];uniform float uDay;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes;
  vec2 p=(uv-.5)*vec2(uRes.x/uRes.y,1.)*2.2;
  float t=uTime*.14;
  // притяжение к курсору — краска "течёт" за ним
  vec2 m=uMouse*vec2(uRes.x/uRes.y,1.)*2.2;
  vec2 toM=m-p;float dM=length(toM)+.0001;
  p+=toM*smoothstep(1.6,0.,dM)*.45;
  // доменный warp — жидкий мрамор
  vec2 q=vec2(fbm(p+t),fbm(p-t+5.2));
  vec2 r=vec2(fbm(p+q*1.8+vec2(1.7,9.2)+t*.6),fbm(p+q*1.8+vec2(8.3,2.8)-t*.4));
  float f=fbm(p+r*1.6);
  // палитра: ночь (тёмная) <-> день (кремовая)
  vec3 col=mix(vec3(.949,.937,.902),vec3(.055,.055,.08),uDay);
  vec3 c1=mix(vec3(1.,.30,.0),vec3(0.,.70,1.),uDay);
  vec3 c2=mix(vec3(.13,.2,1.),vec3(1.,.80,0.),uDay);
  vec3 c3=mix(vec3(1.,.18,.7),vec3(1.,.22,.69),uDay);
  vec3 c4=mix(vec3(0.,.78,.55),vec3(0.,.82,.30),uDay);
  col=mix(col,c1,smoothstep(.42,.85,f)*.75);
  col=mix(col,c2,smoothstep(.5,.95,fbm(p*1.3+q+t*.5))*.6);
  col=mix(col,c3,smoothstep(.55,.95,fbm(p*1.7-r+t*.3))*.45);
  col=mix(col,c4,smoothstep(.6,1.,fbm(p*2.1+q*2.-t*.2))*.3);
  // волны от клика
  for(int i=0;i<5;i++){
    vec3 rp=uRip[i];
    if(rp.z>0.){
      float age=uTime-rp.z;
      float d=length(p-rp.xy*vec2(uRes.x/uRes.y,1.)*2.2);
      float ring=sin(d*26.-age*9.)*exp(-d*3.5)*exp(-age*1.6)*.28;
      col+=ring;
      col-=vec3(abs(ring))*.4;
    }
  }
  // лёгкая виньетка + зерно
  col*=1.-.18*dot(uv-.5,uv-.5);
  col+=(hash(uv*uRes+uTime)-.5)*.035;
  gl_FragColor=vec4(col,1.);
}`;

  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(s)); throw new Error('shader');
    }
    return s;
  };
  try {
    var prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
  } catch (e) { document.body.classList.add('no-gl'); return; }

  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const U = {
    res: gl.getUniformLocation(prog, 'uRes'),
    time: gl.getUniformLocation(prog, 'uTime'),
    mouse: gl.getUniformLocation(prog, 'uMouse'),
    rip: gl.getUniformLocation(prog, 'uRip[0]'),
    day: gl.getUniformLocation(prog, 'uDay')
  };
  // ночь по умолчанию; G-пасхалка плавно переключает в день
  let dayTarget = 0, dayCur = 0;
  addEventListener('theme', e => { dayTarget = e.detail.day ? 1 : 0; });

  const DPR = Math.min(devicePixelRatio || 1, 1.75);
  const resize = () => {
    cv.width = innerWidth * DPR; cv.height = innerHeight * DPR;
    gl.viewport(0, 0, cv.width, cv.height);
    gl.uniform2f(U.res, cv.width, cv.height);
  };
  resize(); addEventListener('resize', resize);

  // курсор в координатах шейдера (-1..1)
  let mx = 0, my = 0, smx = 0, smy = 0, lastMove = -9e3;
  const toShader = (cx, cy) => [cx / innerWidth * 2 - 1, -(cy / innerHeight * 2 - 1)];
  addEventListener('pointermove', e => {
    [mx, my] = toShader(e.clientX, e.clientY); lastMove = performance.now();
  }, { passive: true });

  // волны от клика (не по кнопкам/ссылкам)
  const rips = new Float32Array(15); let ripI = 0;
  const t0 = performance.now();
  const now = () => (performance.now() - t0) / 1000;
  addEventListener('pointerdown', e => {
    if (e.target.closest('a,button,input')) return;
    const [x, y] = toShader(e.clientX, e.clientY);
    rips[ripI * 3] = x; rips[ripI * 3 + 1] = y; rips[ripI * 3 + 2] = now();
    ripI = (ripI + 1) % 5;
  });

  (function draw() {
    // если курсор замер — краска гуляет сама по фигуре Лиссажу
    if (performance.now() - lastMove > 2500) {
      const t = now() * .35;
      mx = Math.sin(t) * .55; my = Math.sin(t * 1.37) * .45;
    }
    smx = lerp(smx, mx, .06); smy = lerp(smy, my, .06);
    gl.uniform1f(U.time, now());
    gl.uniform2f(U.mouse, smx, smy);
    gl.uniform3fv(U.rip, rips);
    dayCur = lerp(dayCur, dayTarget, reduced ? 1 : .05);
    gl.uniform1f(U.day, dayCur);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!reduced) requestAnimationFrame(draw);
  })();
})();

/* ══════════ 2. РАЗБИВКА НА БУКВЫ (глитч-прыжки) ══════════ */
$$('[data-split]').forEach(el => {
  const text = [...el.childNodes];
  el.innerHTML = '';
  for (const node of text) {
    if (node.nodeType === 3) {
      for (const ch of node.textContent) {
        const s = document.createElement('span');
        s.className = 'ch';
        s.textContent = ch === ' ' ? '\u00A0' : ch;
        el.appendChild(s);
      }
    } else el.appendChild(node);
  }
});

/* ══════════ 3. КУРСОР-ИНВЕРТОР ══════════ */
if (!touch) {
  const cur = $('#cursor');
  let cx = -100, cy = -100, tx = cx, ty = cy;
  addEventListener('pointermove', e => { tx = e.clientX; ty = e.clientY; }, { passive: true });
  (function loop() {
    cx = lerp(cx, tx, .35); cy = lerp(cy, ty, .35);
    cur.style.transform = `translate(${cx}px,${cy}px) translate(-50%,-50%)`;
    requestAnimationFrame(loop);
  })();
  $$('[data-hover],a,button').forEach(el => {
    el.addEventListener('mouseenter', () => cur.classList.add('big'));
    el.addEventListener('mouseleave', () => cur.classList.remove('big'));
  });
}

/* ══════════ 4. ПОЯВЛЕНИЕ ЭЛЕМЕНТОВ ══════════ */
const io = new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
}), { threshold: .2 });
$$('[data-reveal]').forEach(el => io.observe(el));

/* ══════════ 5. МАНИФЕСТ ПО СЛОВАМ ══════════ */
(() => {
  const el = $('#manifesto');
  const words = el.textContent.trim().split(/\s+/);
  el.innerHTML = words.map((w, i) =>
    `<span class="w${['спорит','гравитацией','анимация','пиксель','ахнул'].includes(w.replace(/[.,:—]/g,'')) ? ' accent' : ''}" data-i="${i}">${w}</span>`
  ).join(' ');
  const spans = $$('.w', el);
  const sec = el.closest('.manifesto');
  let last = -1;
  const update = () => {
    const r = sec.getBoundingClientRect();
    const p = clamp((innerHeight * .85 - r.top) / (r.height + innerHeight * .3), 0, 1);
    const n = Math.floor(p * spans.length);
    if (n !== last) {
      spans.forEach((s, i) => s.classList.toggle('on', i < n));
      last = n;
    }
  };
  addEventListener('scroll', update, { passive: true });
  update();
})();

/* ══════════ 6. ГОРИЗОНТАЛЬНЫЙ РЕЛЬС ══════════ */
(() => {
  const sec = $('.rail-sec'), rail = $('#rail');
  let maxX = 0;
  const measure = () => {
    maxX = rail.scrollWidth - innerWidth + parseFloat(getComputedStyle(rail).paddingLeft) * 2;
  };
  measure(); addEventListener('resize', measure);
  let ticking = false;
  const update = () => {
    ticking = false;
    const r = sec.getBoundingClientRect();
    const total = sec.offsetHeight - innerHeight;
    if (r.top > innerHeight || r.bottom < 0) return;
    const p = clamp(-r.top / total, 0, 1);
    // лёгкое инерционное смещение
    rail.style.transform = `translateX(${-p * maxX}px)`;
  };
  addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
  update();
})();

/* ══════════ 7. БЛОБ У НАВЫКОВ ══════════ */
(() => {
  if (touch) return;
  const peek = $('#peek'), label = $('#peekLabel');
  let px = 0, py = 0, tx = px, ty = py, on = false;
  addEventListener('pointermove', e => { tx = e.clientX; ty = e.clientY; }, { passive: true });
  (function loop() {
    px = lerp(px, tx, .12); py = lerp(py, ty, .12);
    peek.style.left = px + 'px'; peek.style.top = py + 'px';
    requestAnimationFrame(loop);
  })();
  $$('.skill').forEach(li => {
    li.addEventListener('mouseenter', () => {
      const c = getComputedStyle(li).getPropertyValue('--c').trim() || '#f00';
      peek.style.background = `radial-gradient(circle at 35% 30%, ${c}cc, ${c}44)`;
      label.textContent = li.dataset.label;
      peek.classList.add('show'); on = true;
    });
    li.addEventListener('mouseleave', () => { peek.classList.remove('show'); on = false; });
  });
})();

/* ══════════ 8. ПРОГРЕСС, ЧАСЫ, НАВЕРХ ══════════ */
(() => {
  const prog = $('#prog'), clock = $('#clock');
  addEventListener('scroll', () => {
    const h = document.documentElement.scrollHeight - innerHeight;
    prog.style.width = (scrollY / h * 100) + '%';
  }, { passive: true });
  const tick = () => {
    clock.textContent = new Date().toLocaleTimeString('ru-RU', { hour12: false });
    setTimeout(tick, 1000);
  };
  tick();
  $('#toTop').addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));
})();

/* ══════════ 9. ПАСХАЛКА: клавиша G = день/ночь ══════════ */
addEventListener('keydown', e => {
  if (e.key.toLowerCase() === 'g' && !e.metaKey && !e.ctrlKey) {
    const day = document.body.classList.toggle('day');
    // шейдер переключается сам: 0 — ночь, 1 — день
    const evt = new CustomEvent('theme', { detail: { day } });
    dispatchEvent(evt);
  }
});

/* ══════════ 10. МИКРО-ИНТЕРАКТИВ: параллакс, скос, наклон ══════════ */
if (!reduced) {
  // 10a. заголовок героя дышит за курсором
  const lines = $$('.t-line');
  let pmx = 0, pmy = 0;
  if (!touch) {
    addEventListener('pointermove', e => {
      pmx = e.clientX / innerWidth - .5;
      pmy = e.clientY / innerHeight - .5;
    }, { passive: true });
    (function parallax() {
      lines.forEach((el, i) => {
        const d = (i + 1) * 7;
        el.style.translate = `${pmx * d}px ${pmy * d * .6}px`;
      });
      requestAnimationFrame(parallax);
    })();
  }

  // 10b. скорость скролла гнёт бегущую строку
  const marq = $('.marquee');
  let lastY = scrollY, vel = 0, skew = 0;
  (function bend() {
    vel = lerp(vel, scrollY - lastY, .12); lastY = scrollY;
    skew = lerp(skew, clamp(vel * .35, -10, 10), .15);
    marq.style.transform = `rotate(-1.2deg) scale(1.02) skewX(${skew}deg)`;
    requestAnimationFrame(bend);
  })();

  // 10c. 3D-наклон визитки и фактов
  if (!touch) {
    $$('.about-card, .fact').forEach(card => {
      card.addEventListener('pointermove', e => {
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - .5;
        const y = (e.clientY - r.top) / r.height - .5;
        card.style.transform = `perspective(900px) rotateY(${x * 5}deg) rotateX(${-y * 5}deg)`;
      });
      card.addEventListener('pointerleave', () => card.style.transform = '');
    });
  }
}