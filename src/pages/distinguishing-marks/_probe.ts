// Everything the passport prints, read from the browser without a single
// permission prompt. Nothing here is sent anywhere: the readings live in this
// tab and go when it closes. Each reading is wrapped so one that throws or
// hangs leaves the rest standing.

export interface Probe {
  engine: string;
  brand: string;
  major: string;
  fullVersion: string;
  os: string;
  osVersion: string;
  osCode: string;
  arch: string;
  mobile: boolean;
  screenW: number;
  screenH: number;
  availW: number;
  availH: number;
  dpr: number;
  depth: number;
  gamut: string;
  hdr: boolean;
  refreshHz: number | null;
  toolbar: number | null;
  cores: number | null;
  memory: number | null;
  touch: number;
  gpu: string | null;
  webgpu: string | null;
  timeZone: string;
  offset: string;
  locale: string;
  languages: string[];
  calendar: string;
  numbering: string;
  hourCycle: string;
  sampleDate: string;
  sampleNumber: string;
  keyboard: string | null;
  fonts: string[];
  fontCandidates: number;
  generics: Record<string, string | null>;
  voices: string[];
  canvasHash: string;
  canvasImage: string;
  audio: string | null;
  emoji: string;
  emojiImage: string;
  math: string;
  timer: string;
  prefs: { scheme: string; motion: string; contrast: string; forced: boolean; pointer: string; hover: boolean };
  battery: { level: number; charging: boolean } | null;
  connection: { type: string | null; downlink: number | null; rtt: number | null; saveData: boolean } | null;
  quota: number | null;
  permissions: Record<string, string>;
  devices: Record<string, number> | null;
  dnt: string | null;
  gpc: boolean | null;
  cookies: boolean;
  pdf: boolean | null;
  webdriver: boolean;
  brave: boolean;
}

interface UAData {
  brands: { brand: string; version: string }[];
  mobile: boolean;
  platform: string;
  getHighEntropyValues(hints: string[]): Promise<Record<string, unknown>>;
}

type Nav = Navigator & {
  userAgentData?: UAData;
  deviceMemory?: number;
  getBattery?: () => Promise<{ level: number; charging: boolean }>;
  connection?: { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean };
  keyboard?: { getLayoutMap(): Promise<Map<string, string>> };
  globalPrivacyControl?: boolean;
  brave?: unknown;
  gpu?: {
    requestAdapter(): Promise<{ info?: { vendor?: string; architecture?: string; description?: string } } | null>;
  };
};

const nav = navigator as Nav;

/** Resolve within `ms`, or give `fallback`. */
function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
}

function attempt<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// --- Identity -----------------------------------------------------------

async function identity(): Promise<
  Pick<Probe, 'engine' | 'brand' | 'major' | 'fullVersion' | 'os' | 'osVersion' | 'osCode' | 'arch' | 'mobile'>
