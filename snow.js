{
  const LAYERS = {
    far: { areaPerFlake: 8500, max: 170, radius: [0.8, 2.6], speed: [14, 46], opacity: [0.3, 0.9] },
    near: { areaPerFlake: 90000, max: 18, radius: [4, 10], speed: [46, 92], opacity: [0.4, 0.7] },
  };
  const WIND = 7;
  const MIN_FRAME_MS = 12;
  const SETTING = 'roalt.snow';

  const between = ([min, max]) => min + Math.random() * (max - min);

  const drawSoftFlake = () => {
    const sprite = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const ctx = sprite.getContext('2d');
    const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, 'rgb(234 248 255 / 1)');
    glow.addColorStop(0.45, 'rgb(234 248 255 / .8)');
    glow.addColorStop(1, 'rgb(234 248 255 / 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 64, 64);
    return sprite;
  };

  class SnowLayer {
    constructor(scene, name, sprite) {
      this.scene = scene;
      this.look = LAYERS[name];
      this.sprite = sprite;
      this.flakes = [];
      this.visible = false;
      this.canvas = Object.assign(document.createElement('canvas'), { className: `snow snow-${name}` });
      this.canvas.setAttribute('aria-hidden', 'true');
      this.ctx = this.canvas.getContext('2d');
      scene.append(this.canvas);
    }

    resize(width, height) {
      const scale = Math.min(devicePixelRatio, 1.5);
      Object.assign(this, { width, height });
      Object.assign(this.canvas, { width: Math.round(width * scale), height: Math.round(height * scale) });
      this.ctx.scale(scale, scale);
      this.ctx.fillStyle = '#eaf8ff';
      const count = Math.min(this.look.max, Math.round((width * height) / this.look.areaPerFlake));
      this.flakes.length = Math.min(this.flakes.length, count);
      while (this.flakes.length < count) this.flakes.push(this.newFlake());
    }

    newFlake() {
      return {
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        radius: between(this.look.radius),
        speed: between(this.look.speed),
        opacity: between(this.look.opacity),
        sway: Math.random() * Math.PI * 2,
      };
    }

    fall(seconds) {
      for (const flake of this.flakes) {
        flake.sway += seconds * 0.9;
        flake.x += (WIND + Math.sin(flake.sway) * 14) * seconds;
        flake.y += flake.speed * seconds;
        if (flake.y - flake.radius > this.height) Object.assign(flake, { x: Math.random() * this.width, y: -flake.radius });
        if (flake.x - flake.radius > this.width) flake.x = -flake.radius;
      }
    }

    clear() {
      this.ctx.clearRect(0, 0, this.width, this.height);
    }

    draw(flakes = this.flakes) {
      this.clear();
      for (const { x, y, radius, opacity } of flakes) {
        this.ctx.globalAlpha = opacity;
        if (this.sprite) {
          this.ctx.drawImage(this.sprite, x - radius, y - radius, radius * 2, radius * 2);
        } else {
          this.ctx.beginPath();
          this.ctx.arc(x, y, radius, 0, Math.PI * 2);
          this.ctx.fill();
        }
      }
    }

    drawStill() {
      if (this.sprite) { this.clear(); return; }
      const { left, top } = this.scene.getBoundingClientRect();
      const texts = [...this.scene.querySelectorAll('h1, h2, p')].map((text) => text.getBoundingClientRect());
      const touchesText = ({ x, y }) => texts.some((box) =>
        x > box.left - left - 6 && x < box.right - left + 6 && y > box.top - top - 6 && y < box.bottom - top + 6);
      this.draw(this.flakes.filter((flake) => !touchesText(flake)));
    }
  }

  const readSetting = () => { try { return localStorage.getItem(SETTING); } catch { return null; } };
  const saveSetting = (value) => { try { localStorage.setItem(SETTING, value); } catch {} };

  const addSnowToggle = (bar, falling, onChange) => {
    const button = Object.assign(document.createElement('button'), {
      type: 'button',
      className: 'icon-btn snow-toggle',
      title: 'Falling snow',
      innerHTML: '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.6L8 14.4M13.5 4.8L2.5 11.2M13.5 11.2L2.5 4.8M6 2.7L8 4.3L10 2.7M11.6 3.6L11.2 6.1L13.6 7.1M13.6 8.9L11.2 9.8L11.6 12.4M10 13.3L8 11.7L6 13.3M4.4 12.4L4.8 9.9L2.4 8.9M2.4 7.1L4.8 6.1L4.4 3.6"/></svg>',
    });
    button.setAttribute('aria-label', 'Falling snow');
    button.setAttribute('aria-pressed', String(falling));
    button.addEventListener('click', () => {
      const next = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(next));
      onChange(next);
    });
    bar.insertBefore(button, bar.querySelector(':scope > :not(.bar-stat, .mark)'));
  };

  const letItSnow = () => {
    const bar = document.querySelector('.bar-end') || document.querySelector('.bar');
    const scenes = [...document.querySelectorAll('.stage, .xmas, .nf')];
    if (!bar || !scenes.length) return;

    const layersOf = new Map(scenes.map((scene) => [scene, [new SnowLayer(scene, 'far')]]));
    const hero = document.querySelector('.stage');
    if (hero) layersOf.get(hero).push(new SnowLayer(hero, 'near', drawSoftFlake()));
    const layers = [...layersOf.values()].flat();

    const setting = readSetting();
    let falling = setting ? setting === 'on' : !matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    let previous = 0;

    const isCovered = () => document.body.classList.contains('demo-open');
    const tick = (now) => {
      if (now - previous < MIN_FRAME_MS) { frame = requestAnimationFrame(tick); return; }
      const seconds = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      const visible = layers.filter((layer) => layer.visible);
      if (!isCovered()) visible.forEach((layer) => { layer.fall(seconds); layer.draw(); });
      frame = falling && visible.length ? requestAnimationFrame(tick) : 0;
    };
    const update = () => {
      if (!falling) { cancelAnimationFrame(frame); frame = 0; layers.forEach((layer) => layer.drawStill()); return; }
      if (!frame) { previous = performance.now(); frame = requestAnimationFrame(tick); }
    };

    const sizes = new ResizeObserver((entries) => entries.forEach(({ target }) => {
      layersOf.get(target).forEach((layer) => {
        layer.resize(target.clientWidth, target.clientHeight);
        if (falling) layer.draw(); else layer.drawStill();
      });
    }));
    const sights = new IntersectionObserver((entries) => {
      entries.forEach(({ target, isIntersecting }) => layersOf.get(target).forEach((layer) => { layer.visible = isIntersecting; }));
      update();
    });
    scenes.forEach((scene) => { sizes.observe(scene); sights.observe(scene); });

    addSnowToggle(bar, falling, (next) => {
      falling = next;
      saveSetting(next ? 'on' : 'off');
      update();
    });
  };

  if (document.documentElement.classList.contains('winter')) letItSnow();
}
