// The register's curated test table, keyed by normalized tag. Shared by the
// build (labels, Baseline IDs) and the client survey (tests, context notes).
// Tests detect presence only. They never prompt, never construct an
// AudioContext, never call getUserMedia, and never send anything anywhere.

export type TestState = 'detected' | 'absent' | 'blocked' | 'unknown';

export interface TestResult {
  state: TestState;
  detail: string;
}

/** What the environment survey measured, for context notes. */
export interface SurveyEnvironment {
  dpr: number;
  refreshHz: number | null;
  reducedMotion: boolean;
  microphone: PermissionState | null;
  camera: PermissionState | null;
}

export interface Technique {
  /** Display name, for example "sibling-index()". */
  label: string;
  /** Omitted for technique notes with no browser dependency. */
  test?: () => TestResult | Promise<TestResult>;
  /** Environment notes relevant to this technique, or null when there is nothing to say. */
  context?: (env: SurveyEnvironment) => string | null | Promise<string | null>;
  /** An ID in the web-features dataset, for the build-time Baseline note. */
  webFeature?: string;
  /** A handling note for objects that use this technique, in the register's procedure voice. */
  handling?: string;
}

const ALIASES: Record<string, string> = {
  webaudio: 'web-audio',
  audio: 'web-audio',
  audiocontext: 'web-audio',
  '@property': 'at-property',
  property: 'at-property',
  'registered-custom-properties': 'at-property',
  microphone: 'getusermedia',
  mic: 'getusermedia',
  'media-capture': 'getusermedia',
  'canvas-2d': 'canvas',
  canvas2d: 'canvas',
  'scroll-timeline': 'scroll-driven-animations',
  'view-timeline': 'scroll-driven-animations',
  'scroll-driven': 'scroll-driven-animations',
  'view-transition': 'view-transitions',
  anchor: 'anchor-positioning',
  'anchor-position': 'anchor-positioning',
  'container-query': 'container-queries',
  'popover-api': 'popover',
  webassembly: 'wasm',
  offscreencanvas: 'offscreen-canvas',
  workers: 'web-workers',
  'web-worker': 'web-workers',
  'dedicated-workers': 'web-workers',
  deviceorientation: 'device-orientation',
  'device-orientation-events': 'device-orientation',
  'gamepad-api': 'gamepad',
  midi: 'web-midi',
  webmidi: 'web-midi',
  speech: 'speech-synthesis',
  speechsynthesis: 'speech-synthesis',
  'progress-function': 'progress',
  'event-source': 'eventsource',
  sse: 'eventsource',
  'server-sent-events': 'eventsource',
  'doc-pip': 'document-picture-in-picture',
  'document-pip': 'document-picture-in-picture',
  'intl.segmenter': 'intl-segmenter',
  segmenter: 'intl-segmenter',
  pointerevents: 'pointer-events',
  pointer: 'pointer-events',
};

/** Lowercase, drop "()" and a leading ":", hyphenate spaces, then map aliases. */
export function normalizeTag(tag: string): string {
  const key = tag
    .trim()
    .toLowerCase()
    .replace(/\(\)$/, '')
    .replace(/^:/, '')
    .replace(/[\s_]+/g, '-');
  return ALIASES[key] ?? key;
}

const present = (ok: boolean, yes: string, no: string): TestResult =>
  ok ? { state: 'detected', detail: yes } : { state: 'absent', detail: no };

const supports = (declaration: string, label: string): TestResult => {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') {
    return { state: 'unknown', detail: 'CSS.supports() is not available' };
  }
  return present(CSS.supports(declaration), `${label} parses`, `${label} does not parse`);
};

const context = (kind: '2d' | 'webgl' | 'webgl2'): RenderingContext | null => {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    return canvas.getContext(kind);
  } catch {
    return null;
  }
};

const releaseGl = (gl: RenderingContext | null) => {
  if (gl && 'getExtension' in gl) gl.getExtension('WEBGL_lose_context')?.loseContext();
};