> {
  const ua = navigator.userAgent;
  const data = nav.userAgentData;
  let engine = 'Unknown';
  let brand = 'Unknown';
  let major = '';
  let fullVersion = '';
  let os = 'Unknown';
  let osVersion = '';
  let arch = '';
  let mobile = /Mobi|Android|iPhone|iPad/.test(ua);

  if (data && Array.isArray(data.brands) && data.brands.length) {
    engine = data.brands.some((b) => b.brand === 'Chromium') ? 'Blink' : 'Unknown';
    // Skip the deliberately garbled "Not A Brand" entry browsers add to keep sniffers honest.
    const real = data.brands.filter((b) => !/not.?a.?brand/i.test(b.brand));
    const named = real.find((b) => b.brand !== 'Chromium') ?? real[0];
    if (named) {
      brand = named.brand;
      major = named.version;
    }
    mobile = data.mobile;
    os = data.platform || os;
    const hi = await within(
      data.getHighEntropyValues(['platformVersion', 'architecture', 'bitness', 'fullVersionList']),
      800,
      {} as Record<string, unknown>,
    );
    const list = hi.fullVersionList as { brand: string; version: string }[] | undefined;
    fullVersion = list?.find((b) => b.brand === brand)?.version ?? '';
    const pv = String(hi.platformVersion ?? '');
    if (os === 'Windows' && pv) {
      const m = parseInt(pv, 10);
      osVersion = m >= 13 ? '11' : m > 0 ? '10' : '';
    } else if (pv) {
      osVersion = pv
        .split('.')
        .slice(0, os === 'Android' ? 1 : 2)
        .join('.');
    }
    if (hi.architecture)
      arch = `${hi.architecture === 'x86' ? 'x86' : String(hi.architecture)}${hi.bitness ? ` ${String(hi.bitness)}-bit` : ''}`;
  }

  if (engine === 'Unknown') {
    const fx = ua.match(/Firefox\/(\d+)/);
    if (fx) {
      engine = 'Gecko';
      brand = 'Firefox';
      major = fx[1];
    } else if (/AppleWebKit/.test(ua)) {
      engine = 'WebKit';
      const m = ua.match(/(CriOS|FxiOS|EdgiOS|Version)\/(\d+)/);
      brand = m
        ? ({ CriOS: 'Chrome', FxiOS: 'Firefox', EdgiOS: 'Edge', Version: 'Safari' } as Record<string, string>)[m[1]]
        : 'Safari';
      major = m ? m[2] : '';
    }
  }
  if (!fullVersion) fullVersion = major;

  if (os === 'Unknown' || !data) {
    if (/iPhone|iPad|iPod/.test(ua)) {
      os = 'iOS';
      osVersion = (ua.match(/OS (\d+)[_.](\d+)/) ?? []).slice(1, 3).join('.');
    } else if (/Android (\d+)/.test(ua)) {
      os = 'Android';
      osVersion = (ua.match(/Android (\d+)/) ?? [])[1] ?? '';
    } else if (/Windows/.test(ua)) os = 'Windows';
    else if (/Mac OS X/.test(ua)) os = navigator.maxTouchPoints > 1 ? 'iPadOS' : 'macOS';
    else if (/CrOS/.test(ua)) os = 'ChromeOS';
    else if (/Linux/.test(ua)) os = 'Linux';
  }
  if (os === 'Chrome OS') os = 'ChromeOS';
  const codes: Record<string, string> = {
    Windows: 'WIN',
    macOS: 'MAC',
    Linux: 'LNX',
    Android: 'AND',
    iOS: 'IOS',
    iPadOS: 'IOS',
    ChromeOS: 'CRS',
  };
  return { engine, brand, major, fullVersion, os, osVersion, osCode: codes[os] ?? 'XXX', arch, mobile };
}

// --- Drawing ------------------------------------------------------------

/** The specimen every fingerprinting script draws in some form: text, emoji, overlapping colour. */
async function specimen(): Promise<{ hash: string; image: string }> {
  const c = document.createElement('canvas');
  c.width = 520;
  c.height = 96;
  const g = c.getContext('2d');
  if (!g) return { hash: '', image: '' };
  g.fillStyle = '#f6f1e4';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#e7a33e';
  g.fillRect(330, 8, 150, 44);
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#1f4f96';
  g.font = '26px Arial, sans-serif';
  g.fillText('Cwm fjordbank glyphs vext quiz \u{1F610}', 10, 40);
  g.fillStyle = 'rgba(168, 42, 62, 0.72)';
  g.font = 'italic 30px Georgia, serif';
  g.fillText('Sphinx of black quartz, judge my vow', 14, 82);
  g.globalCompositeOperation = 'multiply';
  for (const [x, col] of [
    [420, '#3fb0a6'],
    [452, '#d24fa0'],
    [484, '#e8c43c'],
  ] as const) {
    g.fillStyle = col;
    g.beginPath();
    g.arc(x, 62, 26, 0, Math.PI * 2);
    g.fill();
  }
  const image = c.toDataURL();
  return { hash: await sha256(image), image };
}

/** The system's neutral face, as its emoji font draws it. */
function emojiFace(): { image: string; font: string } {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d');
  if (!g) return { image: '', font: '' };
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '80px sans-serif';
  g.fillText('\u{1F610}', 48, 52);
  return { image: c.toDataURL(), font: '' };
}

// --- Fonts --------------------------------------------------------------

