import {
  alpha,
  type CSSVariablesResolver,
  createTheme,
  defaultVariantColorsResolver,
  parseThemeColor,
} from '@mantine/core';

// Blueprint's palette: slate grays, intent colours at 8/7/6/4/2 = intent1..5 (the rest interpolated).
export const theme = createTheme({
  cursorType: 'pointer',
  // dark text on light fills
  autoContrast: true,
  primaryShade: { light: 6, dark: 6 },
  colors: {
    dark: [
      '#f6f7f9',
      '#d3d8de',
      '#abb3bf',
      '#8f99a8',
      '#5f6b7c',
      '#4a5361',
      '#404854',
      '#383e47',
      '#2f343c',
      '#1c2127',
    ],
    gray: [
      '#f6f7f9',
      '#edeff2',
      '#e5e8eb',
      '#dce0e5',
      '#d3d8de',
      '#8f99a8',
      '#5f6b7c',
      '#404854',
      '#2f343c',
      '#1c2127',
    ],
    blue: [
      '#e8f1ff',
      '#c4ddff',
      '#8abbff',
      '#6ba6f8',
      '#4c90f0',
      '#3c81e1',
      '#2d72d2',
      '#215db0',
      '#184a90',
      '#113465',
    ],
    red: [
      '#feebeb',
      '#fcccce',
      '#fa999c',
      '#f08285',
      '#e76a6e',
      '#da565a',
      '#cd4246',
      '#ac2f33',
      '#8e292c',
      '#631d1f',
    ],
    green: [
      '#e3f4eb',
      '#b8e4cd',
      '#72ca9b',
      '#52b781',
      '#32a467',
      '#2a945c',
      '#238551',
      '#1c6e42',
      '#165a36',
      '#0f3f26',
    ],
    orange: [
      '#fef0df',
      '#fdd9b0',
      '#fbb360',
      '#f4a64e',
      '#ec9a3c',
      '#da882a',
      '#c87619',
      '#935610',
      '#77450d',
      '#533009',
    ],
  },
  variantColorResolver: (input) => {
    const colors = defaultVariantColorsResolver(input);
    const parsed = parseThemeColor({
      color: input.color ?? input.theme.primaryColor,
      theme: input.theme,
    });
    // Blueprint's warning fill: light orange with dark text
    if (
      input.variant === 'filled' &&
      parsed.isThemeColor &&
      parsed.color === 'orange' &&
      parsed.shade === undefined
    ) {
      return {
        ...colors,
        background: 'var(--mantine-color-orange-2)',
        hover: 'var(--mantine-color-orange-3)',
        color: 'var(--mantine-color-gray-9)',
      };
    }
    // light/subtle variants keep their colour in dark mode (stock: a near-white tint)
    if (
      (input.variant === 'light' || input.variant === 'subtle') &&
      parsed.isThemeColor &&
      parsed.color !== 'gray' &&
      parsed.color !== 'dark'
    ) {
      return { ...colors, color: `var(--mantine-color-${parsed.color}-text)` };
    }
    return colors;
  },
});

// Blueprint's off-white page in light mode; dark mode takes body/text from the `dark` scale.
// Dark light-variant fills are translucent tints (stock: near-black, a hole on slate).
export const cssVariablesResolver: CSSVariablesResolver = (t) => ({
  variables: {},
  light: {
    '--mantine-color-body': t.colors.gray[0],
    '--mantine-color-text': t.colors.gray[9],
  },
  dark: Object.fromEntries(
    Object.keys(t.colors)
      .filter((color) => color !== 'dark')
      .flatMap((color) => [
        [`--mantine-color-${color}-light`, alpha(t.colors[color][4], 0.15)],
        [`--mantine-color-${color}-light-hover`, alpha(t.colors[color][4], 0.2)],
      ]),
  ),
});
