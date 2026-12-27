export type ThemeBase = 'dark' | 'light';
export type ThemeMode = 'system' | 'dark' | 'light';

export type ThemeId =
  | 'dark-magic'
  | 'dark-magic-light'
  | 'dark-magic-grimoire'
  | 'dark-magic-moonmilk'
  | 'dark-magic-night'
  | 'dark-magic-nord'
  | 'dark-magic-dracula'
  | 'dark-magic-tokyo'
  | 'dark-magic-kraken'
  | 'dark-magic-phosphor'
  | 'dark-magic-oled';

export interface ThemeTokens {
  /** HSL triplet strings (e.g. "240 21.1% 7.5%") for CSS variables */
  hsl: {
    background: string;
    surface: string;
    surfaceRaised: string;
    surfaceOverlay: string;
    border: string;
    borderSubtle: string;
    foreground: string;
    mutedForeground: string;
    faintForeground: string;
    primary: string;
    primaryForeground: string;
    success: string;
    warning: string;
    danger: string;
    info: string;
    diffAddBg: string;
    diffDelBg: string;
    overlay: string;
  };
  /** Hex/rgba colors for React Native, SVG, and Canvas */
  colors: {
    background: string;
    surface: string;
    surfaceRaised: string;
    surfaceOverlay: string;
    border: string;
    borderSubtle: string;
    foreground: string;
    mutedForeground: string;
    faintForeground: string;
    primary: string;
    primaryForeground: string;
    success: string;
    warning: string;
    danger: string;
    info: string;
    graphLanes: readonly string[];
  };
}

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  base: ThemeBase;
  swatch: {
    bg: string;
    fg: string;
    dots: [string, string, string];
  };
  tokens: ThemeTokens;
}

const DARK_GRAPH_LANES = [
  '#6cc5f5', // cyan
  '#b2ee9d', // phosphor green
  '#d2a3f8', // lavender purple
  '#da6797', // rose pink
  '#c7c46b', // warm amber
  '#7dd3fc', // sky
] as const;

const LIGHT_GRAPH_LANES = [
  '#0284c7', // deep cyan
  '#16a34a', // forest green
  '#7c3aed', // vivid violet
  '#db2777', // magenta rose
  '#d97706', // amber
  '#2563eb', // sapphire
] as const;

