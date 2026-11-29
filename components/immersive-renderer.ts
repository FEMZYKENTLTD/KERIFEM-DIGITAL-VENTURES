import * as THREE from 'three';

/** A decorative scene: no live data, services or metrics are represented here. */
export function createImmersiveRenderer(container: HTMLElement) {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'low-power',
    });
  } catch {
    return null;
  }
  const lowPower =
    (window.matchMedia && window.matchMedia('(max-width: 560px)').matches) ||
    (typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4);
  renderer.setPixelRatio(lowPower ? 1 : Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.5;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(0, 0, 8.8);
  const root = new THREE.Group();
  scene.add(root);
  const core = new THREE.Group();
  root.add(core);
  const objects: THREE.Object3D[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  function track<T extends THREE.BufferGeometry>(geometry: T): T {
    geometries.push(geometry);
    return geometry;
  }
  function material<T extends THREE.Material>(value: T): T {
    materials.push(value);
    return value;
  }

  const gem = new THREE.Mesh(
    track(new THREE.IcosahedronGeometry(1.12, 1)),
    material(
      new THREE.MeshPhysicalMaterial({
        color: 0x66d9ff,
        metalness: 0.55,
        roughness: 0.16,
        flatShading: true,
        clearcoat: 1,
        clearcoatRoughness: 0.18,
        emissive: 0x00e5ff,
        emissiveIntensity: 0.38,
      }),
    ),
  );
  core.add(gem);
  const wire = new THREE.LineSegments(
    track(new THREE.EdgesGeometry(track(new THREE.IcosahedronGeometry(1.14, 1)))),
    material(new THREE.LineBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.85 })),
  );
  core.add(wire);
  const rings = [
    { radius: 1.7, tilt: [1.12, 0.2, 0.2], color: 0x00e5ff },
    { radius: 2.05, tilt: [0.35, 1.15, 0.35], color: 0xa855f7 },
    { radius: 2.38, tilt: [0.8, -0.65, 0.1], color: 0xec4899 },
  ];
  rings.forEach(({ radius, tilt, color }, index) => {
    const group = new THREE.Group();
    group.rotation.set(tilt[0], tilt[1], tilt[2]);
    root.add(group);
    const ring = new THREE.Mesh(
      track(new THREE.TorusGeometry(radius, 0.009, 5, 110)),
      material(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72 })),
    );
    group.add(ring);
    const bead = new THREE.Mesh(
      track(new THREE.IcosahedronGeometry(index === 0 ? 0.1 : 0.07, 1)),
      material(
        new THREE.MeshStandardMaterial({
          color,
          metalness: 0.5,
          roughness: 0.24,
          emissive: color,
          emissiveIntensity: 0.18,
        }),
      ),
    );
    bead.position.set(radius, 0, 0);
    group.add(bead);
    objects.push(group);
  });
  // Seeded points avoid layout-changing randomness between scene instances.
  const pointCount = lowPower ? 70 : 150;
  const points = new Float32Array(pointCount * 3);
  const pointColors = new Float32Array(pointCount * 3);
  const palette = [
    new THREE.Color(0x00e5ff),
    new THREE.Color(0xa855f7),
    new THREE.Color(0xffb547),
    new THREE.Color(0x3478ff),
  ];
  let seed = 121;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < pointCount; i += 1) {
    points[i * 3] = (random() - 0.5) * 10;
    points[i * 3 + 1] = (random() - 0.5) * 7.5;
    points[i * 3 + 2] = (random() - 0.5) * 3.5 - 2;
    const tint = palette[Math.floor(random() * palette.length)];
    pointColors[i * 3] = tint.r;
    pointColors[i * 3 + 1] = tint.g;
    pointColors[i * 3 + 2] = tint.b;
  }
  const pointsGeometry = track(new THREE.BufferGeometry());
  pointsGeometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
  pointsGeometry.setAttribute('color', new THREE.BufferAttribute(pointColors, 3));
  scene.add(
    new THREE.Points(
      pointsGeometry,
      material(
        new THREE.PointsMaterial({
          size: 0.035,
          transparent: true,
          opacity: 0.85,
          vertexColors: true,
        }),
      ),
    ),
  );
  scene.add(new THREE.AmbientLight(0x5f7cff, 1.1));
  const cyan = new THREE.PointLight(0x00e5ff, 70, 22);
  cyan.position.set(3.5, 4, 4.5);
  scene.add(cyan);
  const violet = new THREE.PointLight(0xa855f7, 55, 20);
  violet.position.set(-4, -2.5, 3);
  scene.add(violet);
  const amber = new THREE.PointLight(0xffb547, 34, 16);
  amber.position.set(0.5, 3.4, -2.6);
  scene.add(amber);

  let frame = 0;
  let running = false;
  let disposed = false;
  let lost = false;
  let pointerX = 0;
  let pointerY = 0;
  let previous = 0;
  let elapsed = 0;
  function render(time: number) {
    if (!running || disposed) return;
    const delta = previous ? Math.min((time - previous) / 1000, 0.05) : 0;
    previous = time;
    elapsed += delta;
    root.rotation.y += (pointerX * 0.3 - root.rotation.y) * 0.035;
    root.rotation.x += (pointerY * 0.22 - root.rotation.x) * 0.035;
    core.rotation.y = elapsed * 0.18;
    core.rotation.x = Math.sin(elapsed * 0.22) * 0.16;
    objects.forEach((object, index) => {
      object.rotation.z += delta * (index % 2 ? -0.14 : 0.17);
    });
    renderer.render(scene, camera);
    frame = requestAnimationFrame(render);
  }
  function resize() {
    const { width, height } = container.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.position.z = width < 480 ? 10 : 8.8;
    camera.updateProjectionMatrix();
  }
  function move(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return;
    const bounds = container.getBoundingClientRect();
    pointerX = ((event.clientX - bounds.left) / bounds.width - 0.5) * 2;
    pointerY = ((event.clientY - bounds.top) / bounds.height - 0.5) * 2;
  }
  function reset() {
    pointerX = 0;
    pointerY = 0;
  }
  function stop() {
    running = false;
    previous = 0;
    cancelAnimationFrame(frame);
  }
  function contextLost(event: Event) {
    event.preventDefault();
    lost = true;
    stop();
    container.removeAttribute('data-webgl');
  }
  const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  resizeObserver?.observe(container);
  window.addEventListener('resize', resize);
  container.addEventListener('pointermove', move);
  container.addEventListener('pointerleave', reset);
  renderer.domElement.addEventListener('webglcontextlost', contextLost);
  resize();
  return {
    start() {
      if (!disposed && !lost && !running) {
        running = true;
        frame = requestAnimationFrame(render);
      }
    },
    stop,
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      container.removeEventListener('pointermove', move);
      container.removeEventListener('pointerleave', reset);
      renderer.domElement.removeEventListener('webglcontextlost', contextLost);
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((value) => value.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