const CANDIDATES = [
  // Windows
  'Arial',
  'Arial Black',
  'Bahnschrift',
  'Calibri',
  'Cambria',
  'Candara',
  'Cascadia Code',
  'Comic Sans MS',
  'Consolas',
  'Constantia',
  'Corbel',
  'Courier New',
  'Ebrima',
  'Franklin Gothic Medium',
  'Gabriola',
  'Gadugi',
  'Georgia',
  'Impact',
  'Ink Free',
  'Javanese Text',
  'Leelawadee UI',
  'Lucida Console',
  'Lucida Sans Unicode',
  'Malgun Gothic',
  'Microsoft Himalaya',
  'Microsoft JhengHei',
  'Microsoft Sans Serif',
  'Microsoft YaHei',
  'Mongolian Baiti',
  'MS Gothic',
  'MV Boli',
  'Myanmar Text',
  'Nirmala UI',
  'Palatino Linotype',
  'Segoe Print',
  'Segoe Script',
  'Segoe UI',
  'Segoe UI Emoji',
  'Segoe UI Symbol',
  'Segoe UI Variable Display',
  'SimSun',
  'Sitka Text',
  'Sylfaen',
  'Tahoma',
  'Times New Roman',
  'Trebuchet MS',
  'Verdana',
  'Yu Gothic',
  'Aptos',
  // Office and other installs
  'Book Antiqua',
  'Bookman Old Style',
  'Century Gothic',
  'Garamond',
  'Gill Sans MT',
  'Goudy Old Style',
  'Lucida Bright',
  'Rockwell',
  'Tw Cen MT',
  'Perpetua',
  'Bodoni MT',
  'Brush Script MT',
  'Haettenschweiler',
  'Old English Text MT',
  'Stencil',
  'Algerian',
  'Jokerman',
  'Chiller',
  'Curlz MT',
  'Showcard Gothic',
  'Myriad Pro',
  'Minion Pro',
  // Apple
  'Helvetica',
  'Helvetica Neue',
  'Avenir',
  'Avenir Next',
  'Futura',
  'Gill Sans',
  'Optima',
  'Didot',
  'Baskerville',
  'Hoefler Text',
  'American Typewriter',
  'Apple Chancery',
  'Chalkboard',
  'Chalkduster',
  'Copperplate',
  'Herculanum',
  'Marker Felt',
  'Menlo',
  'Monaco',
  'Papyrus',
  'Phosphate',
  'Skia',
  'Snell Roundhand',
  'Zapfino',
  'Charter',
  'Iowan Old Style',
  'Big Caslon',
  'Bradley Hand',
  'Noteworthy',
  'Luminari',
  'Trattatello',
  // Linux and Android
  'DejaVu Sans',
  'DejaVu Serif',
  'DejaVu Sans Mono',
  'Liberation Sans',
  'Liberation Serif',
  'Liberation Mono',
  'Ubuntu',
  'Ubuntu Mono',
  'Cantarell',
  'Noto Sans',
  'Noto Serif',
  'Noto Color Emoji',
  'Droid Sans',
  'FreeSans',
  'FreeSerif',
  'Nimbus Sans',
  'Roboto',
  'Fira Sans',
  'Source Code Pro',
  'URW Chancery L',
  'Comic Neue',
];

const PROBE_TEXT = 'mmmmmmmmmmlliI10WQ@#&gyÅ';

function measureFonts(): { found: string[]; generics: Record<string, string | null> } {
  const g = document.createElement('canvas').getContext('2d');
  if (!g) return { found: [], generics: {} };
  const width = (font: string) => {
    g.font = `64px ${font}`;
    return g.measureText(PROBE_TEXT).width;
  };
  const bases = ['monospace', 'sans-serif', 'serif'];
  const baseW = bases.map((b) => width(b));
  const found = CANDIDATES.filter((f) => bases.some((b, i) => Math.abs(width(`"${f}", ${b}`) - baseW[i]) > 0.005));
  // Which installed face does each generic family resolve to? Match its widths at two sizes, trying the
  // usual defaults first: some faces (Mongolian Baiti, Ebrima) borrow their Latin letters from them.
  const usual = [
    'Times New Roman',
    'Times',
    'Georgia',
    'Arial',
    'Helvetica',
    'Segoe UI',
    'Consolas',
    'Courier New',
    'Menlo',
    'Monaco',
    'Comic Sans MS',
    'Apple Chancery',
    'Impact',
    'Papyrus',
    'DejaVu Sans',
    'DejaVu Serif',
    'DejaVu Sans Mono',
    'Liberation Sans',
    'Liberation Serif',
    'Liberation Mono',
    'Noto Sans',
    'Noto Serif',
    'Roboto',
  ];
  const ordered = [...usual.filter((f) => found.includes(f)), ...found.filter((f) => !usual.includes(f))];
  const generics: Record<string, string | null> = {};
  for (const generic of ['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui']) {
    const w = width(generic);
    const alt = (() => {
      g.font = `31px ${generic}`;
      return g.measureText('Quixotic jab 2025').width;
    })();
    const match = ordered.find((f) => {
      if (Math.abs(width(`"${f}", monospace`) - w) > 0.005) return false;
      g.font = `31px "${f}", monospace`;
      return Math.abs(g.measureText('Quixotic jab 2025').width - alt) <= 0.005;
    });
    generics[generic] = match ?? null;
  }
  return { found, generics };
}

// --- Sound, graphics, and the rest ---------------------------------------

