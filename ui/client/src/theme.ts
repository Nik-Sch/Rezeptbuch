import { createTheme, CSSVariablesResolver, MantineColorsTuple, Notification } from '@mantine/core';

// Palettes built around the Blueprint colours the app has always used (shade 6 = Blueprint *3).
const blue: MantineColorsTuple = [
  '#e7f0fc',
  '#cfe1fd',
  '#adcdff',
  '#8abbff',
  '#6ba6f8',
  '#4c90f0',
  '#2d72d2',
  '#215db0',
  '#184a90',
  '#0f3870',
];
const green: MantineColorsTuple = [
  '#e6f5ec',
  '#c6ead6',
  '#9cdbb8',
  '#72ca9b',
  '#50b882',
  '#32a467',
  '#238551',
  '#1c6e42',
  '#165a36',
  '#0e4325',
];
const orange: MantineColorsTuple = [
  '#fff3e3',
  '#ffe3bf',
  '#fdcb8f',
  '#fbb360',
  '#f4a64d',
  '#ec9a3c',
  '#c87619',
  '#935610',
  '#77450d',
  '#5a3309',
];
const red: MantineColorsTuple = [
  '#fdecec',
  '#fdd3d4',
  '#fbb6b8',
  '#fa999c',
  '#f0807f',
  '#e76a6e',
  '#cd4246',
  '#ac2f33',
  '#8e292c',
  '#6b1e20',
];
// Blueprint grays: light-gray5 … dark-gray1
const gray: MantineColorsTuple = [
  '#f6f7f9',
  '#edeff2',
  '#e5e8eb',
  '#dce0e5',
  '#c5cbd3',
  '#abb3bf',
  '#8f99a8',
  '#738091',
  '#5f6b7c',
  '#404854',
];
// Mantine uses dark[7] for the body and dark[6] for surfaces (cards, notifications, inputs)
const dark: MantineColorsTuple = [
  '#f6f7f9',
  '#d3d8de',
  '#abb3bf',
  '#8f99a8',
  '#5f6b7c',
  '#4a525e',
  '#404854',
  '#383e47',
  '#2f343c',
  '#252a31',
];

export const titleFont = "'Montserrat Alternates', sans-serif";

export const theme = createTheme({
  colors: { blue, green, orange, red, gray, dark },
  primaryColor: 'blue',
  primaryShade: 6,
  // dark text on orange, like Blueprint's warning intent
  autoContrast: true,
  luminanceThreshold: 0.24,
  fontFamily: "'Ubuntu', sans-serif",
  headings: { fontFamily: "'Ubuntu', sans-serif" },
  defaultRadius: 'sm',
  other: { titleFont },
  components: {
    // a white card on the near-white body needs an edge
    Notification: Notification.extend({ defaultProps: { withBorder: true } }),
  },
});

export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: { '--app-title-font': titleFont },
  light: {
    '--mantine-color-body': '#f6f7f9',
    '--mantine-color-text': '#1c2127',
    '--mantine-color-dimmed': '#5f6b7c',
    '--mantine-color-anchor': '#215db0',
    '--app-navbar-bg': '#edeff2',
    '--app-header-bg': '#ffffff',
  },
  dark: {
    '--mantine-color-body': '#383e47',
    '--mantine-color-text': '#f6f7f9',
    '--mantine-color-dimmed': '#abb3bf',
    '--mantine-color-anchor': '#8abbff',
    '--app-navbar-bg': '#2f343c',
    '--app-header-bg': '#404854',
  },
});
