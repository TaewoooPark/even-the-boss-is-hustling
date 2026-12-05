(() => {
  "use strict";

  const street = document.querySelector("#street");
  const papers = document.querySelector("#papers");
  const about = document.querySelector("#about");
  const viewer = document.querySelector("#viewer");
  const editor = document.querySelector("#composer");
  const personal = [];
  const portrait = document.querySelector("#portrait");
  const saveView = document.querySelector("#save-view");
  const viewerMessage = document.querySelector("#viewer-message");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const tileSize = 800;
  const tiles = new Map();
  const active = new Set();
  const moving = new Set();
  const byElement = new WeakMap();
  const camera = { x: 0, y: 0 };
  const origin = { x: 0, y: 0 };
  const spacing = 90;
  const bottomSheets = new Map();
  let lastCells;
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const random = (a, b, rng = Math.random) => a + (b - a) * rng();
  const tileAt = coordinate => Math.floor(coordinate / tileSize + .5);
  const imagePath = (person, full = false) =>
    person.image || ((full ? "../assets/ceos/" : "thumbs/") + person.id + ".webp");

  let width, height, zoom, lastRange, layer = 1000, gesture, inspected;
  let frame = 0, lastFrame = 0;
  let cameraSlide = null;
  let panVX = 0, panVY = 0;

  function rngFor(x, y) {
    let seed = Math.imul(x + 631, 73856093) ^ Math.imul(y - 279, 19349663);
    return () => {
      seed += 0x6d2b79f5;
      let s = Math.imul(seed ^ seed >>> 15, seed | 1);
      s ^= s + Math.imul(s ^ s >>> 7, s | 61);
      return ((s ^ s >>> 14) >>> 0) / 4294967296;
    };
  }

  function shuffled(rng) {
    const people = [...applicants, ...personal];
    for (let i = people.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [people[i], people[j]] = [people[j], people[i]];
    }
    return people;
  }

  function makeCard(tile, person, x, y, angle, size, z, slot = null) {
    const card = { tile, person, x, y, angle, size, z, slot, el: null,
      vx: 0, vy: 0, spin: 0, lift: 0, nextContact: 0 };
    if (!slot) tile.cards.add(card);
    return card;
  }

  // The opening handful has a few legible faces, with edges tucked under neighbours.
  const opening = [
    [-281,-324,-61], [-165,-303,28], [-160,-296,-18], [59,-337,14], [278,-302,114],
    [-353,-167,21], [-105,-183,-33], [-84,-173,12], [149,-187,38], [310,-135,-78],
    [-301,23,78], [-262,45,34], [-127,94,-28], [71,12,-17], [31,30,9],
    [301,91,-22], [337,124,31], [-340,271,-11], [-109,264,82], [-77,290,-15],
    [135,213,-38], [170,237,18], [294,351,-77], [42,385,35]
  ];
  function tileFor(tx, ty) {
    const key = tx + "," + ty;
    if (tiles.has(key)) return tiles.get(key);
    const tile = { key, cards: new Set(), depths: new Map(), seen: 0 };
    tiles.set(key, tile);
    const rng = rngFor(tx, ty), people = shuffled(rng);
    const x0 = tx * tileSize, y0 = ty * tileSize;
    let count = 0;
    function seed(x, y, angle, special) {
      const person = special || people[count % people.length];
      makeCard(tile, person, x0 + x, y0 + y, angle, random(116, 139, rng), 50 + count++);
    }
    if (tx === 0 && ty === 0) {
      const centerFaces = { 7: applicants[6], 12: applicants[3], 14: applicants[0], 21: applicants[16] };
      opening.forEach(([x,y,a], i) => seed(x, y, a, centerFaces[i]));
    } else {
      for (let i = 0; i < 15; i++) {
        const x = random(-385, 385, rng), y = random(-385, 385, rng);
        seed(x, y, random(-167, 167, rng));
        if (rng() < .37) seed(x + random(-48, 48, rng), y + random(-53, 53, rng), random(-140, 140, rng));
      }
    }
    return tile;
  }

  function paintCard(c) {
    if (!c.el) return;
    const x = (width/2 + (c.x-origin.x)*zoom - c.size/2).toFixed(2);
    const y = (height/2 + (c.y-origin.y-c.lift*.42)*zoom - c.size*.65).toFixed(2);
    const tilt = c.lift ? ' perspective(750px) rotateX(' + (c.lift * .18).toFixed(2) + 'deg) scale(' + (1 + c.lift / 850).toFixed(3) + ')' : '';
    c.el.style.transform = 'translate(' + x + 'px,' + y + 'px) rotate(' + c.angle.toFixed(2) + 'deg) scale(' + zoom + ')' + tilt;
  }

  function mount(c) {
    if (c.el) return;
    const el = document.createElement("button");
    el.className = "paper";
    el.type = "button";
    el.tabIndex = -1;
    el.setAttribute("aria-label", c.person.name + " 명함 펼치기");
    el.setAttribute("aria-haspopup", "dialog");
    el.style.width = c.size + "px";
    el.style.zIndex = c.z;
    const img = new Image();
    img.alt = "";
    img.draggable = false;
    img.src = imagePath(c.person);
    el.append(img);
    c.el = el;
    byElement.set(el, c);
    paintCard(c);
    papers.append(el);
  }

  function unmount(c) {
    if (c.el) c.el.remove();
    c.el = null;
    moving.delete(c);
    c.vx = c.vy = c.spin = c.lift = 0;
  }

  function mountBottomSheet(column, row) {
    const key = column + "," + row;
    const x = (column + (row & 1) / 2) * spacing, y = row * spacing;
    const tile = tileFor(tileAt(x), tileAt(y));
    const depth = tile.depths.get(key) || 0;
    const rng = rngFor(column + 3107, row - 1091);
    const index = (Math.floor(rng() * applicants.length) + depth) % applicants.length;
    const rotation = random(-177,177,rng) + depth * 53;
    // At any angle a sheet contains a disc of radius 78. The furthest corner of
    // its 90px cell, with 8px of jitter on both axes, is less than 75px away.
    const c = makeCard(tile, applicants[index], x + random(-8,8,rng), y + random(-8,8,rng),
      rotation % 360, random(156,173,rng), 1 + Math.floor(rng()*45), { key, column, row });
    bottomSheets.set(key, c);
    mount(c);
  }

  function coverView() {
    const dx = width / (2*zoom) + 152, dy = height / (2*zoom) + 152;
    const left = Math.floor((camera.x-dx)/spacing)-1, right = Math.ceil((camera.x+dx)/spacing);
    const top = Math.floor((camera.y-dy)/spacing), bottom = Math.ceil((camera.y+dy)/spacing);
    const range = [left,right,top,bottom].join("/");
    if (range === lastCells) return;
    lastCells = range;
    for (const [key,c] of bottomSheets) {
      const { column, row } = c.slot;
      if (column < left || column > right || row < top || row > bottom) {
        unmount(c); bottomSheets.delete(key);
      }
    }
    for (let row = top; row <= bottom; row++) {
      for (let column = left; column <= right; column++) {
        if (!bottomSheets.has(column + "," + row)) mountBottomSheet(column,row);
      }
    }
  }

  function peel(c) {
    const { key, column, row } = c.slot;
    c.tile.depths.set(key, (c.tile.depths.get(key) || 0) + 1);
    c.tile.cards.add(c);
    c.slot = null;
    mountBottomSheet(column,row);
    trim(c.tile);
  }

  function placeCamera() {
    // Keep the layer close to the viewport. Between cell boundaries, pan the
    // whole pile without repainting the transform of every individual flyer.
    origin.x = Math.round(camera.x / spacing) * spacing;
    origin.y = Math.round(camera.y / spacing) * spacing;
    papers.style.left = (origin.x-camera.x)*zoom + "px";
    papers.style.top = (origin.y-camera.y)*zoom + "px";
    coverView();
    const dx = width / (2*zoom) + 220, dy = height / (2*zoom) + 220;
    const range = [origin.x, origin.y, width, height, zoom].join("/");
    if (range === lastRange) return;
    lastRange = range;
    for (const el of papers.children) paintCard(byElement.get(el));
    const bounds = [tileAt(origin.x-dx-50), tileAt(origin.x+dx+50), tileAt(origin.y-dy-50), tileAt(origin.y+dy+50)];
    const needed = new Set();
    for (let x = bounds[0]; x <= bounds[1]; x++) {
      for (let y = bounds[2]; y <= bounds[3]; y++) needed.add(tileFor(x, y));
    }
    for (const t of active) {
      if (needed.has(t)) continue;
      for (const c of t.cards) unmount(c);
      active.delete(t);
    }
    for (const t of needed) {
      t.seen = performance.now();
      active.add(t);
      for (const c of t.cards) {
        if (Math.abs(c.x-origin.x) <= dx && Math.abs(c.y-origin.y) <= dy) mount(c);
        else if (c.el && !moving.has(c) && gesture?.card !== c) unmount(c);
      }
    }
    if (tiles.size > Math.max(48, needed.size + 12)) {
      const distant = [...tiles.values()].filter(t => !active.has(t)).sort((a,b) => a.seen-b.seen);
      for (const t of distant.slice(0, tiles.size - Math.max(40, needed.size))) tiles.delete(t.key);
    }
  }

  function resize() {
    const rect = street.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    const shortSide = Math.min(width, height);
    zoom = shortSide <= 600 ? clamp(shortSide / 305, 1, 1.5) : 1;
    placeCamera();
  }

  function raise(c) {
    c.z = ++layer;
    c.el.style.zIndex = c.z;
  }

  // Only retire old sheets once a patch is packed. Prefer sheets buried under other centres.
  function trim(tile) {
    if (tile.cards.size <= 108) return;
    const cards = [...tile.cards].sort((a,b) => a.z-b.z);
    const eligible = cards.filter(c => !moving.has(c) && c !== inspected && c !== gesture?.card && c.el !== document.activeElement);
    const oldest = eligible.find(c => cards.filter(top => top.z > c.z && Math.hypot(top.x-c.x,top.y-c.y) < c.size*.59).length >= 2) || eligible[0];
    if (oldest) { unmount(oldest); tile.cards.delete(oldest); }
  }

  function settle(c) {
    moving.delete(c);
    c.vx = c.vy = c.spin = c.lift = 0;
    c.el?.classList.remove("raised");
    if (c.slot) return;
    const home = tileFor(tileAt(c.x), tileAt(c.y));
    if (home !== c.tile) {
      c.tile.cards.delete(c);
      home.cards.add(c);
      c.tile = home;
      trim(home);
      if (!active.has(home)) unmount(c);
    }
    paintCard(c);
  }

  function brush(c, now) {
    const speed = Math.hypot(c.vx,c.vy);
    if (speed < 130 || now < c.nextContact) return;
    for (const t of active) {
      for (const other of t.cards) {
        if (other === c || moving.has(other) || other === gesture?.card || !other.el) continue;
        const dx = other.x-c.x, dy = other.y-c.y;
        if (Math.abs(dx)>c.size*.65 || Math.abs(dy)>c.size*.65 || dx*c.vx+dy*c.vy<0) continue;
        other.vx = c.vx * .16; other.vy = c.vy * .16;
        other.spin = clamp((dx*c.vy - dy*c.vx)*.004,-60,60);
        other.nextContact = now+450;
        moving.add(other);
        c.nextContact = now+175;
        scheduleFrame();
        return;
      }
    }
  }

  function scheduleFrame() {
    if (!frame && !document.hidden && !viewer.open && !editor.open && !about.open) frame = requestAnimationFrame(animate);
  }
  function animate(now) {
    frame = 0;
    const dt = lastFrame ? Math.min((now-lastFrame)/1000,.045) : 1/60;
    lastFrame = now;
    if (cameraSlide) {
      const {from, to, start} = cameraSlide;
      const t = clamp((now-start)/320, 0, 1);
      camera.x = to + (from-to) * (1-t)**3;
      if (t === 1) cameraSlide = null;
      placeCamera();
    } else if (Math.hypot(panVX,panVY) > 10 && !gesture) {
      camera.x += panVX*dt; camera.y += panVY*dt;
      const decay = Math.exp(-5.5*dt);
      panVX *= decay; panVY *= decay;
      placeCamera();
    } else { panVX = panVY = 0; }
    const friction = Math.exp(-3.6*dt);
    for (const c of moving) {
      c.x += c.vx*dt; c.y += c.vy*dt; c.angle += c.spin*dt;
      c.vx *= friction; c.vy *= friction; c.spin *= friction;
      brush(c,now);
      if (Math.hypot(c.vx,c.vy) < 4 && Math.abs(c.spin)<3) settle(c);
      else paintCard(c);
    }
    if (cameraSlide || moving.size || panVX || panVY) scheduleFrame();
    else lastFrame = 0;
  }

  function inspect(c) {
    inspected = c;
    panVX = panVY = 0;
    if (frame) cancelAnimationFrame(frame);
    frame = lastFrame = 0;
    cameraSlide = null;
    viewerMessage.hidden = true;
    portrait.src = imagePath(c.person, true);
    document.querySelector("#person").textContent = c.person.name;
    document.querySelector("#details").textContent = [c.person.role, c.person.pitch, ...c.person.career].join(". ");
    saveView.disabled = !(portrait.complete && portrait.naturalWidth);
    viewer.showModal();
    window.trackFlyer?.("flyer_open", "viewer", c.person);
  }
  portrait.addEventListener("load", () => { saveView.disabled = false; });
  saveView.addEventListener("click", async () => {
    if (!inspected || saveView.disabled) return;
    const person = inspected.person;
    window.trackFlyer?.("flyer_save_click", "viewer", person);
    const canvas = document.createElement("canvas");
    canvas.width = portrait.naturalWidth;
    canvas.height = portrait.naturalHeight;
    saveView.disabled = true;
    try {
      canvas.getContext("2d").drawImage(portrait, 0, 0);
      const outcome = await saveFlyer(canvas, person.name);
      window.trackFlyer?.(outcome, "viewer", person);
    } catch {
      window.trackFlyer?.("flyer_save_error", "viewer", person);
      viewerMessage.textContent = "사진을 저장하지 못했어요. 다시 시도해 주세요.";
      viewerMessage.hidden = false;
    } finally {
      if (inspected?.person === person) saveView.disabled = false;
    }
  });
  document.querySelector("#open-about").addEventListener("click", () => {
    suspend();
    about.showModal();
  });
  about.addEventListener("close", scheduleFrame);
  for (const dialog of [viewer, editor, about]) {
    let beganOutside = false;
    function onBackdrop(event) {
      if (event.target !== dialog) return false;
      const rect = dialog.getBoundingClientRect();
      return event.clientX < rect.left || event.clientX >= rect.right ||
        event.clientY < rect.top || event.clientY >= rect.bottom;
    }
    dialog.addEventListener("pointerdown", event => { beganOutside = onBackdrop(event); });
    dialog.addEventListener("pointercancel", () => { beganOutside = false; });
    dialog.addEventListener("close", () => { beganOutside = false; });
    dialog.addEventListener("click", event => {
      if (beganOutside && onBackdrop(event) && !dialog.hasAttribute("aria-busy")) dialog.close();
      beganOutside = false;
    });
  }
  viewer.addEventListener("close", () => {
    if (inspected?.el) inspected.el.focus({ preventScroll: true });
    inspected = null; scheduleFrame();
  });

  street.addEventListener("pointerdown", event => {
    if (event.button !== 0 || viewer.open) return;
    cameraSlide = null;
    const {clientX: x, clientY: y} = event;
    if (gesture) {
      const g = gesture;
      if (event.pointerType !== "touch" || g.pointerType !== "touch" || g.pair || g.id === event.pointerId) return;
      if (g.card) settle(g.card);
      g.card = null;
      g.pair = new Map([[g.id, [g.x,g.y]], [event.pointerId, [x,y]]]);
      g.firstX = g.x = (g.x+x)/2; g.firstY = g.y = (g.y+y)/2;
      g.baseX = camera.x; g.baseY = camera.y;
      g.vx = g.vy = 0; g.dragged = true; g.time = performance.now();
      street.setPointerCapture(event.pointerId);
      return;
    }
    const card = event.shiftKey ? null : byElement.get(document.elementFromPoint(x,y)?.closest(".paper"));
    panVX = panVY = 0;
    gesture = { id:event.pointerId, pointerType:event.pointerType, card, x, y, firstX:x, firstY:y, vx:0, vy:0,
      time:performance.now(), dragged:false,
      baseX: card?.x ?? camera.x, baseY: card?.y ?? camera.y, angle:card?.angle ?? 0 };
    if (card) {
      moving.delete(card);
      card.vx = card.vy = card.spin = card.lift = 0;
      card.el.classList.add("raised"); paintCard(card);
    }
    street.setPointerCapture(event.pointerId);
  });

  function move(event) {
    const g = gesture;
    if (!g) return;
    let {clientX:x, clientY:y} = event;
    if (g.pair?.has(event.pointerId)) {
      g.pair.set(event.pointerId,[x,y]);
      const [a,b] = g.pair.values();
      x = (a[0]+b[0])/2; y = (a[1]+b[1])/2;
    } else if (g.id !== event.pointerId) return;
    const now = performance.now();
    const dx = (x-g.firstX)/zoom, dy = (y-g.firstY)/zoom;
    if (!g.dragged && Math.hypot(x-g.firstX,y-g.firstY)<5) return;
    if (!g.dragged && g.card) {
      if (g.card.slot) peel(g.card);
      raise(g.card);
    }
    g.dragged = true; street.classList.add("dragging");
    const dt = clamp((now-g.time)/1000,.008,.08);
    g.vx = .4*g.vx + .6*clamp((x-g.x)/(dt*zoom),-1800,1800);
    g.vy = .4*g.vy + .6*clamp((y-g.y)/(dt*zoom),-1800,1800);
    if (g.card) {
      const c = g.card;
      c.x = g.baseX+dx; c.y = g.baseY+dy;
      c.angle = g.angle+clamp(dx*.065-dy*.025,-17,17);
      c.lift = reduced.matches ? 0 : 13; c.vx = g.vx; c.vy = g.vy;
      brush(c,now); paintCard(c);
    } else { camera.x = g.baseX-dx; camera.y = g.baseY-dy; placeCamera(); }
    g.x = x; g.y = y; g.time = now;
  }
  street.addEventListener("pointermove", move);

  function release(event, cancelled) {
    const g = gesture;
    if (!g || (event && g.id !== event.pointerId && !g.pair?.has(event.pointerId))) return;
    if (event && !cancelled && !g.pair && (event.clientX!==g.x || event.clientY!==g.y)) move(event);
    gesture = null;
    for (const id of g.pair?.keys() ?? [g.id]) {
      if (street.hasPointerCapture(id)) street.releasePointerCapture(id);
    }
    street.classList.remove("dragging");
    const inertia = !cancelled && !reduced.matches ? Math.max(0,1-(performance.now()-g.time)/130) : 0;
    if (g.card) {
      const c = g.card;
      c.el.classList.remove("raised");
      c.lift = 0;
      if (!g.dragged || cancelled || !inertia) settle(c);
      if (!cancelled && g.dragged) window.trackFlyer?.("flyer_drag", "street", c.person);
      if (!cancelled && !g.dragged) inspect(c);
      else if (g.dragged && inertia) {
        c.vx = g.vx*inertia*.76; c.vy = g.vy*inertia*.76;
        const gripX = (g.firstX-width/2)/zoom+camera.x-g.baseX;
        const gripY = (g.firstY-height/2)/zoom+camera.y-g.baseY;
        c.spin = clamp((gripX*c.vy-gripY*c.vx)*.004,-210,210);
        moving.add(c); scheduleFrame();
      }
    } else if (g.dragged && inertia) {
      panVX = -g.vx*inertia*.72; panVY = -g.vy*inertia*.72; scheduleFrame();
    }
  }
  street.addEventListener("pointerup", e => release(e,false));
  street.addEventListener("pointercancel", e => release(e,true));
  street.addEventListener("lostpointercapture", e => release(e,true));
  street.addEventListener("contextmenu", e => e.preventDefault());
  street.addEventListener("click", event => {
    if (event.detail !== 0 || viewer.open) return;
    const card = byElement.get(event.target.closest(".paper"));
    if (card) inspect(card);
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Tab" || viewer.open || editor.open || about.open) return;
    for (const el of papers.children) {
      const c = byElement.get(el);
      const x = width/2 + (c.x-camera.x)*zoom, y = height/2 + (c.y-camera.y)*zoom;
      el.tabIndex = x > 0 && x < width && y > 0 && y < height &&
        document.elementFromPoint(x,y)?.closest(".paper") === el ? 0 : -1;
    }
  }, true);

  street.addEventListener("wheel", event => {
    if (event.ctrlKey || gesture) return;
    event.preventDefault();
    cameraSlide = null;
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
    camera.x += event.deltaX*units/zoom; camera.y += event.deltaY*units/zoom;
    panVX = panVY = 0; placeCamera();
  }, {passive:false});
  street.addEventListener("keydown", event => {
    const deltas = { ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1] };
    const dir = deltas[event.key];
    if (!dir || gesture) return;
    event.preventDefault();
    cameraSlide = null;
    street.focus({preventScroll:true});
    camera.x += dir[0]*140/zoom; camera.y += dir[1]*140/zoom;
    panVX = panVY = 0; placeCamera();
  });

  function suspend() {
    if (cameraSlide) {
      camera.x = cameraSlide.to;
      cameraSlide = null;
      placeCamera();
    }
    release(null,true);
    cancelAnimationFrame(frame);
    frame = lastFrame = 0; panVX = panVY = 0;
  }
  document.addEventListener("flyer-editor-open", suspend);
  editor.addEventListener("close", scheduleFrame);
  document.addEventListener("personal-flyer", ({detail: person}) => {
    const x = camera.x + (personal.length ? 262 : 0);
    const home = tileFor(tileAt(x), tileAt(camera.y));
    const card = makeCard(home, person, x, camera.y, 10, 203, ++layer);
    personal.push(person);
    if (x !== camera.x && !reduced.matches) {
      cameraSlide = {from: camera.x, to: x, start: performance.now()};
    } else {
      camera.x = x;
      placeCamera();
    }
    mount(card);
    trim(home);
    window.trackFlyer?.("flyer_publish", "editor");
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) suspend();
    else scheduleFrame();
  });
  window.addEventListener("blur", () => release(null,true));
  new ResizeObserver(resize).observe(street);
  resize();
})();