/** A tone through a compressor, rendered offline and never played. */
async function audioPrint(): Promise<string | null> {
  if (typeof OfflineAudioContext !== 'function') return null;
  try {
    const ctx = new OfflineAudioContext(1, 5000, 44100);
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 10000;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -50;
    comp.knee.value = 40;
    comp.ratio.value = 12;
    comp.attack.value = 0;
    comp.release.value = 0.25;
    osc.connect(comp);
    comp.connect(ctx.destination);
    osc.start(0);
    const buf = await within(ctx.startRendering(), 1500, null);
    if (!buf) return null;
    const d = buf.getChannelData(0);
    let s = 0;
    for (let i = 4500; i < 5000; i++) s += Math.abs(d[i]);
    return s.toString();
  } catch {
    return null;
  }
}

function gpuName(): string | null {
  return attempt(() => {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl') ?? c.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  }, null);
}

async function webgpuName(): Promise<string | null> {
  if (!nav.gpu) return null;
  const adapter = await within(nav.gpu.requestAdapter(), 1500, null);
  const info = adapter?.info;
  if (!info) return null;
  const parts = [info.vendor, info.architecture, info.description].filter((p): p is string => !!p);
  return parts.length ? parts.join(' · ') : null;
}

function refreshRate(): Promise<number | null> {
  return new Promise((resolve) => {
    const times: number[] = [];
    const step = (t: number) => {
      times.push(t);
      if (times.length < 24) requestAnimationFrame(step);
      else {
        const d = times
          .slice(1)
          .map((v, i) => v - times[i])
          .sort((a, b) => a - b);
        const mid = d[Math.floor(d.length / 2)];
        resolve(mid > 0 ? Math.round(1000 / mid) : null);
      }
    };
    requestAnimationFrame(step);
    setTimeout(() => resolve(null), 1500);
  });
}

async function keyboardLayout(): Promise<string | null> {
  if (!nav.keyboard?.getLayoutMap) return null;
  const map = await within(nav.keyboard.getLayoutMap(), 800, null);
  if (!map || !map.size) return null;
  const k = (code: string) => map.get(code) ?? '';
  const row = ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY'].map(k).join('').toUpperCase();
  const known: Record<string, string> = {
    QWERTY: 'QWERTY',
    QWERTZ: 'QWERTZ',
    AZERTY: 'AZERTY',
    "'<>PYF": 'Dvorak',
    ',.PYF': 'Dvorak',
    QWFPGJ: 'Colemak',
  };
  return known[row] ? `${known[row]} (${row})` : row || null;
}

function voices(): Promise<string[]> {
  if (!('speechSynthesis' in window)) return Promise.resolve([]);
  const read = () => speechSynthesis.getVoices().map((v) => v.name);
  const now = read();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => resolve(read());
    speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 1200);
  });
}

function timerStep(): string {
  let min = Infinity;
  let last = performance.now();
  for (let i = 0; i < 20000 && min > 0.0001; i++) {
    const t = performance.now();
    const d = t - last;
    if (d > 0 && d < min) min = d;
    last = t;
  }
  if (!Number.isFinite(min)) return 'unknown';
  return min >= 1 ? `${min.toFixed(0)} ms` : min >= 0.1 ? `${min.toFixed(1)} ms` : `${Math.round(min * 1000)} µs`;
}

const mq = (q: string) => matchMedia(q).matches;

async function permissionStates(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!navigator.permissions?.query) return out;
  for (const name of ['geolocation', 'notifications', 'camera', 'microphone']) {
    try {
      out[name] = (await navigator.permissions.query({ name: name as PermissionName })).state;
    } catch {
      // Some browsers won't say for some names.
    }
  }
  return out;
}

async function deviceCounts(): Promise<Record<string, number> | null> {
  if (!navigator.mediaDevices?.enumerateDevices) return null;
  const list = await within(navigator.mediaDevices.enumerateDevices(), 800, null);
  if (!list) return null;
  const out: Record<string, number> = { audioinput: 0, videoinput: 0, audiooutput: 0 };
  for (const d of list) out[d.kind] = (out[d.kind] ?? 0) + 1;
  return out;
}