export const THEMES: readonly ThemeDefinition[] = [
  {
    id: 'dark-magic',
    label: 'Dark Magic',
    base: 'dark',
    swatch: { bg: '#0f0f17', fg: '#bbccee', dots: ['#cfa3f5', '#6bc7f5', '#db6797'] },
    tokens: {
      hsl: {
        background: '240 21.1% 7.5%',
        surface: '240 22.4% 9.6%',
        surfaceRaised: '240 21.3% 12%',
        surfaceOverlay: '240 20.5% 15.3%',
        border: '240 20.8% 19.8%',
        borderSubtle: '240 21.1% 13.9%',
        foreground: '220 60% 83.3%',
        mutedForeground: '221.7 20.9% 56.9%',
        faintForeground: '240 18.5% 47.8%',
        primary: '200 87.3% 69%',
        primaryForeground: '240 21.1% 7.5%',
        success: '103.9 73.2% 78%',
        warning: '58.7 44.8% 60.2%',
        danger: '335.2 61.7% 63.1%',
        info: '200 87.3% 69%',
        diffAddBg: '103.9 73.2% 78%',
        diffDelBg: '335.2 61.7% 63.1%',
        overlay: '240 21% 4%',
      },
      colors: {
        background: '#0f0f17',
        surface: '#13131e',
        surfaceRaised: '#181825',
        surfaceOverlay: '#1f1f2f',
        border: '#28283d',
        borderSubtle: '#1c1c2b',
        foreground: '#bbccee',
        mutedForeground: '#7b88a8',
        faintForeground: '#636391',
        primary: '#6cc5f5',
        primaryForeground: '#0f0f17',
        success: '#b2ee9d',
        warning: '#c7c46b',
        danger: '#da6797',
        info: '#6cc5f5',
        graphLanes: DARK_GRAPH_LANES,
      },
    },
  },
  {
    id: 'dark-magic-light',
    label: 'Light',
    base: 'light',
    swatch: { bg: '#eaeaff', fg: '#3e3f54', dots: ['#1b27db', '#9900ff', '#ff00fb'] },
    tokens: {
      hsl: {
        background: '240 100% 95.9%',
        surface: '240 100% 98%',
        surfaceRaised: '0 0% 100%',
        surfaceOverlay: '0 0% 100%',
        border: '240 100% 88.8%',
        borderSubtle: '238.2 94.4% 92.9%',
        foreground: '237.3 15.1% 28.6%',
        mutedForeground: '236 12.9% 45.5%',
        faintForeground: '236.2 17.2% 57.5%',
        primary: '266 85% 52%',
        primaryForeground: '0 0% 100%',
        success: '142 71% 35%',
        warning: '32 90% 42%',
        danger: '340 78% 48%',
        info: '217 91% 50%',
        diffAddBg: '142 60% 40%',
        diffDelBg: '340 75% 50%',
        overlay: '239 30% 28%',
      },
      colors: {
        background: '#eaeaff',
        surface: '#f5f5ff',
        surfaceRaised: '#ffffff',
        surfaceOverlay: '#ffffff',
        border: '#c6c6ff',
        borderSubtle: '#ddddfe',
        foreground: '#3e3f54',
        mutedForeground: '#656783',
        faintForeground: '#8082a5',
        primary: '#781ce8',
        primaryForeground: '#ffffff',
        success: '#1a9848',
        warning: '#cc740a',
        danger: '#da1b5b',
        info: '#0c68f2',
        graphLanes: LIGHT_GRAPH_LANES,
      },
    },
  },
  {
    id: 'dark-magic-grimoire',
    label: 'Grimoire',
    base: 'light',
    swatch: { bg: '#f3ead7', fg: '#2c2416', dots: ['#c4a35a', '#8c3a4a', '#3d4a86'] },
    tokens: {
      hsl: {
        background: '40.7 53.8% 89.8%',
        surface: '40 54.5% 95.7%',
        surfaceRaised: '42.9 100% 98.6%',
        surfaceOverlay: '42.9 100% 98.6%',
        border: '38.2 41.5% 79.2%',
        borderSubtle: '38.7 49.2% 87.6%',
        foreground: '38.2 33.3% 12.9%',
        mutedForeground: '35.7 20.4% 35.5%',
        faintForeground: '36 18.7% 49%',
        primary: '229.3 37.4% 38.2%',
        primaryForeground: '42.9 100% 98.6%',
        success: '145.4 38.6% 30%',
        warning: '28 73% 38%',
        danger: '348.3 41.4% 38.8%',
        info: '229.3 37.4% 38.2%',
        diffAddBg: '145.4 38.6% 30%',
        diffDelBg: '348.3 41.4% 38.8%',
        overlay: '38 25% 22%',
      },
      colors: {
        background: '#f3ead7',
        surface: '#faf6ee',
        surfaceRaised: '#fffdf8',
        surfaceOverlay: '#fffdf8',
        border: '#dfd0b4',
        borderSubtle: '#ede3cf',
        foreground: '#2c2416',
        mutedForeground: '#6d5c48',
        faintForeground: '#947f66',
        primary: '#3d4a86',
        primaryForeground: '#fffdf8',
        success: '#2f6a47',
        warning: '#a8591a',
        danger: '#8c3a4a',
        info: '#3d4a86',
        graphLanes: LIGHT_GRAPH_LANES,
      },
    },
  },
  {
    id: 'dark-magic-moonmilk',
    label: 'Moonmilk',
    base: 'light',
    swatch: { bg: '#e7e8f1', fg: '#262833', dots: ['#8b7ec8', '#3d9a90', '#c48bb0'] },
    tokens: {
      hsl: {
        background: '234 26.3% 92.5%',
        surface: '231.4 41.2% 96.7%',
        surfaceRaised: '0 0% 100%',
        surfaceOverlay: '0 0% 100%',
        border: '233.3 23.7% 85.1%',
        borderSubtle: '231.4 29.2% 90.6%',
        foreground: '230.8 14.6% 17.5%',
        mutedForeground: '230 11.5% 40.8%',
        faintForeground: '230.4 13.2% 54.9%',
        primary: '253.8 40% 48%',
        primaryForeground: '0 0% 100%',
        success: '171.5 55.7% 27.5%',
        warning: '39.5 60% 36%',
        danger: '333 45% 44%',
        info: '209.7 49.2% 36.3%',
        diffAddBg: '171.5 55.7% 27.5%',
        diffDelBg: '333 45% 44%',
        overlay: '232 18% 28%',
      },
      colors: {
        background: '#e7e8f1',
        surface: '#f3f4fa',
        surfaceRaised: '#ffffff',
        surfaceOverlay: '#ffffff',
        border: '#d0d3e2',
        borderSubtle: '#e1e3ef',
        foreground: '#262833',
        mutedForeground: '#5c6075',
        faintForeground: '#7d829b',
        primary: '#6749ad',
        primaryForeground: '#ffffff',
        success: '#1f6d62',
        warning: '#936725',
        danger: '#a33e6c',
        info: '#2f5f8a',
        graphLanes: LIGHT_GRAPH_LANES,
      },
    },
  },
  {
    id: 'dark-magic-night',
    label: 'Night',
    base: 'dark',
    swatch: { bg: '#111111', fg: '#cccccc', dots: ['#66eeaa', '#6bc7f5', '#cfa3f5'] },
    tokens: {
      hsl: {
        background: '0 0% 6.7%',
        surface: '0 0% 10.2%',
        surfaceRaised: '0 0% 11.4%',
        surfaceOverlay: '0 0% 13.3%',
        border: '0 0% 20%',
        borderSubtle: '0 0% 13.3%',
        foreground: '0 0% 80%',
        mutedForeground: '0 0% 66.7%',
        faintForeground: '0 0% 41.5%',
        primary: '200 87.3% 69%',
        primaryForeground: '0 0% 6.7%',
        success: '103.9 73.2% 78%',
        warning: '58.7 44.8% 60.2%',
        danger: '335.2 61.7% 63.1%',
        info: '200 87.3% 69%',
        diffAddBg: '103.9 73.2% 78%',
        diffDelBg: '335.2 61.7% 63.1%',
        overlay: '0 0% 3%',
      },
      colors: {
        background: '#111111',
        surface: '#1a1a1a',
        surfaceRaised: '#1d1d1d',
        surfaceOverlay: '#222222',
        border: '#333333',
        borderSubtle: '#222222',
        foreground: '#cccccc',
        mutedForeground: '#aaaaaa',
        faintForeground: '#6a6a6a',
        primary: '#6cc5f5',
        primaryForeground: '#111111',
        success: '#b2ee9d',
        warning: '#c7c46b',
        danger: '#da6797',
        info: '#6cc5f5',
        graphLanes: DARK_GRAPH_LANES,
      },
    },
  },
  {
    id: 'dark-magic-nord',
    label: 'Nord',
    base: 'dark',
    swatch: { bg: '#2e3440', fg: '#d8dee9', dots: ['#88c0d0', '#b48ead', '#ebcb8b'] },
    tokens: {
      hsl: {
        background: '220 16.4% 21.6%',
        surface: '220 16.5% 24.9%',
        surfaceRaised: '220.8 16.8% 29.2%',
        surfaceOverlay: '218.6 16.5% 33.3%',
        border: '220 16.5% 35.7%',
        borderSubtle: '221.7 16.3% 27.6%',
        foreground: '218.8 27.9% 88%',
        mutedForeground: '215.7 21.1% 72.7%',
        faintForeground: '162.2 12.7% 54.8%',
        primary: '193.3 43.4% 67.5%',
        primaryForeground: '220 16.4% 21.6%',
        success: '92.2 28.1% 65.1%',
        warning: '40 70.6% 73.3%',
        danger: '354.3 42.3% 56.5%',
        info: '213.1 32% 52.2%',
        diffAddBg: '92.2 28.1% 65.1%',
        diffDelBg: '354.3 42.3% 56.5%',
        overlay: '220 16% 12%',
      },
      colors: {
        background: '#2e3440',
        surface: '#353c4a',
        surfaceRaised: '#3e4757',
        surfaceOverlay: '#465062',
        border: '#4c566a',
        borderSubtle: '#3b4252',
        foreground: '#d8dee9',
        mutedForeground: '#aab5c8',
        faintForeground: '#7d9991',
        primary: '#88c0d0',
        primaryForeground: '#2e3440',
        success: '#a3be8c',
        warning: '#ebcb8b',
        danger: '#bf616a',
        info: '#5e81ac',
        graphLanes: ['#88c0d0', '#a3be8c', '#b48ead', '#bf616a', '#ebcb8b', '#81a1c1'],
      },
    },
  },
  {
    id: 'dark-magic-dracula',
    label: 'Dracula',
    base: 'dark',
    swatch: { bg: '#282a36', fg: '#cce3f5', dots: ['#ff80b8', '#81fff4', '#ffff81'] },
    tokens: {
      hsl: {
        background: '231.4 14.9% 18.4%',
        surface: '234.5 14.3% 15.1%',
        surfaceRaised: '230.5 16.2% 22.9%',
        surfaceOverlay: '232.2 15.9% 28.4%',
        border: '231.8 13.9% 31%',
        borderSubtle: '230 14.8% 23.9%',
        foreground: '206.3 67.2% 88%',
        mutedForeground: '214.1 19.6% 63.9%',
        faintForeground: '0 0% 50%',
        primary: '261.8 100% 75.7%',
        primaryForeground: '234.5 14.3% 15.1%',
        success: '119.5 100% 75.7%',
        warning: '60 100% 75.3%',
        danger: '333.5 100% 75.1%',
        info: '174.8 100% 75.3%',
        diffAddBg: '119.5 100% 75.7%',
        diffDelBg: '333.5 100% 75.1%',
        overlay: '232 15% 10%',
      },
      colors: {
        background: '#282a36',
        surface: '#21222c',
        surfaceRaised: '#313444',
        surfaceOverlay: '#3d4154',
        border: '#44475a',
        borderSubtle: '#343746',
        foreground: '#cce3f5',
        mutedForeground: '#91a0b5',
        faintForeground: '#808080',
        primary: '#b283ff',
        primaryForeground: '#21222c',
        success: '#83ff81',
        warning: '#ffff81',
        danger: '#ff80b8',
        info: '#81fff4',
        graphLanes: ['#81fff4', '#83ff81', '#b283ff', '#ff80b8', '#ffff81', '#8be9fd'],
      },
    },
  },
  {
    id: 'dark-magic-tokyo',
    label: 'Tokyo',
    base: 'dark',
    swatch: { bg: '#16161e', fg: '#c0caf5', dots: ['#00bad9', '#bb9af7', '#f7768e'] },
    tokens: {
      hsl: {
        background: '240 15.4% 10.2%',
        surface: '235 18.8% 12.5%',
        surfaceRaised: '236.5 20.5% 16.3%',
        surfaceOverlay: '237.1 20.4% 20.2%',
        border: '232 24.2% 24.3%',
        borderSubtle: '236.3 20% 15.7%',
        foreground: '228.7 72.6% 85.7%',
        mutedForeground: '232.7 13.9% 58.5%',
        faintForeground: '234.7 21% 50.8%',
        primary: '261.3 85.3% 78.6%',
        primaryForeground: '240 15.4% 10.2%',
        success: '86.9 50.7% 59.4%',
        warning: '22.5 100% 69.6%',
        danger: '348.8 89% 71.6%',
        info: '188.6 100% 42.5%',
        diffAddBg: '86.9 50.7% 59.4%',
        diffDelBg: '348.8 89% 71.6%',
        overlay: '240 15% 5%',
      },
      colors: {
        background: '#16161e',
        surface: '#1a1b26',
        surfaceRaised: '#212332',
        surfaceOverlay: '#292c3e',
        border: '#2f354d',
        borderSubtle: '#202230',
        foreground: '#c0caf5',
        mutedForeground: '#868ca5',
        faintForeground: '#666d9e',
        primary: '#bb9af7',
        primaryForeground: '#16161e',
        success: '#9ece6a',
        warning: '#ff9e64',
        danger: '#f7768e',
        info: '#00bad9',
        graphLanes: ['#00bad9', '#9ece6a', '#bb9af7', '#f7768e', '#ff9e64', '#7aa2f7'],
      },
    },
  },
  {
    id: 'dark-magic-kraken',
    label: 'Kraken',
    base: 'dark',
    swatch: { bg: '#0d1018', fg: '#d7dee6', dots: ['#8eae6a', '#7ec3e0', '#e0a070'] },
    tokens: {
      hsl: {
        background: '223.6 29.7% 7.3%',
        surface: '220 25% 9.4%',
        surfaceRaised: '220 17.6% 13.3%',
        surfaceOverlay: '218.6 15.6% 17.6%',
        border: '220 13.4% 26.3%',
        borderSubtle: '220 15% 15.7%',
        foreground: '212 23.1% 87.3%',
        mutedForeground: '213.3 13.2% 59.8%',
        faintForeground: '212.5 11.5% 43.3%',
        primary: '197.8 61.2% 68.6%',
        primaryForeground: '223.6 29.7% 7.3%',
        success: '116.1 85.3% 68%',
        warning: '25.7 64.4% 65.9%',
        danger: '5.9 100% 63.9%',
        info: '202.5 72.7% 78.4%',
        diffAddBg: '116.1 85.3% 68%',
        diffDelBg: '5.9 100% 63.9%',
        overlay: '224 30% 3%',
      },
      colors: {
        background: '#0d1018',
        surface: '#12161e',
        surfaceRaised: '#1c2028',
        surfaceOverlay: '#262b34',
        border: '#3a414c',
        borderSubtle: '#22262e',
        foreground: '#d7dee6',
        mutedForeground: '#8b96a6',
        faintForeground: '#626d7b',
        primary: '#7ec3e0',
        primaryForeground: '#0d1018',
        success: '#6bf464',
        warning: '#e0a070',
        danger: '#ff5947',
        info: '#a0d8f0',
        graphLanes: ['#7ec3e0', '#6bf464', '#a0d8f0', '#ff5947', '#e0a070', '#8eae6a'],
      },
    },
  },
  {
    id: 'dark-magic-phosphor',
    label: 'Phosphor',
    base: 'dark',
    swatch: { bg: '#0c0a06', fg: '#f0c85a', dots: ['#ffcc33', '#e89830', '#d6e090'] },
    tokens: {
      hsl: {
        background: '40 33.3% 3.5%',
        surface: '42 33.3% 5.9%',
        surfaceRaised: '40 27.3% 8.6%',
        surfaceOverlay: '42.9 25.9% 10.6%',
        border: '41.4 31.2% 18.2%',
        borderSubtle: '39 35.7% 11%',
        foreground: '44 83.3% 64.7%',
        mutedForeground: '40.2 47.3% 56.1%',
        faintForeground: '40.6 39.2% 34.5%',
        primary: '45 100% 60%',
        primaryForeground: '40 33.3% 3.5%',
        success: '67.5 56.3% 72.2%',
        warning: '38.7 100% 56.3%',
        danger: '18 90% 60%',
        info: '43.2 100% 78.2%',
        diffAddBg: '67.5 56.3% 72.2%',
        diffDelBg: '18 90% 60%',
        overlay: '40 33% 2%',
      },
      colors: {
        background: '#0c0a06',
        surface: '#14110a',
        surfaceRaised: '#1c1810',
        surfaceOverlay: '#221d14',
        border: '#3d3220',
        borderSubtle: '#261f12',
        foreground: '#f0c85a',
        mutedForeground: '#c59e5a',
        faintForeground: '#7b6235',
        primary: '#ffcc33',
        primaryForeground: '#0c0a06',
        success: '#d6e090',
        warning: '#ffa620',
        danger: '#f56b3d',
        info: '#ffe390',
        graphLanes: ['#ffcc33', '#d6e090', '#ffe390', '#f56b3d', '#ffa620', '#e89830'],
      },
    },
  },
  {
    id: 'dark-magic-oled',
    label: 'OLED',
    base: 'dark',
    swatch: { bg: '#000000', fg: '#bbccee', dots: ['#cfa3f5', '#6bc7f5', '#db6797'] },
    tokens: {
      hsl: {
        background: '0 0% 0%',
        surface: '0 0% 3.5%',
        surfaceRaised: '0 0% 4%',
        surfaceOverlay: '0 0% 4.5%',
        border: '0 0% 14.9%',
        borderSubtle: '0 0% 9%',
        foreground: '220 60% 83.3%',
        mutedForeground: '221.7 20.9% 56.9%',
        faintForeground: '240 18.5% 44.3%',
        primary: '200 87.3% 69%',
        primaryForeground: '0 0% 0%',
        success: '103.9 73.2% 78%',
        warning: '58.7 44.8% 60.2%',
        danger: '335.2 61.7% 63.1%',
        info: '200 87.3% 69%',
        diffAddBg: '103.9 73.2% 78%',
        diffDelBg: '335.2 61.7% 63.1%',
        overlay: '0 0% 0%',
      },
      colors: {
        background: '#000000',
        surface: '#090909',
        surfaceRaised: '#0a0a0a',
        surfaceOverlay: '#0c0c0c',
        border: '#262626',
        borderSubtle: '#171717',
        foreground: '#bbccee',
        mutedForeground: '#7b88a8',
        faintForeground: '#5c5c86',
        primary: '#6cc5f5',
        primaryForeground: '#000000',
        success: '#b2ee9d',
        warning: '#c7c46b',
        danger: '#da6797',
        info: '#6cc5f5',
        graphLanes: DARK_GRAPH_LANES,
      },
    },
  },
] as const;

export const DEFAULT_DARK_THEME: ThemeId = 'dark-magic';
export const DEFAULT_LIGHT_THEME: ThemeId = 'dark-magic-light';

export function getTheme(id?: string): ThemeDefinition {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

export function getThemesByBase(base: ThemeBase): ThemeDefinition[] {
  return THEMES.filter((t) => t.base === base);
}

export function resolveThemeId(opts: {
  mode?: ThemeMode;
  darkTheme?: ThemeId;
  lightTheme?: ThemeId;
  systemIsDark: boolean;
}): ThemeId {
  const mode = opts.mode ?? 'system';
  const useDark = mode === 'dark' || (mode === 'system' && opts.systemIsDark);
  if (useDark) {
    const candidate = getTheme(opts.darkTheme ?? DEFAULT_DARK_THEME);
    return candidate.base === 'dark' ? candidate.id : DEFAULT_DARK_THEME;
  }
  const candidate = getTheme(opts.lightTheme ?? DEFAULT_LIGHT_THEME);
  return candidate.base === 'light' ? candidate.id : DEFAULT_LIGHT_THEME;
}