const display = (env: SurveyEnvironment) =>
  `Display ${Number(env.dpr.toFixed(2))}x` +
  (env.refreshHz ? `, refresh measured about ${env.refreshHz} Hz.` : '; refresh not measured.');

const permissionWords: Record<PermissionState, string> = {
  granted: 'granted',
  prompt: 'not yet asked',
  denied: 'denied',
};

let webgpuAdapterNote: string | null = null;

export const TECHNIQUES: Record<string, Technique> = {
  'sibling-index': {
    label: 'sibling-index()',
    webFeature: 'sibling-count',
    test: () => supports('order: sibling-index()', 'order: sibling-index()'),
  },
  'sibling-count': {
    label: 'sibling-count()',
    webFeature: 'sibling-count',
    test: () => supports('order: sibling-count()', 'order: sibling-count()'),
  },
  progress: {
    label: 'progress()',
    webFeature: 'progress-function',
    test: () => supports('opacity: progress(1, 0, 2)', 'opacity: progress(1, 0, 2)'),
  },
  'scroll-driven-animations': {
    label: 'Scroll-driven animations',
    webFeature: 'scroll-driven-animations',
    test: () => supports('animation-timeline: view()', 'animation-timeline: view()'),
    handling: 'Moves as you scroll.',
    context: (env) =>
      env.reducedMotion
        ? 'Reduced motion: requested in this browser.'
        : 'Reduced motion: not requested, so scroll-linked motion will play.',
  },
  'at-property': {
    label: '@property',
    webFeature: 'registered-custom-properties',
    test: () =>
      present(
        typeof CSS !== 'undefined' && typeof CSS.registerProperty === 'function',
        'CSS.registerProperty() present',
        'CSS.registerProperty() missing',
      ),
  },
  has: {
    label: ':has()',
    webFeature: 'has',
    test: () => supports('selector(:has(a))', 'selector(:has(a))'),
  },
  canvas: {
    label: 'Canvas 2D',
    webFeature: 'canvas-2d',
    test: () => present(context('2d') !== null, 'a 2D context opens', 'no 2D context'),
    context: display,
  },
  'web-audio': {
    label: 'Web Audio',
    webFeature: 'web-audio',
    handling: 'May make sound.',
    test: () => {
      if (typeof AudioContext === 'function') return { state: 'detected', detail: 'AudioContext present, not started' };
      if ('webkitAudioContext' in window) return { state: 'detected', detail: 'prefixed webkitAudioContext only' };
      return { state: 'absent', detail: 'no AudioContext' };
    },
    context: () => {
      const nav = navigator as Navigator & { getAutoplayPolicy?: (type: string) => string };
      if (typeof nav.getAutoplayPolicy !== 'function') return null;
      try {
        const policy = nav.getAutoplayPolicy('audiocontext');
        return policy === 'allowed'
          ? 'Autoplay policy for audio: allowed.'
          : 'Autoplay policy for audio: sound waits for a tap or key press.';
      } catch {
        return null;
      }
    },
  },
  'audio-worklet': {
    label: 'AudioWorklet',
    webFeature: 'audio-worklet',
    handling: 'May make sound.',
    test: () =>
      present(typeof AudioWorkletNode === 'function', 'AudioWorkletNode present, not started', 'no AudioWorkletNode'),
  },
  getusermedia: {
    label: 'getUserMedia',
    webFeature: 'media-capture',
    handling: 'May ask for your microphone. This register never does.',
    test: async () => {
      if (!window.isSecureContext) return { state: 'blocked', detail: 'not a secure context' };
      if (typeof navigator.mediaDevices?.getUserMedia !== 'function') {
        return { state: 'absent', detail: 'mediaDevices.getUserMedia missing' };
      }
      const state = await queryPermission('microphone');
      if (state === 'denied') return { state: 'blocked', detail: 'microphone permission denied for this site' };
      return { state: 'detected', detail: 'present; never called here' };
    },
    context: (env) =>
      env.microphone
        ? `Microphone permission for this site: ${permissionWords[env.microphone]}. Permission is per site, so this is the state the exhibit will see.`
        : 'Microphone permission for this site: not disclosed by this browser.',
  },
  camera: {
    label: 'Camera',
    webFeature: 'media-capture',
    handling: 'May ask for your camera. This register never does.',
    test: async () => {
      if (!window.isSecureContext) return { state: 'blocked', detail: 'not a secure context' };
      if (typeof navigator.mediaDevices?.getUserMedia !== 'function') {
        return { state: 'absent', detail: 'mediaDevices.getUserMedia missing' };
      }
      const state = await queryPermission('camera');
      if (state === 'denied') return { state: 'blocked', detail: 'camera permission denied for this site' };
      return { state: 'detected', detail: 'present; never called here' };
    },
    context: (env) =>
      env.camera
        ? `Camera permission for this site: ${permissionWords[env.camera]}. Permission is per site, so this is the state the exhibit will see.`
        : 'Camera permission for this site: not disclosed by this browser.',
  },
  webgl: {
    label: 'WebGL',
    webFeature: 'webgl',
    handling: 'Renders on the GPU.',
    test: () => {
      const gl = context('webgl');
      releaseGl(gl);
      return present(gl !== null, 'a WebGL context opens', 'no WebGL context');
    },
    context: display,
  },
  webgl2: {
    label: 'WebGL 2',
    webFeature: 'webgl2',
    handling: 'Renders on the GPU.',
    test: () => {
      const gl = context('webgl2');
      releaseGl(gl);
      return present(gl !== null, 'a WebGL 2 context opens', 'no WebGL 2 context');
    },
    context: display,
  },
  'html-in-canvas': {
    label: 'HTML in canvas',
    handling: 'Draws live HTML into a canvas, where it stays selectable and typeable.',
    test: () => {
      const canvas = document.createElement('canvas');
      canvas.setAttribute('content', 'drawable');
      const drawable = (canvas as HTMLCanvasElement & { content?: string }).content === 'drawable';
      const upload =
        typeof WebGL2RenderingContext === 'function' && 'texElementSubImage2D' in WebGL2RenderingContext.prototype;
      return present(
        drawable && upload,
        'canvas content="drawable" and texElementSubImage2D() present',
        drawable ? 'drawable canvas present, but no texElementSubImage2D()' : 'canvas content="drawable" not supported',
      );
    },
  },
  'color-buffer-float': {
    label: 'Float render targets',
    handling: 'Keeps its working numbers in GPU memory.',
    test: () => {
      const gl = context('webgl2') as WebGL2RenderingContext | null;
      if (!gl) return { state: 'absent', detail: 'no WebGL 2 context' };
      const ok = gl.getExtension('EXT_color_buffer_float') !== null;
      releaseGl(gl);
      return present(ok, 'EXT_color_buffer_float present', 'EXT_color_buffer_float missing');
    },
    context: display,
  },
  webgpu: {
    label: 'WebGPU',
    webFeature: 'webgpu',
    handling: 'Renders on the GPU.',
    test: async () => {
      const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
      if (!gpu) return { state: 'absent', detail: 'navigator.gpu missing' };
      const adapter = (await gpu.requestAdapter()) as { info?: { vendor?: string; architecture?: string } } | null;
      if (!adapter) return { state: 'absent', detail: 'navigator.gpu present, but no adapter' };
      const info = [adapter.info?.vendor, adapter.info?.architecture].filter(Boolean).join(' ');
      webgpuAdapterNote = info ? `WebGPU adapter: ${info}.` : null;
      return { state: 'detected', detail: 'an adapter is available' };
    },
    context: (env) => [webgpuAdapterNote, display(env)].filter(Boolean).join(' '),
  },
  'view-transitions': {
    label: 'View transitions',
    webFeature: 'view-transitions',
    test: () =>
      present(
        typeof document.startViewTransition === 'function',
        'document.startViewTransition() present',
        'document.startViewTransition() missing',
      ),
  },
  'cross-document-view-transitions': {
    label: 'Cross-document view transitions',
    webFeature: 'cross-document-view-transitions',
    test: () => present('onpagereveal' in window, 'the pagereveal event is supported', 'no pagereveal event'),
  },
  'speculation-rules': {
    label: 'Speculation rules',
    webFeature: 'speculation-rules',
    test: () =>
      present(
        typeof HTMLScriptElement.supports === 'function' && HTMLScriptElement.supports('speculationrules'),
        'script type="speculationrules" is supported',
        'speculation rules unsupported',
      ),
  },
  'anchor-positioning': {
    label: 'Anchor positioning',
    webFeature: 'anchor-positioning',
    test: () => supports('anchor-name: --a', 'anchor-name: --a'),
  },
  'container-queries': {
    label: 'Container queries',
    webFeature: 'container-queries',
    test: () => supports('container-type: inline-size', 'container-type: inline-size'),
  },
  'mix-blend-mode': {
    label: 'mix-blend-mode',
    webFeature: 'mix-blend-mode',
    test: () => supports('mix-blend-mode: difference', 'mix-blend-mode: difference'),
  },
  popover: {
    label: 'Popover',
    webFeature: 'popover',
    test: () =>
      present('popover' in HTMLElement.prototype, 'the popover attribute is reflected', 'no popover attribute'),
  },
  'hidden-until-found': {
    label: 'hidden="until-found"',
    webFeature: 'hidden-until-found',
    test: () =>
      present(
        'onbeforematch' in document.documentElement,
        'the beforematch event is supported',
        'no beforematch event; find in page cannot reveal hidden text',
      ),
  },
  'customizable-select': {
    label: 'Customizable <select>',
    webFeature: 'customizable-select',
    test: () => supports('appearance: base-select', 'appearance: base-select'),
  },
  'text-fit': {
    label: 'text-fit',
    webFeature: 'text-fit',
    test: () => supports('text-fit: grow', 'text-fit: grow'),
  },
  'gap-decorations': {
    label: 'Gap decorations',
    webFeature: 'gap-decorations',
    test: () => supports('row-rule: 1px solid black', 'row-rule'),
  },
  'initial-letter': {
    label: 'initial-letter',
    webFeature: 'initial-letter',
    test: () => supports('initial-letter: 3', 'initial-letter: 3'),
  },
  'exclusive-accordion': {
    label: 'Exclusive accordions (<details name>)',
    webFeature: 'details-name',
    test: () =>
      present(
        typeof HTMLDetailsElement !== 'undefined' && 'name' in HTMLDetailsElement.prototype,
        'details elements take a name',
        'details elements ignore name; several can open at once',
      ),
  },
  'field-sizing': {
    label: 'field-sizing',
    webFeature: 'field-sizing',
    test: () => supports('field-sizing: content', 'field-sizing: content'),
  },
  'scroll-snap': {
    label: 'Scroll snap',
    webFeature: 'scroll-snap',
    test: () => supports('scroll-snap-type: x mandatory', 'scroll-snap-type: x mandatory'),
  },
  'resize-observer': {
    label: 'ResizeObserver',
    webFeature: 'resize-observer',
    test: () => present(typeof ResizeObserver === 'function', 'ResizeObserver present', 'ResizeObserver missing'),
  },
  wasm: {
    label: 'WebAssembly',
    webFeature: 'wasm',
    test: () => present(typeof WebAssembly === 'object', 'WebAssembly present', 'WebAssembly missing'),
  },
  'offscreen-canvas': {
    label: 'OffscreenCanvas',
    webFeature: 'offscreen-canvas',
    test: () => present(typeof OffscreenCanvas === 'function', 'OffscreenCanvas present', 'OffscreenCanvas missing'),
    context: display,
  },
  'web-workers': {
    label: 'Web workers',
    webFeature: 'dedicated-workers',
    test: () => present(typeof Worker === 'function', 'Worker present', 'Worker missing'),
  },
  'shared-workers': {
    label: 'Shared workers',
    webFeature: 'shared-workers',
    handling: 'Runs one script shared by its own copies in your other windows, and nowhere else.',
    test: () => present(typeof SharedWorker === 'function', 'SharedWorker present', 'SharedWorker missing'),
  },
  'device-orientation': {
    label: 'Device orientation',
    webFeature: 'device-orientation-events',
    handling: 'Responds to how the device is held, and may ask for motion access.',
    test: () => {
      if (typeof DeviceOrientationEvent !== 'function')
        return { state: 'absent', detail: 'DeviceOrientationEvent missing' };
      const needsPermission =
        typeof (DeviceOrientationEvent as unknown as { requestPermission?: unknown }).requestPermission === 'function';
      return {
        state: 'detected',
        detail: needsPermission
          ? 'present; requires permission, asked on a tap'
          : 'present; a sensor is not guaranteed',
      };
    },
  },
  'device-motion': {
    label: 'Device motion',
    webFeature: 'device-orientation-events',
    handling: 'Responds to the device being tilted or shaken, and may ask for motion access.',
    test: () => {
      if (typeof DeviceMotionEvent !== 'function') return { state: 'absent', detail: 'DeviceMotionEvent missing' };
      const needsPermission =
        typeof (DeviceMotionEvent as unknown as { requestPermission?: unknown }).requestPermission === 'function';
      return {
        state: 'detected',
        detail: needsPermission
          ? 'present; requires permission, asked on a tap'
          : 'present; a sensor is not guaranteed',
      };
    },
  },
  gamepad: {
    label: 'Gamepad',
    webFeature: 'gamepad',
    handling: 'Accepts a game controller.',
    test: () =>
      present(typeof navigator.getGamepads === 'function', 'navigator.getGamepads() present', 'Gamepad API missing'),
  },
  'web-midi': {
    label: 'Web MIDI',
    webFeature: 'web-midi',
    handling: 'May ask for access to MIDI devices.',
    test: () =>
      present(
        typeof (navigator as Navigator & { requestMIDIAccess?: unknown }).requestMIDIAccess === 'function',
        'present; never called here',
        'navigator.requestMIDIAccess() missing',
      ),
  },
  'speech-synthesis': {
    label: 'Speech synthesis',
    webFeature: 'speech-synthesis',
    handling: 'May speak aloud.',
    test: () => present('speechSynthesis' in window, 'speechSynthesis present', 'speechSynthesis missing'),
  },
  eventsource: {
    label: 'Server-sent events',
    webFeature: 'server-sent-events',
    handling: 'Streams live data from an outside source while open.',
    test: () => present(typeof EventSource === 'function', 'EventSource present', 'EventSource missing'),
  },
  'document-picture-in-picture': {
    label: 'Document Picture-in-Picture',
    webFeature: 'document-picture-in-picture',
    handling: 'May open a floating window when you ask it to.',
    test: () => {
      if (!window.isSecureContext) return { state: 'blocked', detail: 'not a secure context' };
      return present(
        'documentPictureInPicture' in window,
        'window.documentPictureInPicture present',
        'window.documentPictureInPicture missing',
      );
    },
  },
  'broadcast-channel': {
    label: 'BroadcastChannel',
    webFeature: 'broadcast-channel',
    handling: 'Talks to its own copies in your other tabs, and nowhere else.',
    test: () => present(typeof BroadcastChannel === 'function', 'BroadcastChannel present', 'BroadcastChannel missing'),
  },
  'font-loading': {
    label: 'CSS Font Loading',
    webFeature: 'font-loading',
    test: () =>
      present(
        typeof FontFace === 'function' && 'fonts' in document,
        'FontFace and document.fonts present',
        'FontFace or document.fonts missing',
      ),
  },
  'compression-streams': {
    label: 'Compression streams',
    webFeature: 'compression-streams',
    test: () =>
      present(typeof CompressionStream === 'function', 'CompressionStream present', 'CompressionStream missing'),
  },
  'page-visibility': {
    label: 'Page Visibility',
    webFeature: 'page-visibility',
    test: () =>
      present(
        typeof document.visibilityState === 'string',
        `document.visibilityState present (${document.visibilityState})`,
        'document.visibilityState missing',
      ),
  },
  'intl-segmenter': {
    label: 'Intl.Segmenter',
    webFeature: 'intl-segmenter',
    test: () =>
      present(
        typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function',
        'Intl.Segmenter present',
        'Intl.Segmenter missing',
      ),
  },
  'pointer-events': {
    label: 'Pointer events',
    webFeature: 'pointer-events',
    test: () => present(typeof PointerEvent === 'function', 'PointerEvent present', 'PointerEvent missing'),
  },
  'web-crypto': {
    label: 'Web Crypto',
    webFeature: 'web-cryptography',
    test: () => {
      if (!window.isSecureContext) return { state: 'blocked', detail: 'not a secure context' };
      return present(typeof crypto?.subtle?.digest === 'function', 'crypto.subtle present', 'crypto.subtle missing');
    },
  },
  'screen-capture': {
    label: 'Screen capture',
    webFeature: 'screen-capture',
    handling: 'May ask to capture your screen or a window when you choose to; nothing leaves the page.',
    test: () => {
      if (!window.isSecureContext) return { state: 'blocked', detail: 'not a secure context' };
      return present(
        typeof navigator.mediaDevices?.getDisplayMedia === 'function',
        'present; never called here',
        'mediaDevices.getDisplayMedia missing',
      );
    },
  },
  'media-recorder': {
    label: 'MediaRecorder',
    webFeature: 'mediastream-recording',
    handling: 'Can save what it shows as a video file.',
    test: () => present(typeof MediaRecorder === 'function', 'MediaRecorder present', 'MediaRecorder missing'),
  },
  websockets: {
    label: 'WebSockets',
    webFeature: 'websockets',
    handling: 'Talks to other visitors through public relays while open.',
    test: () => present(typeof WebSocket === 'function', 'WebSocket present, not opened', 'WebSocket missing'),
  },
  'media-session': {
    label: 'Media Session',
    webFeature: 'media-session',
    test: () =>
      present('mediaSession' in navigator, 'navigator.mediaSession present', 'no Media Session; media keys do nothing'),
  },
  'offline-audio-context': {
    label: 'OfflineAudioContext',
    webFeature: 'offline-audio-context',
    handling: 'May make sound.',
    test: () =>
      present(
        typeof OfflineAudioContext === 'function',
        'OfflineAudioContext present, not started',
        'no OfflineAudioContext',
      ),
  },
  fullscreen: {
    label: 'Fullscreen API',
    webFeature: 'fullscreen',
    test: () =>
      present(
        typeof document.documentElement.requestFullscreen === 'function' && document.fullscreenEnabled,
        'requestFullscreen present and enabled; never called here',
        'no Fullscreen API, or fullscreen not allowed here',
      ),
  },
  geolocation: {
    label: 'Geolocation',
    webFeature: 'geolocation',
    handling: 'May ask for your location when you choose to share it; it is never sent anywhere.',
    test: () =>
      present('geolocation' in navigator, 'navigator.geolocation present; never called here', 'Geolocation missing'),
  },
  // Technique notes: no browser dependency, so no test and no light.
  typography: { label: 'Typography' },
  pretext: { label: 'Pretext' },
  favicon: { label: 'Favicon' },
  css: { label: 'CSS' },
  'split-flap': { label: 'Split-flap' },
  'live-data': { label: 'Live data' },
  html: { label: 'HTML' },
  svg: { label: 'SVG' },
  javascript: { label: 'JavaScript' },
  physics: { label: 'Physics' },
  autocorrelation: { label: 'Autocorrelation' },
  miniseed: { label: 'miniSEED' },
  seismology: { label: 'Seismology' },
  visited: { label: ':visited' },
  'static-generation': { label: 'Static generation' },
  teletext: { label: 'Teletext' },
  'svg-lighting': { label: 'SVG lighting filters' },
  print: { label: 'Print stylesheet' },
  gnomonics: { label: 'Gnomonics' },
  'light-lists': { label: 'Lists of lights' },
  'web-mercator': { label: 'Web Mercator' },
  autostereogram: { label: 'Autostereogram' },
  collodion: { label: 'Wet-plate collodion' },
  'multiple-windows': { label: 'Multiple windows', handling: 'May open a second window when you ask it to.' },
  'flip-fluid': { label: 'FLIP fluid' },
  'absolute-block': { label: 'Absolute block signalling' },
  'motion-compensation': { label: 'Motion compensation' },
  dct: { label: 'Discrete cosine transform' },
  'optical-illusions': { label: 'Optical illusions' },
  psychophysics: { label: 'Psychophysics' },
  raymarching: { label: 'Ray marching' },
  translucency: { label: 'Translucency' },
  frottage: { label: 'Frottage' },
  'distance-transform': { label: 'Distance transform' },
  'cloud-chamber': { label: 'Cloud chamber' },
  'monte-carlo': { label: 'Monte Carlo transport' },
  opentype: { label: 'OpenType font writing' },
  iiif: { label: 'IIIF Image API' },
  'crystal-growth': { label: 'Crystal growth' },
  'coupled-lattice-map': { label: 'Coupled lattice map' },
  sgp4: { label: 'SGP4 orbit propagation' },
  'atmospheric-scattering': { label: 'Atmospheric scattering' },
  'satellite-imagery': { label: 'Satellite imagery' },
  'weaving-drafts': { label: 'Weaving drafts' },
  'qr-code': { label: 'QR Code' },
  'reed-solomon': { label: 'Reed-Solomon codes' },
  electromechanical: { label: 'Electromechanical scoring' },
  'restricted-three-body': { label: 'Restricted three-body problem' },
  'photographic-plates': { label: 'Photographic plates' },
  'sound-change': { label: 'Sound change' },
  'writing-systems': { label: 'Writing systems' },
  'interlinear-gloss': { label: 'Interlinear glossing' },
  echolocation: { label: 'Echolocation' },
  'ray-casting': { label: 'Ray casting' },
  ferrofluid: { label: 'Ferrofluid' },
  'pattern-formation': { label: 'Pattern formation' },
  fft: { label: 'Fast Fourier transform' },
  'circuit-simulation': { label: 'Circuit simulation (modified nodal analysis)' },
  'newton-raphson': { label: 'Newton-Raphson iteration' },
  'interactive-fiction': { label: 'Interactive fiction' },
  'change-ringing': { label: 'Change ringing' },
  'place-notation': { label: 'Place notation' },
  'kinetic-sculpture': { label: 'Kinetic sculpture' },
  'radio-browser': { label: 'Radio Browser directory' },
  statics: { label: 'Statics' },
  'waggle-dance': { label: 'Waggle dance' },
  'sun-compass': { label: 'Sun compass' },
  voronoi: { label: 'Voronoi diagram' },
  spectroscopy: { label: 'Spectroscopy' },
  'gas-discharge': { label: 'Gas discharge' },
  'single-line-fonts': { label: 'Single-line fonts' },
  'text-parser': { label: 'Text parser' },
  'procedural-text': { label: 'Procedural text' },
  'layout-physics': { label: 'Physics on the page layout' },
  'constraint-based-geolocation': { label: 'Constraint-based geolocation' },
  mokuhanga: { label: 'Mokuhanga (woodblock printing)' },
  'open-meteo': { label: 'Open-Meteo forecasts' },
  'lunar-ephemeris': { label: 'Sun and Moon positions' },
  'compass-and-straightedge': { label: 'Compass-and-straightedge construction' },
  'gothic-tracery': { label: 'Gothic tracery' },
  demoscene: { label: 'Demoscene' },
  'subtractive-synthesis': { label: 'Subtractive synthesis' },
  bloom: { label: 'Bloom' },
  'explorable-explanation': { label: 'Explorable explanation' },
  'geometric-optics': { label: 'Geometric optics' },
  'airy-theory': { label: 'Airy theory' },
  colorimetry: { label: 'Colorimetry' },
  'reflection-groups': { label: 'Reflection groups' },
  'rigid-body-physics': { label: 'Rigid-body physics' },
  combustion: { label: 'Combustion' },
  'stable-fluids': { label: 'Stable fluids' },
  expectiminimax: { label: 'Expectiminimax' },
  'karplus-strong': { label: 'Karplus-Strong synthesis' },
  'k-means': { label: 'k-means clustering' },
  'marching-squares': { label: 'Marching squares' },
  andamento: { label: 'Andamento (mosaic coursing)' },
  'sail-aerodynamics': { label: 'Sail aerodynamics' },
  'racing-rules': { label: 'Racing Rules of Sailing' },
  unicode: { label: 'Unicode Character Database' },
  'font-fallback': { label: 'Font fallback' },
  'hilbert-curve': { label: 'Hilbert curve' },
  mqtt: { label: 'MQTT' },
  multiplayer: { label: 'Shared with other visitors' },
  'position-based-dynamics': { label: 'Position-based dynamics' },
  'knot-theory': { label: 'Knot theory' },
  'fox-colorings': { label: 'Fox colorings' },
  'mathematical-card-tricks': { label: 'Mathematical card tricks' },
  'gilbreath-shuffle': { label: 'Gilbreath shuffle' },
  'kruskal-count': { label: 'Kruskal count' },
  'commitment-scheme': { label: 'Commitment scheme' },
  'blackout-poetry': { label: 'Blackout poetry' },
  halftone: { label: 'Halftone screening' },
  'domino-toppling': { label: 'Domino toppling' },
  'browser-fingerprinting': { label: 'Browser fingerprinting' },
  'machine-readable-zone': { label: 'Machine-readable zone' },
  'line-engraving': { label: 'Line engraving' },
  'basic-interpreter': { label: 'BASIC interpreter' },
  'type-in-programs': { label: 'Type-in programs' },
  'music-macro-language': { label: 'Music Macro Language' },
  'frequency-shift-keying': { label: 'Frequency-shift keying' },
  'seek-and-find': { label: 'Seek and find' },
  'daily-puzzle': { label: 'Daily puzzle' },
  'procedural-illustration': { label: 'Procedural illustration' },
  shepherding: { label: 'Shepherding heuristics' },
  'pitch-tracking': { label: 'Pitch tracking' },
  'sheepdog-trials': { label: 'Sheepdog trials' },
  'minimal-surfaces': { label: 'Minimal surfaces' },
  'mean-curvature-flow': { label: 'Mean curvature flow' },
  'thin-film-interference': { label: 'Thin-film interference' },
  'besselian-elements': { label: 'Besselian elements' },
  'lunar-limb-profile': { label: 'Lunar limb profile' },
  'stereographic-projection': { label: 'Stereographic projection' },
  'fm-synthesis': { label: 'FM synthesis' },
  'image-maps': { label: 'Image maps' },
};

/** Query a permission without ever prompting; null when the browser will not say. */
export async function queryPermission(name: 'microphone' | 'camera'): Promise<PermissionState | null> {
  try {
    if (!navigator.permissions?.query) return null;
    const status = await navigator.permissions.query({ name: name as PermissionName });
    return status.state;
  } catch {
    return null;
  }
}

/** The display label for any tag, cataloged or not. */
export function techniqueLabel(tag: string): string {
  return TECHNIQUES[normalizeTag(tag)]?.label ?? tag;
}

/** True when the register has a test for this tag. */
export function isTestable(tag: string): boolean {
  return typeof TECHNIQUES[normalizeTag(tag)]?.test === 'function';
}