function utcOffset(): string {
  const m = -new Date().getTimezoneOffset();
  const sign = m >= 0 ? '+' : '−';
  const a = Math.abs(m);
  return `UTC${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

/** Read everything. Slow readings run side by side. */
export async function probe(): Promise<Probe> {
  const [id, spec, audio, webgpu, refreshHz, keyboard, voiceList, permissions, devices, battery, quota] =
    await Promise.all([
      identity(),
      specimen(),
      audioPrint(),
      webgpuName(),
      refreshRate(),
      keyboardLayout(),
      voices(),
      permissionStates(),
      deviceCounts(),
      nav.getBattery
        ? within(
            nav.getBattery().then((b) => ({ level: b.level, charging: b.charging })),
            800,
            null,
          )
        : Promise.resolve(null),
      navigator.storage?.estimate
        ? within(
            navigator.storage.estimate().then((e) => e.quota ?? null),
            800,
            null,
          )
        : Promise.resolve(null),
    ]);
  const { found, generics } = measureFonts();
  const face = emojiFace();
  const dtf = Intl.DateTimeFormat().resolvedOptions();
  const hc = attempt(
    () => new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle ?? '',
    '',
  );
  const conn = nav.connection;
  const gamut = mq('(color-gamut: rec2020)') ? 'Rec. 2020' : mq('(color-gamut: p3)') ? 'Display P3' : 'sRGB';
  const emojiFont =
    id.os === 'Windows'
      ? 'Segoe UI Emoji'
      : id.os === 'macOS' || id.os === 'iOS' || id.os === 'iPadOS'
        ? 'Apple Color Emoji'
        : id.os === 'Android' || id.os === 'Linux' || id.os === 'ChromeOS'
          ? 'Noto Color Emoji'
          : 'your system';

  return {
    ...id,
    screenW: screen.width,
    screenH: screen.height,
    availW: screen.availWidth,
    availH: screen.availHeight,
    dpr: devicePixelRatio,
    depth: screen.colorDepth,
    gamut,
    hdr: mq('(dynamic-range: high)'),
    refreshHz,
    toolbar: outerHeight > 0 ? Math.max(0, outerHeight - innerHeight) : null,
    cores: navigator.hardwareConcurrency || null,
    memory: nav.deviceMemory ?? null,
    touch: navigator.maxTouchPoints || 0,
    gpu: gpuName(),
    webgpu,
    timeZone: dtf.timeZone,
    offset: utcOffset(),
    locale: dtf.locale,
    languages: [...(navigator.languages ?? [navigator.language])],
    calendar: dtf.calendar,
    numbering: dtf.numberingSystem,
    hourCycle: hc,
    sampleDate: new Date().toLocaleDateString(undefined, { dateStyle: 'full' }),
    sampleNumber: (1234567.891).toLocaleString(),
    keyboard,
    fonts: found,
    fontCandidates: CANDIDATES.length,
    generics,
    voices: voiceList,
    canvasHash: spec.hash,
    canvasImage: spec.image,
    audio,
    emoji: emojiFont,
    emojiImage: face.image,
    math: String(Math.tan(-1e300)),
    timer: timerStep(),
    prefs: {
      scheme: mq('(prefers-color-scheme: dark)') ? 'dark' : 'light',
      motion: mq('(prefers-reduced-motion: reduce)') ? 'reduced' : 'full',
      contrast: mq('(prefers-contrast: more)') ? 'more' : mq('(prefers-contrast: less)') ? 'less' : 'normal',
      forced: mq('(forced-colors: active)'),
      pointer: mq('(pointer: coarse)') ? 'coarse (touch)' : mq('(pointer: fine)') ? 'fine (mouse or pen)' : 'none',
      hover: mq('(hover: hover)'),
    },
    battery,
    connection: conn
      ? {
          type: conn.effectiveType ?? null,
          downlink: conn.downlink ?? null,
          rtt: conn.rtt ?? null,
          saveData: !!conn.saveData,
        }
      : null,
    quota,
    permissions,
    devices,
    dnt: navigator.doNotTrack ?? null,
    gpc: typeof nav.globalPrivacyControl === 'boolean' ? nav.globalPrivacyControl : null,
    cookies: navigator.cookieEnabled,
    pdf: typeof navigator.pdfViewerEnabled === 'boolean' ? navigator.pdfViewerEnabled : null,
    webdriver: !!navigator.webdriver,
    brave: !!nav.brave,
  };
}

/** The readings that make the passport number: the ones that hold still across windows, zoom, and days. */
export const HASHED = [
  'engine',
  'brand',
  'major',
  'os',
  'osVersion',
  'arch',
  'cores',
  'memory',
  'touch',
  'gpu',
  'timeZone',
  'languages',
  'depth',
  'canvasHash',
  'audio',
  'fonts',
  'keyboard',
  'math',
] as const;

export async function fingerprint(p: Probe): Promise<string> {
  const parts = HASHED.map((k) => `${k}=${JSON.stringify(p[k])}`);
  return sha256(parts.join('\n'));
}
